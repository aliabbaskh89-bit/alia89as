// Windsor.ai has no mark that the code can count on: the text is the JSON that the chat saw
{ const call = connector.call, json = t => { try { const x = typeof t === "string" ? JSON.parse(t) : t; return typeof x === "object" ? x : null; } catch {} }, inner = d => (d && Object.keys(d).join() === "result" ? json(d.result) : null); connector.call = async (tool, input) => { const r = await call(tool, input), d = inner(r.data) ?? json(r.text) ?? (r.text[0] === "{" ? json("[" + r.text.replace(/\}\s*\n\{/g, "},{") + "]") : null) ?? r.data; return { text: r.text, data: d?.result === null && Object.keys(d).length === 1 ? null : inner(d) ?? d }; }; }
const read = async (ctx, tool, input) => { const s = ctx.state; if (s.byTap && !ctx.isTap) return null; if (s.tapUntil > ctx.now) input = s.tapInput; try { const r = await connector.call(tool, input); if (s.tapInput && !s.tapUntil) s.byTap = s.tapInput = null; s.tapUntil = 0; return s.byTap && !r.text && !r.data ? null : r; } catch (e) { if (e.confirm) { s.tapUntil = ctx.now + 20000; s.tapInput = input; } else if (!e.message.endsWith("only in an action, after a tap")) throw e; s.byTap = true; return null; } };

const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };

const GROUND = { light: "#FFFFFF", dark: "#14161A" }, INK = { light: "#14161A", dark: "#F1F2F4" }, GRAY = { light: "#14161AB3", dark: "#F1F2F4B3" };
const BLUE = { light: "#1D5BD8", dark: "#7DA6FF" }, UP = { light: "#1E7B34", dark: "#62D582" }, DOWN = { light: "#B3261E", dark: "#FF8A80" };
const EVERY = 180, STALE = 2 * EVERY * 60000;
const RIGHT = { maxWidth: "infinity", frameAlign: "trailing" };
// Arabic with digits or Latin letters reads from the right as a whole, also on an iPhone in English
const rtl = v => { const s = String(v); return /[\u0600-\u06FF]/.test(s) && /[0-9A-Za-z%]/.test(s) ? "\u2067" + s + "\u2069" : s; };
const t = (s, font, weight = "regular", o = {}) => Text(rtl(s), { font, weight, color: INK, lineLimit: 1, ...o });
const gray = (s, font = 13, o = {}) => t(s, font, "regular", { color: GRAY, ...o });

const num = v => (typeof v === "number" && isFinite(v) ? v : null);
const full = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",");
const short = n => (n < 10000 ? full(n) : n < 1e6 ? +(n / 1000).toFixed(n < 1e5 ? 1 : 0) + "K" : +(n / 1e6).toFixed(1) + "M");
const dm = day => { const p = partsOf(day); return p.n + "/" + p.month; };
const ago = n => (n <= 0 ? "اليوم" : n === 1 ? "أمس" : n === 2 ? "قبل يومين" : n <= 10 ? "قبل " + n + " أيام" : "قبل " + n + " يوم");
const kind = k => (/REEL/.test(k) ? "ريل" : /CAROUSEL/.test(k) ? "كاروسيل" : /VIDEO/.test(k) ? "فيديو" : "صورة");

// "pending" means that Windsor.ai still gets the numbers: null. Another shape throws.
const rowsOf = (r, what) => { const d = r && r.data; if (d && d.status === "pending") return null;
  if (!d || !Array.isArray(d.data)) throw new Error(what + " gave another shape"); return d.data.filter(x => x && typeof x === "object"); };
const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => "late")]);

const sum = list => list.reduce((a, b) => a + b, 0), mean = list => (list.length ? sum(list) / list.length : null);
// The averages take the 7 newest days that have numbers, and the 7 before them. The reach of single days is never added up.
const statsOf = s => { const last = s.days.length ? s.days[s.days.length - 1].d : 0, now = s.days.filter(x => x.d > last - 7), old = s.days.filter(x => x.d <= last - 7 && x.d > last - 14);
  const reach = mean(now.map(x => x.r)), before = mean(old.map(x => x.r));
  return { last, reach, change: reach !== null && before > 0 ? Math.round((reach / before - 1) * 100) : null, acts: sum(now.map(x => x.i)), fresh: sum(now.map(x => x.f)) }; };

const changeOf = (c, font) => c === null ? gray("آخر 7 أيام", font) : t(c === 0 ? "نفس السابق" : (c > 0 ? "أعلى " : "أقل ") + Math.min(Math.abs(c), 999) + "%", font, "semibold", { color: c === 0 ? GRAY : c > 0 ? UP : DOWN });

