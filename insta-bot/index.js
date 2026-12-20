import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import { mountAdmin } from "./admin.js";

const {
  VERIFY_TOKEN, APP_SECRET, IG_ACCESS_TOKEN, IG_USER_ID, IG_USERNAME = "",
  ANTHROPIC_API_KEY, MODEL = "claude-opus-5-5", PORT = 3000, ADMIN_PASSWORD,
} = process.env;

const GRAPH = process.env.GRAPH_URL || "https://graph.facebook.com/v23.0";
const loadConfig = () => JSON.parse(fs.readFileSync("./config.json", "utf8"));
const claude = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY }) : null;

const handled = new Set();        // تعليقات اشتغلنا عليها
const mediaCache = new Map();     // معلومات البوستات
const chats = new Map();          // آخر رسائل كل شخص بالخاص

// ---------- Instagram API ----------
const tok = () => `access_token=${encodeURIComponent(IG_ACCESS_TOKEN)}`;
async function igPost(path, body) {
  const res = await fetch(`${GRAPH}/${path}?${tok()}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) console.error("IG error:", path, JSON.stringify(data));
  else console.log("✅ sent:", path);
  return { ok: res.ok, data };
}
async function sendMessage(body) {
  remember(body.message?.text || body.message?.attachment?.payload?.text);
  const r = await igPost(`${IG_USER_ID}/messages`, body);
  return r.ok ? r : igPost("me/messages", body);
}
const replyToComment = (id, text) => igPost(`${id}/replies`, { message: text });
const privateReply = (commentId, text) => sendMessage({ recipient: { comment_id: commentId }, message: { text } });
// نصوص البوت الأخيرة (حتى نفرّق رسائل البوت عن رسائل علي اللي يكتبها بإيده)
const botTexts = new Map(); // نص -> وقت
const remember = (t) => { if (t) botTexts.set(t.trim(), Date.now()); for (const [k, v] of botTexts) if (Date.now() - v > 10 * 60e3) botTexts.delete(k); };
const humanUntil = new Map(); // شخص -> لحد وكت شكد البوت ساكت لأن علي دا يحچي وياه
const HUMAN_PAUSE_H = Number(process.env.HUMAN_PAUSE_H || 24);
const sendDM = (userId, text) => sendMessage({ recipient: { id: userId }, message: { text } });

// ---------- شرط المتابعة ----------
const GATE_DEFAULTS = {
  intro: "هلا بيك 🌹 اضغط الزر وأدزلك الرابط 👇",
  button: "أرسل الرابط 🔗",
  not_following: "حتى توصلك الرابط لازم تتابع الحساب أول 🙏\nتابعني وبعدها اضغط الزر مرة ثانية 👇",
};
// يشيل نص اللوحة إذا انلصق بالرسالة بالغلط
const cleanMsg = (t) => (t || "").replace(/\s*🔒?\s*لازم يتابعني حتى ياخذ الرابط[\s\S]*$/, "").replace(/\s*💾?\s*حفظ\s*(إلغاء|حذف)[\s\S]*$/, "").trim();
const FOLLOW_GATE = process.env.FOLLOW_GATE === "1"; // شرط المتابعة مطفي: كل من يعلّق ياخذ الرابط
const BUTTON_MODE = process.env.BUTTON_MODE === "1"; // الزر يحتاج وصول رسائل الخاص للبوت
GATE_DEFAULTS.not_following_comment = "حتى يوصلك الرابط لازم تتابع الحساب أول 🙏\nتابعني وعلّق على البوست مرة ثانية، وأدزلك الرابط فوراً 🔗";
const gateText = (cfg) => { const g = { ...GATE_DEFAULTS }; for (const [k, v] of Object.entries(cfg.follow_gate || {})) if (v) g[k] = v; return g; };
// رسالة بيها زر. إذا الأزرار ما اشتغلت نجرب الأزرار السريعة، وإذا لا نص عادي
async function sendWithButton(recipient, text, button, payload) {
  const tries = [
    { attachment: { type: "template", payload: { template_type: "button", text, buttons: [{ type: "postback", title: button, payload }] } } },
    { text, quick_replies: [{ content_type: "text", title: button, payload }] },
  ];
  for (const message of tries) {
    const r = await sendMessage({ recipient, message });
    if (r.ok) return r;
  }
  return sendMessage({ recipient, message: { text } });
}
// هل الشخص متابع الحساب؟ (true / false / null إذا ما نعرف)
async function isFollower(igsid) {
  try {
    const res = await fetch(`${GRAPH}/${igsid}?fields=username,is_user_follow_business&${tok()}`);
    const d = await res.json();
    if (!res.ok || typeof d.is_user_follow_business !== "boolean") {
      console.error("follow check failed:", JSON.stringify(d));
      return null;
    }
    console.log(`👤 @${d.username} متابع: ${d.is_user_follow_business ? "نعم" : "لا"}`);
    return d.is_user_follow_business;
  } catch (e) { console.error("follow check error:", e.message); return null; }
}

async function getMedia(mediaId) {
  if (!mediaId) return { caption: "", permalink: "" };
  if (mediaCache.has(mediaId)) return mediaCache.get(mediaId);
  try {
    const res = await fetch(`${GRAPH}/${mediaId}?fields=caption,permalink&${tok()}`);
    const d = await res.json();
    const info = { caption: d.caption || "", permalink: d.permalink || "" };
    if (res.ok) mediaCache.set(mediaId, info);
    return info;
  } catch { return { caption: "", permalink: "" }; }
}

// رابط البوست: من config.json أولاً، وإذا ماكو ناخذه من الكابشن
const shortcode = (s = "") => (s.match(/instagram\.com\/(?:p|reel|reels|tv)\/([^/?#]+)/) || [])[1] || s.trim();
const capKey = (t = "") => (t || "").replace(/https?:\/\/\S+/g, "").replace(/[^\p{L}\p{N}]/gu, "");
const entryOut = (entry) => ({ link: entry.link || "", message: cleanMsg(entry.message), requireFollow: !!entry.require_follow });

// يلگه البوست المربوط. ids = أرقام التعليق (رقم الإعلان + رقم البوست الأصلي إذا موجود)
async function findEntry(media, cfg, ids = []) {
  const posts = cfg.posts || [];
  ids = ids.filter(Boolean);
  const code = shortcode(media.permalink);
  let i = posts.findIndex((p) => ids.includes(p.media_id) || (p.aliases || []).some((a) => ids.includes(a)) || (code && shortcode(p.post) === code));
  if (i >= 0) return { i, how: "id" };
  // إعلان ممول: نقارن الكابشن ويا كابشنات البوستات المربوطة
  const key = capKey(media.caption);
  if (key.length >= 15) {
    for (let j = 0; j < posts.length; j++) {
      if (!posts[j].media_id) continue;
      const k2 = capKey((await getMedia(posts[j].media_id)).caption);
      if (k2.length < 15) continue;
      if (k2 === key || k2.startsWith(key.slice(0, 60)) || key.startsWith(k2.slice(0, 60))) return { i: j, how: "caption" };
    }
  }
  return { i: -1 };
}

// نحفظ رقم الإعلان على البوست حتى المرة الجاية يتعرف عليه مباشرة
function addAlias(i, id) {
  if (!id) return;
  try {
    const cfg = loadConfig();
    const p = (cfg.posts || [])[i];
    if (!p || p.media_id === id || (p.aliases || []).includes(id)) return;
    p.aliases = [...(p.aliases || []), id].slice(-50);
    fs.writeFileSync("./config.json.tmp", JSON.stringify(cfg, null, 2));
    fs.renameSync("./config.json.tmp", "./config.json");
    console.log(`🔗 رقم ${id} انربط بالبوست رقم ${i + 1}`);
  } catch (e) { console.error("alias save error:", e.message); }
}

// البوستات/الإعلانات اللي ما تعرّف عليها البوت، تطلع باللوحة حتى علي يربطها
const UNMATCHED = "./unmatched.json";
function noteUnmatched(cm, media, text) {
  try {
    const list = fs.existsSync(UNMATCHED) ? JSON.parse(fs.readFileSync(UNMATCHED, "utf8")) : [];
    const id = cm.id;
    let u = list.find((x) => x.media_id === id);
    if (!u) { u = { media_id: id, count: 0 }; list.unshift(u); }
    Object.assign(u, {
      original_media_id: cm.original_media_id || u.original_media_id || "",
      ad_id: cm.ad_id || u.ad_id || "", ad_title: cm.ad_title || u.ad_title || "",
      caption: (media.caption || u.caption || "").slice(0, 300), permalink: media.permalink || u.permalink || "",
      last_comment: (text || "").slice(0, 200), last_at: Date.now(), count: u.count + 1,
    });
    fs.writeFileSync(UNMATCHED + ".tmp", JSON.stringify(list.slice(0, 40), null, 2));
    fs.renameSync(UNMATCHED + ".tmp", UNMATCHED);
  } catch (e) { console.error("unmatched save error:", e.message); }
}

async function postLink(media, cfg, ids) {
  const { i, how } = await findEntry(media, cfg, ids);
  if (i >= 0) {
    if (how === "caption") addAlias(i, ids[0]);
    return { ...entryOut(cfg.posts[i]), matched: how };
  }
  const url = (media.caption.match(/https?:\/\/\S+/) || [])[0];
  return { link: url || "", message: "", requireFollow: false, matched: "" };
}

// ---------- الذكاء الاصطناعي ----------
function baseSystem(cfg) {
  return `انت مساعد ذكي يرد بالنيابة عن صاحب حساب انستغرام (${IG_USERNAME || "صاحب الحساب"}).
اكتب باللهجة العراقية، بشكل ودود ومختصر وطبيعي، مثل إنسان مو مثل روبوت.
معلومات الشغل والكورسات:
${cfg.business}

قواعد ثابتة بالكلام:
- ما تعرف إذا الشخص ولد لو بنت، فاكتب بصيغة ما بيها تذكير ولا تأنيث قدر الإمكان (مثل "هلا بيك"، "تفضل"، "أهلاً وسهلاً").
- ممنوع نهائياً كلمات الدلع والتحبب: حبيبي، حبيبتي، حبي، عيوني، عيني، روحي، قلبي، يا غالي، يا عسل، عمري، وأي كلمة تشبهها. الكلام ودود ومحترم بس رسمي شوية، لأنك تحچي ويا ناس ما تعرفهم.

${cfg.style ? "تعليمات إضافية: " + cfg.style + "\n" : ""}لا تخترع أسعار أو مواعيد أو معلومات مو موجودة فوق. إذا ما تعرف الجواب، كول إن صاحب الحساب راح يرد عليه قريباً.`;
}

async function askClaude(system, messages, schema) {
  const res = await claude.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    messages,
  });
  if (res.stop_reason === "refusal") return null;
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text);
}

const commentSchema = {
  type: "object",
  properties: {
    comment_reply: { type: "string", description: "الرد اللي ينكتب تحت التعليق. فارغ إذا ما يحتاج رد" },
    send_dm: { type: "boolean", description: "هل ندز رسالة خاصة للشخص" },
    dm_text: { type: "string", description: "نص الرسالة الخاصة" },
  },
  required: ["comment_reply", "send_dm", "dm_text"],
  additionalProperties: false,
};
const dmSchema = {
  type: "object",
  properties: {
    analysis: { type: "string", description: "تحليل قصير للمحادثة: منو هذا الشخص وشنو يريد" },
    intent: { type: "string", enum: ["customer", "personal", "no_reply"], description: "customer = يسأل عن كورسات أو خدمات تصميم أو أسعار أو شغل. personal = صديق أو قريب أو حچي شخصي. no_reply = ما يحتاج رد" },
    reply: { type: "string", description: "الرد. فارغ إلا إذا intent = customer" },
  },
  required: ["analysis", "intent", "reply"],
  additionalProperties: false,
};

// احتياط: نشيل كلمات الدلع إذا الذكاء كتبها رغم التعليمات
const PET = /(^|[\s،,.!؟?])(يا\s*)?(حبيبي|حبيبتي|حبي|عيوني|عيني|روحي|قلبي|عمري|حياتي|يا\s*غالي|يا\s*غالية|يا\s*عسل)(?=$|[\s،,.!؟?🌹❤️💙🙏😍👇📩])/gu;
const noPet = (t = "") => t.replace(PET, "$1").replace(/[ \t]{2,}/g, " ").replace(/\s+([،,.!؟?])/g, "$1").replace(/^[\s،,]+/, "").trim();

async function aiComment(text, media, link, message, cfg) {
  const system = baseSystem(cfg) + `

مهمتك: واحد علّق على بوست. قرر شلون نرد:
- إذا يسأل أو مهتم (سعر، تفاصيل، رابط، شلون أسجل، أريد...): اكتب رد قصير تحت التعليق (مثل "أرسلنالك بالخاص 📩")، وخلي send_dm = true، واكتب رسالة خاصة مفيدة تجاوب سؤاله${link ? " وبيها الرابط" : ""}.
- إذا مدح أو شكر أو إيموجي: رد قصير لطيف تحت التعليق، و send_dm = false.
- إذا سب أو سبام أو ما يفهم منه شي: خلي كلشي فارغ و send_dm = false.
لا تكرر نفس الجملة دائماً، نوّع بالردود.`;
  const user = `كابشن البوست:\n${media.caption || "(ماكو)"}\n\n${message ? `الرسالة الجاهزة اللي راح تنرسل بالخاص للمهتمين (لا تكتب غيرها، بس قرر send_dm): ${message}\n` : ""}${link ? `الرابط الخاص بهذا البوست (دزه بالخاص للمهتمين): ${link}\n` : ""}التعليق:\n${text}`;
  const out = await askClaude(system, [{ role: "user", content: user }], commentSchema);
  if (out) { out.comment_reply = noPet(out.comment_reply); out.dm_text = noPet(out.dm_text); }
  return out;
}

const addHistory = (userId, who, text) => {
  const h = chats.get(userId) || [];
  h.push({ who, text, at: Date.now() });
  chats.set(userId, h.slice(-20));
};

async function aiDM(userId, text, cfg) {
  addHistory(userId, "الشخص", text);
  const transcript = (chats.get(userId) || []).map((m) => `${m.who}: ${m.text}`).join("\n");
  const system = baseSystem(cfg) + `

إنت مساعد تجاري يرد على رسائل الخاص بحساب علي. اقرأ المحادثة كلها وحللها قبل لا تقرر:
- customer: الشخص يسأل عن الكورسات أو خدمات التصميم أو الأسعار أو المواعيد أو التسجيل أو يريد يشتغل ويا علي. هنا جاوب بشكل مفيد ومختصر، وإذا مناسب دز رابط.
- personal: صديق أو قريب أو أحد يعرف علي شخصياً (سوالف، مزح، سلام وسؤال عن الحال بين أصدقاء، مواعيد طلعة، أمور عائلية، تعليق على ستوري أو ريل للضحك). هنا لا ترد نهائياً، علي يرد بنفسه.
- no_reply: إيموجي أو "شكراً" أو "تمام" بعد ما خلص الحچي، أو رسالة ما مفهومة، أو سبام.
قواعد مهمة:
- إذا محتار بين customer و personal، اختار personal (السكوت أحسن من إحراج علي ويا أصدقاءه).
- إذا بالمحادثة "علي" نفسه رد بإيده، لا تتدخل إلا إذا الشخص رجع يسأل سؤال تجاري واضح.
- لا تتظاهر إنك علي بالسوالف الشخصية.
الروابط المتوفرة:
${(cfg.links || []).map((l) => `- ${l.name}: ${l.url}`).join("\n") || "(ماكو)"}`;
  const out = await askClaude(system, [{ role: "user", content: `المحادثة (الأقدم فوق):\n${transcript}\n\nقرر بالنسبة لآخر رسالة من "الشخص".` }], dmSchema);
  console.log(`🧠 تحليل: ${out?.intent} | ${(out?.analysis || "").slice(0, 120)}`);
  const reply = out?.intent === "customer" ? noPet(out.reply || "") : "";
  if (reply) addHistory(userId, "البوت", reply);
  return reply;
}

// ---------- الكلمات المفتاحية (إذا الذكاء الاصطناعي مطفي) ----------
const findKeyword = (text, cfg) =>
  (cfg.keywords || []).find((k) => k.words.some((w) => text.toLowerCase().includes(w.toLowerCase())));

// ---------- منطق الرد ----------
// آخر بوست بشرط متابعة لكل شخص (احتياط إذا الزر وصل كنص بدل postback)
const lastGate = new Map();
let lastGateMedia = null;
const norm = (t) => (t || "").replace(/[^\p{L}\p{N}]/gu, "");

async function onComment(c) {
  if (!c?.id || handled.has(c.id)) return;
  if (c.from?.id === IG_USER_ID) return;
  if (IG_USERNAME && c.from?.username === IG_USERNAME) return;
  if (c.parent_id) return; // ما نرد على الردود داخل التعليقات
  handled.add(c.id);
  const cfg = loadConfig();
  const text = c.text || "";
  console.log(`💬 تعليق من @${c.from?.username}: ${text}`);

  const cm = c.media || {};
  if (cm.ad_id || cm.original_media_id) console.log(`📣 تعليق على إعلان: ${JSON.stringify(cm).slice(0, 200)}`);
  let media = await getMedia(cm.id);
  // إذا الإعلان ما بيه كابشن نجيبه من البوست الأصلي
  if (!media.caption && cm.original_media_id) media = await getMedia(cm.original_media_id);
  const { link, message, requireFollow, matched } = await postLink(media, cfg, [cm.id, cm.original_media_id]);
  if (!matched) noteUnmatched(cm, media, text);
  // إذا عندك رسالة جاهزة للبوست، تنرسل هي نفسها (ووياها الرابط)
  console.log(`📌 بوست ${cm.id}: ${matched ? `مربوط (${matched === "caption" ? "من الكابشن" : "بالرقم"})` : message || link ? "رابط من الكابشن" : "مو مربوط"}${requireFollow ? " 🔒" : ""}`);
  const fixedDM = [message, link && !message.includes(link) ? link : ""].filter(Boolean).join("\n");
  // شرط المتابعة: بدل ما ندز الرابط مباشرة، ندز زر، ولمن يضغطه نشوف إذا متابع
  const gated = FOLLOW_GATE && requireFollow && (message || link) && c.media?.id;
  const sendPrivate = async (dm) => {
    if (!gated) return privateReply(c.id, dm);
    const g = gateText(cfg);
    // نشيك المتابعة وقت التعليق نفسه (ما نعتمد على ضغطة الزر)
    const f = c.from?.id ? await isFollower(c.from.id) : null;
    if (f === true || (f === null && !BUTTON_MODE)) return privateReply(c.id, dm);
    if (f === false && !BUTTON_MODE) return privateReply(c.id, g.not_following_comment);
    if (c.from?.id) lastGate.set(c.from.id, c.media.id);
    lastGateMedia = c.media.id;
    return sendWithButton({ comment_id: c.id }, g.intro, g.button, `GL|${c.media.id}`);
  };

  if (claude) {
    try {
      const out = await aiComment(text, media, link, message, cfg);
      if (!out) return;
      if (out.comment_reply) await replyToComment(c.id, out.comment_reply);
      // بوست مربوط باللوحة = كل واحد يعلّق ياخذ رسالة (مثل شتلة)، بغض النظر عن قرار الذكاء
      if (fixedDM || gated) await sendPrivate(fixedDM || link);
      else if (out.send_dm && out.dm_text) await sendPrivate(out.dm_text);
      else console.log("ℹ️ بدون رسالة خاص (البوست مو مربوط باللوحة)");
      return;
    } catch (e) { console.error("AI error:", e.message); }
  }
  const kw = findKeyword(text, cfg);
  if (!kw && (fixedDM || gated)) { await sendPrivate(fixedDM || link); return; }
  if (kw) {
    await replyToComment(c.id, kw.comment_reply);
    const dm = fixedDM || [kw.dm, link].filter(Boolean).join("\n");
    if (dm) await sendPrivate(dm);
  }
}

// لمن يضغط زر "أرسل الرابط"
async function onGetLink(userId, mediaId) {
  const cfg = loadConfig();
  const media = await getMedia(mediaId);
  const { link, message } = await postLink(media, cfg, [mediaId]);
  const content = [message, link && !message.includes(link) ? link : ""].filter(Boolean).join("\n");
  if (!content) return;
  const follows = await isFollower(userId);
  if (follows === false) {
    const g = gateText(cfg);
    return sendWithButton({ id: userId }, g.not_following, g.button, `GL|${mediaId}`);
  }
  return sendDM(userId, content); // متابع (أو ما گدرنا نتأكد) فندزله الرابط
}

async function onMessage(m) {
  // رسالة طالعة من حسابك: إذا مو من البوت، معناها علي دا يحچي بإيده، فالبوت يسكت ويا هذا الشخص
  if (m.sender?.id === IG_USER_ID || m.message?.is_echo) {
    const t = (m.message?.text || "").trim();
    const to = m.recipient?.id;
    if (to && t && !botTexts.has(t)) {
      humanUntil.set(to, Date.now() + HUMAN_PAUSE_H * 3600e3);
      addHistory(to, "علي", t);
      console.log(`🙋 علي رد بإيده على ${to}، البوت ساكت وياه ${HUMAN_PAUSE_H} ساعة`);
    }
    return;
  }
  const payload = m.postback?.payload || m.message?.quick_reply?.payload || "";
  if (payload.startsWith("GL|")) {
    console.log(`🔘 ${m.sender.id} ضغط زر الرابط`);
    return onGetLink(m.sender.id, payload.slice(3));
  }
  if (!m.message || m.message.is_echo) return;
  const text = m.message.text;
  if (!text) return;
  if (process.env.DM_REPLY === "0") return; // ردود الخاص مطفية كلياً
  if ((humanUntil.get(m.sender.id) || 0) > Date.now()) { addHistory(m.sender.id, "الشخص", text); console.log(`🤫 ${m.sender.id}: علي دا يحچي وياه، البوت ساكت`); return; }
  const cfg = loadConfig();
  // إذا كتب/ضغط نص الزر نفسه، نعامله كضغطة زر
  if (norm(text) && norm(text) === norm(gateText(cfg).button)) {
    const mid = lastGate.get(m.sender.id) || lastGateMedia || (cfg.posts || []).find((p) => p.require_follow && p.media_id)?.media_id;
    if (mid) { console.log(`🔘 ${m.sender.id} ضغط زر الرابط (نص)`); return onGetLink(m.sender.id, mid); }
  }
  console.log(`📩 رسالة من ${m.sender.id}: ${text}`);

  if (claude) {
    try {
      const reply = await aiDM(m.sender.id, text, cfg);
      if (reply) await sendDM(m.sender.id, reply);
      return;
    } catch (e) { console.error("AI error:", e.message); }
  }
  const kw = findKeyword(text, cfg);
  if (kw?.dm) await sendDM(m.sender.id, kw.dm);
}

// ---------- السيرفر ----------
const app = express();
app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.get("/", (_req, res) => res.send("Insta bot is running ✅"));
app.get("/insta-admin/privacy", (_req, res) => res.sendFile(new URL("./privacy.html", import.meta.url).pathname));
mountAdmin(app, { GRAPH, IG_USER_ID, IG_ACCESS_TOKEN, ADMIN_PASSWORD, APP_SECRET });
app.get("/webhook", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === VERIFY_TOKEN) {
    return res.status(200).send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});
app.post("/webhook", (req, res) => {
  if (APP_SECRET) {
    const sig = req.get("x-hub-signature-256") || "";
    const expected = "sha256=" + crypto.createHmac("sha256", APP_SECRET).update(req.rawBody || "").digest("hex");
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return res.sendStatus(401);
    }
  }
  res.sendStatus(200);
  for (const entry of req.body.entry || []) {
    console.log("📨 webhook:", req.body.object, Object.keys(entry).join(","), (entry.changes || []).map((c) => c.field).join(","));
    for (const ch of entry.changes || []) {
      if (ch.field === "comments") onComment(ch.value).catch(console.error);
      else if (["messages", "messaging_postbacks"].includes(ch.field) && ch.value?.sender) onMessage(ch.value).catch(console.error);
    }
    for (const m of entry.messaging || []) {
      console.log("📥 حدث رسائل:", Object.keys(m).filter((k) => !["sender", "recipient", "timestamp"].includes(k)).join(","), m.sender?.id);
      onMessage(m).catch(console.error);
    }
  }
});
app.listen(PORT, () => console.log(`✅ البوت شغال على البورت ${PORT} | AI: ${claude ? MODEL : "مطفي"}`));
