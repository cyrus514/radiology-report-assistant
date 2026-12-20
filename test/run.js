// node test/run.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
require("../text.js");
require("../matcher.js");
require("../report.js");
const runTests = require("./tests.js");
const { total, fails } = runTests({
  recommendations: json("data/recommendations.json"),
  templates: json("data/templates.json"), concepts: json("data/concepts.json"), sources: json("data/sources.json"), cases: json("test/cases.json"),
  M: globalThis.RRWMatcher, R: globalThis.RRWReport, T: globalThis.RRWText
});
fails.forEach((f) => console.log("FAIL " + f));
console.log((total - fails.length) + " of " + total + " checks passed");
process.exit(fails.length ? 1 : 0);