// 14 days as bars, the oldest at the right as Arabic reads. The older week is pale.
const bars = (s, key, w, h, n = 14) => { const last = s.days.length ? s.days[s.days.length - 1].d : 0, by = new Map(s.days.map(x => [x.d, x[key]])), list = Array.from({ length: n }, (_, i) => by.get(last - i) ?? 0);
  if (!list.some(v => v > 0)) return HStack({ align: "bottom", spacing: 6, width: w, height: h, frameAlign: "bottom" }, list.map(() => Capsule({ fill: { color: INK, opacity: 0.2 }, width: 6, height: 6 })));
  return Chart({ type: "bar", data: list.map((y, i) => ({ x: dm(last - i), y })), color: BLUE, highlight: [0, 1, 2, 3, 4, 5, 6], barWidth: 0.62, barRadius: 3, xAxis: false, yAxis: false, width: w, height: h, privacy: true, label: "أعمدة الأيام الأخيرة" }); };
const ends = (last, w) => HStack({ width: w, height: 16 }, gray(last ? dm(last) : " "), Spacer(), gray(last ? dm(last - 13) : " "));

const refresh = (ctx, o = {}) => { const s = ctx.state, again = s.tapUntil > ctx.now;
  if (s.byTap && (again || !s.at)) return Button({ action: "refresh" }, t(again ? "اضغط ثانية" : "تحميل", 13, "semibold", { color: GROUND, background: INK, clip: "capsule", width: 84, height: 32, ...o }));
  return Button({ action: "refresh" }, Icon("arrow-clockwise", { label: "تحديث", font: 17, color: GRAY, width: 32, height: 32, frameAlign: "leading", ...o })); };
const isOld = ctx => ctx.state.at > 0 && (!!ctx.state.byTap || ctx.now - ctx.state.at > STALE);
const age = (ctx, o) => Text({ date: ctx.state.at, style: "relative" }, { font: 13, color: GRAY, lineLimit: 1, fixedSize: true, ...o });

const wide = ctx => !!ctx.state.byTap && ctx.state.tapUntil > ctx.now;
const hero = (ctx, m, small) => VStack({ align: "trailing", spacing: small ? 0 : 3, padding: { top: small ? 0 : 6 }, ...RIGHT },
  gray(small && wide(ctx) ? " " : "معدل الوصول", small ? 13 : 15, { height: small ? 32 : 20 }),
  t(m.reach === null ? "–" : full(m.reach), 34, "bold", { height: 41, minScale: 0.6, contentTransition: "numericText", accentable: true }),
  changeOf(m.change, small ? 13 : 15));
// Small and medium turn between the numbers and the posts
const turn = (ctx, on, frameAlign = "leading") => ctx.state.posts.length ? Button({ action: "turn" }, Icon(on ? "chart-bar" : "list-checks", { label: on ? "الأرقام" : "المنشورات", font: 17, color: GRAY, width: 32, height: 32, frameAlign })) : null;
const chart = (ctx, m, w, h, key) => VStack({ align: "trailing", spacing: 4, width: w },
  HStack({ height: 32, width: w, spacing: 8 }, refresh(ctx), wide(ctx) ? null : key ?? null, Spacer({ minLength: 0 })),
  bars(ctx.state, "r", w, h), isOld(ctx) ? age(ctx, { height: 16 }) : ends(m.last, w));
const tightHead = (ctx, m) => HStack({ align: "top", spacing: 16, height: 76, maxWidth: "infinity" }, VStack({ align: "trailing", spacing: 4, width: 146 }, HStack({ height: 32, width: 146 }, refresh(ctx, wide(ctx) ? {} : { frameAlign: "topLeading" }), Spacer(), isOld(ctx) ? age(ctx) : changeOf(m.change, 15)), bars(ctx.state, "r", 146, 40)), VStack({ align: "trailing", spacing: 0, ...RIGHT },
  gray("معدل الوصول", 15, { height: 20 }), t(m.reach === null ? "–" : full(m.reach), 34, "bold", { height: 41, minScale: 0.6, contentTransition: "numericText", accentable: true })));
const head = (ctx, m, h, w = 146) => HStack({ align: "top", spacing: 16, height: h + 56, maxWidth: "infinity" }, chart(ctx, m, w, h), hero(ctx, m));
const stats = (s, m) => HStack({ height: 17, maxWidth: "infinity" }, gray(short(m.acts) + " تفاعل"), Spacer(), gray(short(m.fresh) + " جديد"), Spacer(), t(s.followers === null ? "–" : full(s.followers) + " متابع", 13, "semibold"));
const block = (s, title, key, w, h) => VStack({ align: "trailing", spacing: 8, ...RIGHT }, t(title, 15, "semibold", { height: 19 }), bars(s, key, w, h));

