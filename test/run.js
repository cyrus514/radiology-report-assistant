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
// The documentation has to name files that exist, and leave none out.
const docs = ["README.md", "NOTICE.md"].map((f) => fs.readFileSync(path.join(root, f), "utf8")).join("\n");
const named = [...docs.matchAll(/`([\w./-]+(?:\.(?:js|html|txt|md|ps1|json)|\/))`|\]\((?!https?:)([^)#]+)\)/g)].map((m) => m[1] || m[2]);
const missing = named.filter((f) => !fs.existsSync(path.join(root, f))).map((f) => "documentation names a missing file: " + f)
  .concat(fs.readdirSync(root).filter((f) => !f.startsWith(".") && f !== "README.md" && !docs.includes(f)).map((f) => "documentation leaves out " + f));
missing.forEach((f) => console.log("DOCS " + f));
fails.forEach((f) => console.log("FAIL " + f));
console.log((total - fails.length) + " of " + total + " checks passed");
process.exit(fails.length || missing.length ? 1 : 0);
