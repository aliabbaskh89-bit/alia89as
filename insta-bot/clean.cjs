const fs = require("fs");
const cleanMsg = (t) => (t || "").replace(/\s*🔒?\s*لازم يتابعني حتى ياخذ الرابط[\s\S]*$/, "").replace(/\s*💾?\s*حفظ\s*(إلغاء|حذف)[\s\S]*$/, "").trim();
const c = JSON.parse(fs.readFileSync("config.json", "utf8"));
let n = 0;
for (const p of c.posts || []) { const m = cleanMsg(p.message); if (m !== (p.message || "")) { p.message = m; n++; } }
fs.writeFileSync("config.json", JSON.stringify(c, null, 2));
console.log("CLEANED POSTS:", n);