const meta = (ctx, p) => [kind(p.kind), ago(dayOf(ctx.now, ctx.timeZone) - dayOf(p.time, ctx.timeZone)), p.acts === null ? "" : short(p.acts) + " تفاعل"].filter(Boolean).join(" · ");
const row = (ctx, p, h, lines) => Link(p.url, HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  t(p.reach === null ? "–" : short(p.reach), 13, "bold", { color: BLUE, width: 44, frameAlign: "leading" }),
  VStack({ align: "trailing", spacing: 4, ...RIGHT }, t(p.title, 13, "semibold", { lineLimit: lines, textAlign: "trailing", ...RIGHT }), gray(meta(ctx, p), 13, RIGHT))));
const posts = (ctx, h, lines = 1, pad = 0) => List({ id: "posts", spacing: 0 }, Header({ height: 32, padding: { leading: pad } }, t(pad ? "آخر المنشورات" : "وصول آخر المنشورات", 15, "semibold", { minScale: 0.8, ...RIGHT })), ctx.state.posts.map(p => row(ctx, p, h, lines)));
const smallPosts = ctx => List({ id: "posts", spacing: 0 }, Header({ height: 32 }, t("المنشور", 13, "semibold", { minScale: 0.8, ...RIGHT })),
  ctx.state.posts.map(p => VStack({ align: "trailing", spacing: 0, height: 90, ...RIGHT }, Link(p.url, t(p.title, 13, "regular", { lineLimit: 3, textAlign: "trailing", height: 56, maxWidth: "infinity", frameAlign: "topTrailing" })), Spacer({ minLength: 0 }),
    HStack({ align: "bottom", height: 32, maxWidth: "infinity" }, turn(ctx, true, "bottomLeading"), Spacer(), t((p.reach === null ? "–" : short(p.reach)) + " وصول", 13, "bold", { color: BLUE })))));

const empty = (ctx, small) => { const s = ctx.state, failed = !!ctx.loadError;
  const [big, note, icon] = failed ? ["ماكو أرقام", "إنستغرام", "cloud-slash"] : s.byTap ? ["جاهز للتحميل", "إنستغرام", "chart-bar"] : s.wait ? ["قيد التحضير", "إنستغرام", "hourglass"] : s.at ? ["ماكو أرقام", "إنستغرام", "chart-bar"] : ["لحظة وحدة", "إنستغرام", "chart-bar"];
  const tall = ctx.height > 200;
  return VStack({ align: "trailing", spacing: 0, ...FULL }, HStack({ align: "top", maxWidth: "infinity" }, refresh(ctx), Spacer(), Icon(icon, { font: small ? 28 : 34, style: "duotone", color: BLUE, fill: BLUE })), Spacer({ minLength: 0 }),
    tall ? bars({ days: [] }, "r", 302, 120) : null, tall ? Spacer({ minLength: 0 }) : null, gray(note, 15), t(big, small ? 17 : 28, "bold")); };

