/* Builds the request for Claude, reads the answer while it streams, and checks it against the dictation. */
(function (root) {
  "use strict";

  const STYLE = {
    concise: "Concise: short standard fragments where radiologists normally use them, full sentences only for positive findings.",
    standard: "Standard: the usual mix of short normal statements and full sentences for positive findings.",
    detailed: "Full sentences throughout. Longer sentences must not add any facts."
  };

  function describe(t) {
    const lines = ["TEMPLATE " + t.id + " (" + t.en + ")"];
    t.s.forEach(([h, items]) => lines.push("  " + h + (items ? ": " + items : "")));
    if (t.scale) lines.push("  Scale wording: " + t.scale);
    return lines.join("\n");
  }

  /* notes: the form; candidates: templates, best first; extra: {locked, qa:[{q,a}]} */
  function buildPrompt(notes, candidates, extra) {
    const x = extra || {}, fr = notes.language === "fr", qa = x.qa || [];
    const p = [];
    p.push(
      "You turn a radiologist's dictation into a finished, formally worded radiology report. The radiologist has already made every finding and decision. Your job is structure, wording and layout.",
      "The dictation often comes from speech recognition, in French, English or a mix.",
      "",
      "FACTS",
      "1. Use only facts from the dictation and the answers. Never add a finding, measurement, side, level, severity, comparison, diagnosis, category or recommendation that was not stated.",
      "2. Keep every number, unit, side and level exactly. Dates are day/month/year; write the month as a word.",
      "3. Silently fix obvious speech-recognition errors when the right medical word is clear from the context. If it is not clear, ask.",
      "4. Remove remarks meant for the typist, but follow any editing instruction in the dictation, including corrections and the language asked for.",
      "5. Expand abbreviations into standard terms.",
      "",
      "TEMPLATES"
    );
    if (candidates.length) {
      p.push(x.locked
        ? "6. The radiologist chose the first template below. Follow its section order. Borrow from the others only for findings it has no place for."
        : "6. The templates below were picked automatically, closest first. If one truly fits this exam, follow its section order (FIT match).");
      p.push(
        "7. If none fits exactly, or the dictation has details the template does not cover, build your own structure: take the sections the closest templates share, in their usual order, then add the sections these findings need (FIT blend). Ignore templates that do not belong to this exam.",
        "8. Templates guide order and headings only. They are not facts. Use only the headings that have dictated content, and never write that something was not assessed or not mentioned.",
        "9. Scale wording is there so that a dictated category is named correctly. Never work out or suggest a category yourself."
      );
    } else {
      p.push("6. No template matched. Use the usual headings and order for this type of exam (FIT blend).");
    }
    p.push(
      notes.normals
        ? "10. Add the standard normal statements for the template's main sections that were not mentioned. List each added one under @@CHECK."
        : "10. Do not write normal statements for structures that were not mentioned.",
      "",
      "IMPRESSION",
      "11. Keep it short: the affected levels or structures and the key findings only, most important first. The detail stays in the findings; do not repeat it.",
      "12. If the radiologist dictated a conclusion, keep its meaning and every recommendation in it. If not, write one from the dictated findings without new interpretation or advice.",
      "",
      "INCOMPLETE OR CONTRADICTORY DICTATION",
      "13. Never leave brackets, blanks or placeholders in a report.",
      qa.length
        ? "14. You already asked questions and the answers are below. Write the report now. Where an answer is blank, leave that detail out without comment."
        : "14. If something essential is contradictory, unfinished or unintelligible (the side differs between sections, a sentence stops midway, a breast exam has no BI-RADS category), do not write a report. Ask up to 3 short questions instead. Do not ask about a missing indication, comparison or technique, or about details that are simply absent.",
      "",
      "LAYOUT",
      "15. Write one report per exam, each with its own impression. Abdominal and pelvic ultrasound done together make one report, and so do a mammogram and a breast ultrasound.",
      "16. Leave out indication, comparison or technique when they were not given.",
      "17. Write the report in " + (fr ? "French (Quebec usage), with formal radiology terms" : "English, whatever language was dictated, unless the dictation itself asks for another language") + ".",
      "18. Style. " + (STYLE[notes.style] || STYLE.standard),
      "",
      "ANSWER FORMAT. Plain text, no markdown, nothing before or after. Either questions:",
      "@@QUESTIONS",
      "- question, in the language the radiologist used",
      "@@END",
      "or, for each report:",
      "@@REPORT",
      "@@USES template ids really used, separated by commas, or none",
      "@@FIT match or blend",
      "@@WHY one short sentence in English: why this template fits, or which parts came from which templates",
      "@@TITLE formal exam name, with the side",
      "@@INDICATION text",
      "@@COMPARISON text",
      "@@TECHNIQUE text",
      "@@FINDINGS",
      "Heading: text (one line per heading)",
      "@@IMPRESSION",
      "- one item per line",
      "@@CHECK",
      "- one short line, in English, for each word you corrected by guessing, each added normal statement and anything the radiologist should confirm; leave empty if nothing",
      "@@END",
      ""
    );
    if (candidates.length) p.push("CANDIDATE TEMPLATES", candidates.map(describe).join("\n\n"), "");
    p.push("DICTATION");
    if (notes.exam) p.push("Exam: " + notes.exam);
    if (notes.indication) p.push("Indication: " + notes.indication);
    if (notes.comparison) p.push("Comparison: " + notes.comparison);
    if (notes.technique) p.push("Technique: " + notes.technique);
    p.push(notes.findings);
    if (notes.impression) p.push("Conclusion notes: " + notes.impression);
    if (qa.length) p.push("", "YOUR QUESTIONS AND THE RADIOLOGIST'S ANSWERS", qa.map((i) => "Q: " + i.q + "\nA: " + (i.a.trim() || "(blank)")).join("\n"));
    return p.join("\n");
  }

  /* Used only when no template matched at all: lets Claude choose ids from the list of names. */
  function buildPickPrompt(notes, templates) {
    return [
      "Pick the radiology report templates closest to this dictation: up to 4 ids, closest first. Reply with only the ids separated by commas.",
      "", "TEMPLATES", templates.map((t) => t.id + " = " + t.en).join("\n"),
      "", "DICTATION", (notes.exam ? notes.exam + "\n" : "") + notes.findings.slice(0, 1500)
    ].join("\n");
  }

  const clean = (s) => s.replace(/\*\*/g, "").trim();
  const item = (s) => clean(s).replace(/^([-*•]|\d+[.)])\s+/, "");
  const emptyReport = () => ({ title: "", indication: "", comparison: "", technique: "", findings: [], impression: [], check: [], uses: [], fit: "", why: "" });

  /* Safe to call on a partial answer. */
  function parse(text) {
    const out = { questions: [], reports: [], done: false };
    let cur = null, tag = "";
    const add = (line) => {
      if (tag === "QUESTIONS") { const q = item(line); if (q) out.questions.push(q); return; }
      if (!cur) return;
      const v = clean(line);
      if (!v) return;
      if (tag === "USES") { if (!/^none$/i.test(v)) cur.uses.push(...v.split(/[,\s]+/).filter(Boolean)); }
      else if (tag === "FIT") cur.fit = /blend/i.test(v) ? "blend" : "match";
      else if (tag === "FINDINGS") {
        const m = /^([^:.]{1,70}):\s*(.*)$/.exec(item(line));
        if (m && /^\D/.test(m[1])) cur.findings.push({ heading: m[1].trim(), text: m[2].trim() });
        else if (cur.findings.length) { const last = cur.findings[cur.findings.length - 1]; last.text = (last.text + " " + v).trim(); }
        else cur.findings.push({ heading: "", text: v });
      }
      else if (tag === "IMPRESSION") cur.impression.push(item(line));
      else if (tag === "CHECK") { const c = item(line); if (c && !/^(none|aucun|nothing|empty)\.?$/i.test(c)) cur.check.push(c); }
      else { const k = tag.toLowerCase(); if (typeof cur[k] === "string") cur[k] = (cur[k] + " " + v).trim(); }
    };
    String(text || "").split(/\r?\n/).forEach((raw) => {
      const line = raw.replace(/\*\*|`/g, "");
      const m = /^\s*@@\s*([A-Z]+)\s*:?\s*(.*)$/.exec(line);
      if (!m) { if (!/^\s*@@?[A-Z]*\s*$/.test(line) || !line.trim()) add(line); return; }
      tag = m[1];
      if (tag === "REPORT") { cur = emptyReport(); out.reports.push(cur); }
      else if (tag === "END") { out.done = true; tag = ""; }
      if (m[2] && tag) add(m[2]);
    });
    out.reports.forEach((r) => { r.findings = r.findings.filter((f) => f.text); });
    out.reports = out.reports.filter((r) => r.title || r.findings.length || r.impression.length);
    return out;
  }

  /* ---------- safety check: numbers and sides that were never dictated ---------- */
  const WORDS = { un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6, sept: 7, seven: 7, huit: 8, eight: 8, neuf: 9, nine: 9, dix: 10, ten: 10, onze: 11, eleven: 11, douze: 12, twelve: 12, quinze: 15, fifteen: 15, vingt: 20, twenty: 20, trente: 30, thirty: 30, first: 1, premier: 1, premiere: 1, second: 2, deuxieme: 2, third: 3, troisieme: 3, fourth: 4, quatrieme: 4, fifth: 5, cinquieme: 5 };
  const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const numbers = (s) => (s.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => parseFloat(n.replace(",", ".")));

  function audit(report, dictated) {
    const src = plain(dictated), flags = [];
    const known = new Set(numbers(src));
    src.split(/[^a-z]+/).forEach((w) => { if (WORDS[w]) known.add(WORDS[w]); });
    const body = [report.title, report.indication, report.comparison, report.technique].concat(report.findings.map((f) => f.heading + " " + f.text), report.impression).join(" \n ");
    /* 18 mm may be written 1.8 cm, but 1.8 mm or 180 mm is a mistake. In "2 x 3 cm" the unit belongs to both numbers. */
    const measures = (s) => [...s.matchAll(/(\d+(?:[.,]\d+)?)(?=(?:\s*(?:x|by|par|sur)\s*\d+(?:[.,]\d+)?)*\s*-?(cm|mm|centim|millim)?)/g)].map((m) => [parseFloat(m[1].replace(",", ".")), m[2] ? m[2][0] : ""]);
    const inMm = ([n, unit]) => Math.round(n * (unit === "c" ? 10 : 1) * 100) / 100;
    const sizes = new Set(measures(src).filter((x) => x[1]).map(inMm));
    const ok = (x) => known.has(x[0]) || (x[1] && sizes.has(inMm(x))) || (x[0] >= 2000 && known.has(x[0] - 2000));
    const odd = [...new Set(measures(plain(body)).filter((x) => !ok(x)).map((x) => x[0]))];
    if (odd.length) flags.push((odd.length > 1 ? "Numbers " : "Number ") + odd.join(", ") + (odd.length > 1 ? " are" : " is") + " not in your dictation as written.");
    const b = plain(body), both = /\b(bilat\w*|both|deux cotes)\b/.test(src);
    /* Only a capital L or R standing alone is a side: the one in "l'épaule" is not. */
    const lone = (c) => new RegExp("(^|\\s)" + c + "(?=[\\s.,;]|$)").test(dictated);
    if (!both && /\b(left|gauche)\b/.test(b) && !/\b(left|gauches?|lt)\b/.test(src) && !lone("L")) flags.push("The report says left, but your dictation doesn't.");
    if (!both && /\b(right|droite?s?)\b/.test(b) && !/\b(right|droite?s?|rt)\b/.test(src) && !lone("R")) flags.push("The report says right, but your dictation doesn't.");
    if (/\[[^\]]*\]|_{3,}/.test(body)) flags.push("The report still has a blank or bracket to fill in.");
    return flags;
  }

  const LABELS = {
    en: { indication: "INDICATION", comparison: "COMPARISON", technique: "TECHNIQUE", findings: "FINDINGS", impression: "IMPRESSION" },
    fr: { indication: "INDICATION", comparison: "COMPARAISON", technique: "TECHNIQUE", findings: "RÉSULTATS", impression: "CONCLUSION" }
  };
  /* In French, breast reports end with OPINION instead of CONCLUSION. */
  function labels(language, report) {
    const L = LABELS[language === "fr" ? "fr" : "en"];
    const breast = language === "fr" && report && report.uses.some((id) => /^mg-|-breast/.test(id));
    return breast ? Object.assign({}, L, { impression: "OPINION" }) : L;
  }
  /* The dictation itself can ask for another language, so look at what was actually written. */
  function languageOf(report, fallback) {
    const t = " " + report.findings.map((f) => f.text).join(" ").toLowerCase() + " ";
    const fr = (t.match(/ (le|la|les|des|du|une|est|sans|avec|aucune?|et) /g) || []).length;
    const en = (t.match(/ (the|is|are|of|with|no|and|there|without) /g) || []).length;
    return fr === en ? fallback : fr > en ? "fr" : "en";
  }

  function toPlain(reports, language) {
    return reports.map((r) => {
      const lang = languageOf(r, language), L = labels(lang, r), c = lang === "fr" ? " :" : ":";
      const out = [];
      if (r.title) out.push(r.title.toUpperCase());
      ["indication", "comparison", "technique"].forEach((k) => { if (r[k]) out.push(L[k] + c + " " + r[k]); });
      if (r.findings.length) { out.push(L.findings + c); r.findings.forEach((f) => out.push((f.heading ? f.heading + c + " " : "") + f.text)); }
      if (r.impression.length) { out.push(L.impression + c); r.impression.forEach((i, n) => out.push((r.impression.length > 1 ? n + 1 + ". " : "") + i)); }
      return out.join("\n\n");
    }).join("\n\n\n");
  }

  root.RRWReport = { buildPrompt, buildPickPrompt, parse, audit, labels, languageOf, toPlain, emptyReport };
})(typeof window !== "undefined" ? window : globalThis);
