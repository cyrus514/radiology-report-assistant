// node test/run.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
require("../text.js");
require("../matcher.js");
require("../report.js");
require("../side.js");
const runTests = require("./tests.js");
const { total, fails } = runTests({
  recommendations: json("data/recommendations.json"),
  templates: json("data/templates.json"), concepts: json("data/concepts.json"), sources: json("data/sources.json"), cases: json("test/cases.json"),
  M: globalThis.RRWMatcher, R: globalThis.RRWReport, T: globalThis.RRWText
});
// The documentation has to name files that exist, and leave none out. Links and pictures are relative to the document.
const pages = ["README.md", "NOTICE.md"].concat(fs.readdirSync(path.join(root, "docs")).filter((f) => f.endsWith(".md")).map((f) => "docs/" + f));
const missing = [], used = new Set();
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/ /g, "-");
const anchors = (f) => fs.readFileSync(path.join(root, f), "utf8").split("\n").filter((l) => /^#+ /.test(l)).map((l) => slug(l.replace(/^#+ /, "")));
let all = "";
pages.forEach((page) => {
  const text = fs.readFileSync(path.join(root, page), "utf8"); all += text;
  for (const m of text.matchAll(/`([\w./-]+(?:\.(?:js|html|txt|md|ps1|json)|\/))`/g)) if (!fs.existsSync(path.join(root, m[1]))) missing.push(page + " names a missing file: " + m[1]);
  for (const m of text.matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g)) {
    const link = m[1] || m[2]; if (/^https?:/.test(link)) continue;
    const [file, anchor] = link.split("#"), target = file ? path.posix.join(path.posix.dirname(page), file) : page;
    if (!fs.existsSync(path.join(root, target))) missing.push(page + " links to a missing file: " + link);
    else if (anchor && !anchors(target).includes(anchor)) missing.push(page + " links to a missing heading: " + link);
    used.add(target);
  }
});
fs.readdirSync(root).filter((f) => !f.startsWith(".") && f !== "README.md" && !all.includes(f)).forEach((f) => missing.push("documentation leaves out " + f));
fs.readdirSync(path.join(root, "docs/images")).filter((f) => !used.has("docs/images/" + f)).forEach((f) => missing.push("unused picture: " + f));
missing.forEach((f) => console.log("DOCS " + f));
fails.forEach((f) => console.log("FAIL " + f));
console.log((total - fails.length) + " of " + total + " checks passed");
process.exit(fails.length || missing.length ? 1 : 0);