widget = {
  layout: 2,
  initialState: { days: [], followers: null, posts: [], at: 0, wait: false, byTap: null, tapUntil: 0, tapInput: null, view: {} },
  refreshMinutes: EVERY,
  async load(ctx) {
    const s = ctx.state, start = Date.now();
    // Windsor.ai can need longer than the iPhone waits. The next load then finds the numbers ready.
    const r = await within(read(ctx, "get_data", { connector: "instagram", fields: ["date", "reach", "total_interactions", "follower_count_1d", "followers_count"], date_preset: "last_14d" }), 13000);
    if (r === null) return;
    const rows = r === "late" ? null : rowsOf(r, "get_data for the days");
    s.wait = !rows;
    if (!rows) return;
    s.days = rows.filter(x => num(x.reach) !== null && !isNaN(dayOf(x.date))).map(x => ({ d: dayOf(x.date), r: x.reach, i: num(x.total_interactions) ?? 0, f: num(x.follower_count_1d) ?? 0 })).sort((a, b) => a.d - b.d).slice(-14);
    s.followers = rows.map(x => num(x.followers_count)).filter(x => x !== null).pop() ?? s.followers;
    s.at = ctx.now;
    if (s.byTap) return;
    try {
      const p = await within(connector.call("get_data", { connector: "instagram", fields: ["timestamp", "media_id", "media_caption", "media_type", "media_permalink", "media_reach", "media_views", "media_engagement"], date_preset: "last_30dT" }), Math.max(1000, Math.min(13000, 17000 - (Date.now() - start))));
      const list = p === "late" ? null : rowsOf(p, "get_data for the posts");
      if (list) s.posts = list.filter(x => typeof x.media_permalink === "string" && x.media_permalink.startsWith("https://www.instagram.com/") && typeof x.timestamp === "string")
        .map(x => ({ url: x.media_permalink, time: x.timestamp.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"), title: (String(x.media_caption ?? "").split("\n").map(l => l.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]/gu, "").trim()).find(Boolean) ?? "منشور بلا وصف").slice(0, 90), kind: String(x.media_type ?? ""), reach: num(x.media_reach), acts: num(x.media_engagement) }))
        .sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 12);
    } catch (e) { console.log("posts: " + e.message); }
  },
  timeline(ctx) { const s = ctx.state, d = new Date(ctx.now), night = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() + 1000;
    return [s.tapUntil, s.at ? s.at + STALE + 1000 : 0, night].filter(x => x > ctx.now).sort((a, b) => a - b).map(at => ({ at, state: {} })); },
  actions: { async refresh(ctx) { ctx.isTap = true; return widget.load(ctx); },
    turn(ctx) { ctx.state.view = { ...ctx.state.view, [ctx.family]: !ctx.state.view[ctx.family] }; } },
  leftOut: { large: ["turn"], extraLarge: ["turn"] },
  render(ctx) {
    const s = ctx.state, f = ctx.family, small = f === "small", root = { containerBackground: { linear: [GROUND, GROUND] }, tint: BLUE, color: INK, padding: 4, ...FULL };
    if (!s.days.length) return ZStack(root, empty(ctx, small));
    const m = statsOf(s);
    const turned = s.posts.length && s.view[f];
    if (small) return turned ? ZStack(root, smallPosts(ctx)) : ZStack({ ...root, align: "topLeading" }, VStack({ align: "trailing", spacing: 0, ...FULL }, hero(ctx, m, true), Spacer({ minLength: 0 }),
      HStack({ height: 32, maxWidth: "infinity", align: "bottom", spacing: 0 }, turn(ctx, false, "bottomLeading"), Spacer({ minLength: 0 }), isOld(ctx) ? age(ctx) : bars(s, "r", s.posts.length ? 84 : 122, 24, 7))), refresh(ctx));
    if (f === "medium") return turned ? ZStack({ ...root, align: "topLeading" }, posts(ctx, 45, 1, 80), HStack({ spacing: 8, height: 32 }, refresh(ctx), wide(ctx) ? null : turn(ctx, true)))
      : HStack({ ...root, align: "top", spacing: 12 }, chart(ctx, m, 150, 66, turn(ctx, false)), VStack({ align: "trailing", spacing: 0, ...FULL }, hero(ctx, m), Spacer({ minLength: 0 }), t(s.followers === null ? "–" : full(s.followers) + " متابع", 15, "semibold")));
    const more = [block(s, "متابعين جدد باليوم", "f", 302, 40), block(s, "تفاعل باليوم", "i", 302, 40)];
    if (f === "extraWide") return HStack({ ...root, align: "top", spacing: 32 },
      VStack({ align: "trailing", spacing: 0, ...FULL }, head(ctx, m, 84, 170), Spacer(), stats(s, m), Spacer(), block(s, "متابعين جدد باليوم", "f", 335, 80)),
      s.posts.length ? VStack(FULL, posts(ctx, 57, 2)) : block(s, "تفاعل باليوم", "i", 335, 280));
    if (f === "large") return s.posts.length ? VStack({ ...root, spacing: 0 }, tightHead(ctx, m), stats(s, m), posts(ctx, 47)) : VStack({ ...root, spacing: 20 }, head(ctx, m, 48), stats(s, m), more);
    return VStack({ ...root, spacing: 14 }, head(ctx, m, 56), stats(s, m), more[0], s.posts.length ? posts(ctx, 48) : more[1]);
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const m = statsOf(ctx.state); return VStack({ spacing: 0 }, Icon("users", { font: 14, style: "fill", label: "متابع" }), t(ctx.state.followers === null ? "–" : short(ctx.state.followers), 15, "semibold", { minScale: 0.6 })); },
    rectangular: ctx => { const m = statsOf(ctx.state); return VStack({ align: "trailing", spacing: 0, ...RIGHT }, t(ctx.state.followers === null ? "إنستغرام" : full(ctx.state.followers) + " متابع", 15, "semibold"), t(m.reach === null ? "ماكو أرقام بعد" : "معدل الوصول " + full(m.reach), 15), m.reach === null ? null : t(m.change === null ? "آخر 7 أيام" : (m.change < 0 ? "أقل " : "أعلى ") + Math.min(Math.abs(m.change), 999) + "%", 15, "regular", { color: "secondary" })); },
    inline: ctx => { const m = statsOf(ctx.state); return Text(m.reach === null ? "إنستغرام" : rtl("معدل الوصول " + full(m.reach))); },
  },
};
