/* Builds the request for Claude, reads the answer while it streams, and checks it against the dictation. */
(function (root) {
  "use strict";

  const { fold, quantities } = root.RRWText || (typeof require !== "undefined" && (require("./text.js"), root.RRWText));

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
      notes.normals
        ? "1. Use only facts from the dictation and answers, with one exception for the standard normal statements in rule 10. Never invent a measurement, side, level, severity, comparison, diagnosis, category or recommendation."
        : "1. Use only facts from the dictation and the answers. Never add a finding, measurement, side, level, severity, comparison, diagnosis, category or recommendation that was not stated.",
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
        x.locked
          ? "7. Keep the chosen order. Use FIT match if the first template suffices and FIT blend if you need extra sections."
          : "7. If none fits exactly, or the dictation has details the template does not cover, build your own structure: take the sections the closest templates share, in their usual order, then add the sections these findings need (FIT blend). Ignore templates that do not belong to this exam.",
        "8. Templates guide order and headings only. They are not facts. " + (notes.normals
          ? "Use headings with dictated content or a normal statement allowed by rule 10."
          : "Use only the headings that have dictated content.") + " Never write that something was not assessed or not mentioned.",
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
        : "14. If something essential is contradictory, unfinished or unintelligible (the side differs between sections, a sentence stops midway, a breast imaging assessment that requires a BI-RADS category lacks one), do not write a report. Ask up to 3 short questions instead. Do not ask about a missing indication, comparison or technique, or about details that are simply absent.",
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
      "@@LANG en or fr, the language this report is written in",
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
  const emptyReport = () => ({ lang: "", title: "", indication: "", comparison: "", technique: "", findings: [], impression: [], check: [], uses: [], fit: "", why: "" });

  /* Safe to call on a partial answer. */
  function parse(text) {
    const out = { questions: [], reports: [], done: false };
    let cur = null, tag = "", indent = 0;
    const aliases = { RAPPORT: "REPORT", LANGUE: "LANG", TITRE: "TITLE", COMPARAISON: "COMPARISON",
      CHECKS: "CHECK", CHECKLIST: "CHECK", VERIFICATIONS: "CHECK", VERIFY: "CHECK", QUESTION: "QUESTIONS",
      RESULTATS: "FINDINGS", OBSERVATIONS: "FINDINGS", CONCLUSION: "IMPRESSION", OPINION: "IMPRESSION", FIN: "END" };
    const tags = ["REPORT", "QUESTIONS", "LANG", "USES", "FIT", "WHY", "TITLE", "INDICATION", "COMPARISON", "TECHNIQUE", "FINDINGS", "IMPRESSION", "CHECK", "END"];
    function append(list, line) {
      const value = item(line), depth = line.search(/\S/);
      if (!value) return;
      if (list.length && depth > indent && value === clean(line)) list[list.length - 1] += " " + value;
      else { list.push(value); indent = depth; }
    }
    const add = (line) => {
      if (tag === "QUESTIONS") { append(out.questions, line); return; }
      if (!cur) return;
      const v = clean(line);
      if (!v) return;
      if (tag === "USES") cur.uses.push(...v.split(/[,\s]+/).map((id) => id.replace(/\.$/, "")).filter((id) => id && !/^(none|aucun)$/i.test(id)));
      else if (tag === "LANG") cur.lang = /^fr/i.test(v) ? "fr" : /^(en|an)/i.test(v) ? "en" : "";
      else if (tag === "FIT") cur.fit = /blend/i.test(v) ? "blend" : "match";
      else if (tag === "FINDINGS") {
        const last = cur.findings[cur.findings.length - 1], depth = line.search(/\S/);
        // A colon between digits is part of a clock position or ratio.
        const content = item(line);
        const level = /^(?:[CDTLS]\d{1,2})(?:[-/–][CDTLS]?\d{1,2})? *:/i.exec(content);
        const sep = level ? level[0].length - 1 : content.search(/(?<!\d):|:(?!\d)/);
        const heading = content.slice(0, sep).trim();
        const clockSite = /^\d{1,2}:\d\d$/.test(heading) && last && /breast|sein/i.test(last.heading);
        const sentence = /\b[a-z]{5,}\. +/i.test(heading);
        if (sep > 0 && !sentence && !clockSite && (!last || depth <= indent)) {
          cur.findings.push({ heading, text: content.slice(sep + 1).trim() });
          indent = depth;
        } else if (last) last.text = (last.text + " " + v).trim();
        else { cur.findings.push({ heading: "", text: v }); indent = depth; }
      }
      else if (tag === "IMPRESSION") append(cur.impression, line);
      else if (tag === "CHECK") { const c = item(line); if (!/^([-–—.]*|none|aucune?|nothing(?: to check)?|rien(?: à vérifier)?|empty|n\/a)\.?$/i.test(c)) append(cur.check, line); }
      else { const k = tag.toLowerCase(); if (typeof cur[k] === "string") cur[k] = (cur[k] + " " + v).trim(); }
    };
    String(text || "").split(/\r\n?|\n|[ \t]+(?=@@\p{L})/u).forEach((raw) => {
      const line = raw.replace(/\*\*|\x60/g, "").replace(/^\s*#+\s*(?=@@)/, "");
      const plain = cur && /^(FINDINGS|IMPRESSION)$/.test(tag) && /^\s*(IMPRESSION|CONCLUSION|OPINION|CHECKS?|CHECKLIST)\s*:\s*(.*)$/i.exec(line);
      const m = plain || /^\s*@@\s*([\p{L}_-]+)\s*:?\s*(.*)$/u.exec(line);
      if (!m) { if (!/^\s*@@?[A-Z]*\s*$/i.test(line)) add(line); return; }
      const name = fold(m[1]).toUpperCase();
      const next = aliases[name] || name;
      if (next === "END") { out.done = true; tag = ""; cur = null; return; }
      if (next === "CHECK" && !cur && out.done) cur = out.reports[out.reports.length - 1];
      if (next === "REPORT" || (!cur && tags.includes(next) && next !== "QUESTIONS")) {
        cur = emptyReport(); out.reports.push(cur); out.done = false;
      }
      if (next === "QUESTIONS") out.done = false;
      if (!tags.includes(next)) {
        // Keep unexpected sections for review, but hide unfinished streaming markers.
        if (cur && (m[2] || !tags.some((s) => s.startsWith(next)))) {
          tag = "FINDINGS";
          add(m[1] + ": " + m[2]);
          cur.check.push("Check unexpected section " + m[1] + ".");
        }
        return;
      }
      tag = next; indent = 0;
      if (tag === "REPORT" && m[2] && !/^\d+$/.test(m[2])) cur.title = clean(m[2]);
      else if (m[2]) add(m[2]);
    });
    out.reports.forEach((r) => r.findings.forEach((f) => {
      if (!f.text) { f.text = f.heading + ":"; f.heading = ""; }
    }));
    if (!out.done && cur && !cur.title && !cur.findings.length && !cur.impression.length) out.incomplete = true;
    out.reports = out.reports.filter((r) => r.title || r.findings.length || r.impression.length);
    return out;
  }

  // Use explicit pairs to check local laterality when both sides occur in
  // the same dictation. Only compare unambiguous single-sided clauses.
  const PAIRED = [
    "knees?|genoux?", "hips?|hanches?", "breasts?|seins?", "kidneys?|reins?", "lungs?|poumons?",
    "shoulders?|epaules?", "ovary|ovaries|ovaires?", "eyes?|yeux|oeil", "ankles?|chevilles?", "foot|feet|pieds?",
    "arms?|bras", "legs?|jambes?", "wrists?|poignets?", "elbows?|coudes?", "hands?|mains?", "ears?|oreilles?",
    "testis|testes|testicules?", "adrenals?|surrenales?", "ureters?|ureteres?", "carotids?|carotides?"
  ];
  const PAIR = new RegExp("^(?:lower |upper )?(?:" + PAIRED.join("|") + "|limbs|extremities|membres)\\b");
  // "Two knees" and "both knees" designate a pair. "Two nodules" is a count.
  function pairs(text) {
    return text.replace(/\b(?:(?:les|des|ses) deux|two|deux|2) +/gi, (phrase, i) => {
      const after = fold(text.slice(i + phrase.length, i + phrase.length + 24));
      return PAIR.test(after) || /^menisques\b/.test(after) ? "both " : phrase;
    });
  }
  const numbers = (text) => quantities(pairs(text), true);
  const ORGANS = PAIRED.map((a) => new RegExp("\\b(?:" + a + ")\\b"));
  function sides(text) {
    // Exclude French articles, spine levels, density categories and units
    // before interpreting capital letters as shorthand for a side.
    const letters = text.replace(/\d *[LG]\b/g, "").replace(/\b[LD] *\d/g, "").replace(/\bL['’\-]|\bR\/O\b/g, "")
      .replace(/\b(?:density|densité|type|category|catégorie|classe)(?: mammaire)? *:? *D\b/gi, "");
    const src = fold(pairs(letters).replace(/\bdeux côtes\b/gi, "two ribs")).replace(/\bleft in (?:place|situ)\b/g, "");
    const left = /\b(left|gauches?|lt|lul|lll|lsg|lig)\b/.test(src) || /\b[LG]\b/.test(letters);
    const right = /\b(right|droite?s?|rt|rul|rml|rll|lsd|lid)\b/.test(src) || /\b[RD]\b/.test(letters);
    const both = /\b(bilat\w*|b\/l|both sides|deux cotes)\b/.test(src) || src.split(/\bboth +/).slice(1).some((s) => PAIR.test(s));
    return { left: left || both, right: right || both };
  }

  function sidedFacts(text) {
    const facts = { left: new Set(), right: new Set() };
    text.replace(/\b(left and right|right and left)\b/gi, "bilateral").split(/[\r\n;]+|[.,](?!\d)|\b(?:and|et)\b(?=\s+(?:the )?(?:left|right|à gauche|à droite)\b)/i).forEach((line) => {
      const s = sides(line);
      if (s.left === s.right) return;
      const set = s.left ? facts.left : facts.right, f = fold(line);
      const organs = ORGANS.filter((re) => re.test(f));
      if (organs.length === 1) set.add("organ:" + ORGANS.indexOf(organs[0]));
      quantities(line, true).forEach((q) => { if (q.mm !== null) set.add(q.key); });
    });
    return facts;
  }

  /* ---------- safety check: numbers and sides that were never dictated ---------- */
  function audit(report, dictated) {
    const flags = [], said = numbers(dictated);
    const body = [report.title, report.indication, report.comparison, report.technique].concat(report.findings.map((f) => f.heading + " " + f.text), report.impression).join(" \n ");
    // A size has to match as a size: 18 mm may be written 1.8 cm, but not 1.8 mm or 18 cm.
    const known = new Set(said.map((q) => q.key));
    // A usual unit may be added to a number dictated without one (PSA 6.2 ng/mL), but never mm or cm: that would invent a size.
    const ok = (q) => known.has(q.key) || (q.mm === null && /^(?:ng\/ml|mmhg|hu|bpm|°|year|%):/.test(q.key) && known.has(":" + q.n));
    const odd = [...new Set(numbers(body).filter((q) => !ok(q)).map((q) => q.as))];
    if (odd.length) flags.push((odd.length > 1 ? "Numbers " : "Number ") + odd.join(", ") + (odd.length > 1 ? " are" : " is") + " not in your dictation as written.");

    const src = sides(dictated), written = sides(body);
    if (written.left && !src.left) flags.push("The report says left, but your dictation doesn't.");
    if (written.right && !src.right) flags.push("The report says right, but your dictation doesn't.");
    if (src.left && src.right) {
      const source = sidedFacts(dictated), result = sidedFacts(body);
      ["left", "right"].forEach((side) => {
        const other = side === "left" ? "right" : "left";
        if ([...result[side]].some((fact) => source[other].has(fact) && !source[side].has(fact))) {
          flags.push("Check the " + side + " side. A structure or measurement was dictated on the " + other + ".");
        }
      });
    }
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
    const breast = language === "fr" && report && report.uses.some((id) => /^mg-|-breast|^us-gynecomastia$/.test(id));
    return breast ? Object.assign({}, L, { impression: "OPINION" }) : L;
  }
  /* The dictation itself can ask for another language, so Claude says which one it used. Without that, guess from the words. */
  function languageOf(report, fallback) {
    if (report.lang) return report.lang;
    const t = " " + [report.title].concat(report.findings.map((f) => f.heading + " " + f.text), report.impression).join(" ").toLowerCase().replace(/[^\p{L}]+/gu, "  ") + " ";
    const fr = (t.match(/ (le|la|les|des|du|de|une|est|sans|avec|aucune?|et) |[éèêàç]/g) || []).length;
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
