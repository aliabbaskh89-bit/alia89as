// لوحة التحكم: https://دومينك/insta-admin
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = path.join(here, "config.json");
const UNMATCHED = path.join(here, "unmatched.json");
const readUnmatched = () => { try { return JSON.parse(fs.readFileSync(UNMATCHED, "utf8")); } catch { return []; } };
const writeJSON = (file, data) => { fs.writeFileSync(file + ".tmp", JSON.stringify(data, null, 2)); fs.renameSync(file + ".tmp", file); };
const BASE = "/insta-admin";

export function mountAdmin(app, { GRAPH, IG_USER_ID, IG_ACCESS_TOKEN, ADMIN_PASSWORD, APP_SECRET }) {
  const secret = crypto.createHash("sha256").update(`${ADMIN_PASSWORD}|${APP_SECRET || ""}|insta-admin`).digest();
  const sign = (exp) => crypto.createHmac("sha256", secret).update(String(exp)).digest("hex");
  const makeToken = () => { const exp = Date.now() + 30 * 24 * 3600 * 1000; return `${exp}.${sign(exp)}`; };
  const validToken = (t = "") => {
    const [exp, sig] = t.split(".");
    if (!exp || !sig || Number(exp) < Date.now()) return false;
    const good = sign(exp);
    return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
  };
  const cookie = (req) => (req.headers.cookie || "").split(";").map((c) => c.trim().split("="))
    .reduce((o, [k, ...v]) => ((o[k] = v.join("=")), o), {});
  const auth = (req, res, next) => (validToken(cookie(req).sess) ? next() : res.status(401).json({ error: "login" }));

  // صفحة اللوحة
  app.get([BASE, `${BASE}/`], (_req, res) => res.sendFile(path.join(here, "admin.html")));

  // تسجيل الدخول (مع إبطاء المحاولات الغلط)
  let fails = 0, lockUntil = 0;
  app.post(`${BASE}/api/login`, (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(500).json({ error: "ADMIN_PASSWORD غير محدد بالسيرفر" });
    if (Date.now() < lockUntil) return res.status(429).json({ error: "محاولات كثيرة، انتظر دقيقة" });
    const p = String(req.body?.password || "");
    const a = crypto.createHash("sha256").update(p).digest(), b = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
    if (!crypto.timingSafeEqual(a, b)) {
      if (++fails >= 5) { lockUntil = Date.now() + 60_000; fails = 0; }
      return res.status(401).json({ error: "الباسورد غلط" });
    }
    fails = 0;
    res.setHeader("Set-Cookie", `sess=${makeToken()}; Path=${BASE}; HttpOnly; Secure; SameSite=Strict; Max-Age=${30 * 24 * 3600}`);
    res.json({ ok: true });
  });
  app.post(`${BASE}/api/logout`, (_req, res) => {
    res.setHeader("Set-Cookie", `sess=; Path=${BASE}; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
    res.json({ ok: true });
  });

  // البيانات: الإعدادات + آخر البوستات من الانستا
  app.get(`${BASE}/api/state`, auth, async (_req, res) => {
    const config = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    let media = [], mediaError = "";
    try {
      const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
      const r = await fetch(`${GRAPH}/${IG_USER_ID}/media?fields=${fields}&limit=40&access_token=${encodeURIComponent(IG_ACCESS_TOKEN)}`);
      const d = await r.json();
      if (r.ok) media = d.data || []; else mediaError = d.error?.message || "تعذر جلب البوستات";
    } catch (e) { mediaError = e.message; }
    res.json({ config, media, mediaError, unmatched: readUnmatched() });
  });

  // ربط إعلان/بوست ما تعرّف عليه البوت ببوست مربوط
  app.post(`${BASE}/api/unmatched`, auth, (req, res) => {
    const { media_id, index, dismiss } = req.body || {};
    const list = readUnmatched();
    const u = list.find((x) => x.media_id === String(media_id || ""));
    if (!u) return res.status(404).json({ error: "ما لگيته" });
    const cfg = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    if (!dismiss) {
      const p = (cfg.posts || [])[Number(index)];
      if (!p) return res.status(400).json({ error: "اختار البوست" });
      p.aliases = [...new Set([...(p.aliases || []), u.media_id, u.original_media_id].filter(Boolean))].slice(-50);
      writeJSON(CONFIG, cfg);
    }
    writeJSON(UNMATCHED, list.filter((x) => x !== u));
    res.json({ ok: true, config: cfg, unmatched: readUnmatched() });
  });

  // حفظ الإعدادات
  app.post(`${BASE}/api/config`, auth, (req, res) => {
    const cur = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    const b = req.body || {};
    const str = (v, max = 20000) => String(v ?? "").slice(0, max);
    if ("business" in b) cur.business = str(b.business);
    if ("style" in b) cur.style = str(b.style, 4000);
    if (Array.isArray(b.links)) cur.links = b.links.slice(0, 50)
      .map((l) => ({ name: str(l.name, 200), url: str(l.url, 1000) })).filter((l) => l.url);
    if (Array.isArray(b.posts)) cur.posts = b.posts.slice(0, 500)
      .map((p) => ({ post: str(p.post, 500), media_id: str(p.media_id, 100), message: str(p.message, 2000), link: str(p.link, 1000), require_follow: !!p.require_follow,
        ...(Array.isArray(p.aliases) && p.aliases.length ? { aliases: p.aliases.slice(0, 50).map((a) => str(a, 100)).filter(Boolean) } : {}) }))
      .filter((p) => (p.post || p.media_id) && (p.message || p.link));
    if (b.follow_gate && typeof b.follow_gate === "object") cur.follow_gate = {
      intro: str(b.follow_gate.intro, 600), button: str(b.follow_gate.button, 20), not_following: str(b.follow_gate.not_following, 600) };
    const tmp = CONFIG + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(cur, null, 2));
    fs.renameSync(tmp, CONFIG);
    res.json({ ok: true, config: cur });
  });
}
