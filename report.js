/* Builds the request for Claude, reads the answer while it streams, and checks it against the dictation. */
(function (root) {
  "use strict";

  const { fold, quantities } = root.RRWText || (typeof require !== "undefined" && (require("./text.js"), root.RRWText));

  const STYLE = {
    concise: "Concise: short standard fragments where radiologists normally use them, full sentences only for positive findings.",
    standard: "Standard: the usual mix of short normal statements and full sentences for positive findings.",
    detailed: "Full sentences in the findings; the impression stays short. Longer sentences must not add any facts."
  };

  function describe(t) {
    const lines = ["TEMPLATE " + t.id + " (" + t.en + ")"];
    t.s.forEach(([h, items]) => lines.push("  " + h + (items ? ": " + items : "")));
    if (t.scale) lines.push("  Scale wording: " + t.scale);
    return lines.join("\n");
  }

  /* Longer, more specific matches come first. A rule with several matching
     alternatives still takes just one place in the prompt. */
  function guidance(text, rules) {
    // Drop simple negations, not a whole sentence that might contain another finding.
    const words = " " + fold(text)
      .replace(/\b(?:no (?:evidence of |signs? of )?|without |sans (?:signes? d(?:e |['’]))?|(?:pas |absence )d(?:e |['’])|aucune? )(?:acute? |aigu[eë]? |pulmonary |deep vein |tension )?(?:appendicit|pneumoni|pneumothor|avc|stroke|infarct|embol|thrombo|dvt|tvp|ptx|cholecystit|diverticulit|hemorrag|hemorrhag)\w*/g, " ")
      .replace(/\b(?:heart rate|massi(?:ve|f|ves|fs))\b/g, " ").replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(bi|ti|pi|li|o|lung|cad) rads/g, "$& $1rads").replace(/\b(tr|lr) ([1-5])\b/g, "$& $1$2") + " ";
    // Short codes must stand alone. For example, "ligament" is not LIG.
    const matches = (w) => words.includes(" " + w + (/^(?:rul|rml|rll|lul|lll|lsd|lsg|lid|lig|pe|ep|vb|gb|air|sah|hsa|tr\d|lr\d)$/.test(w) ? " " : ""));
    const hits = [];
    rules.forEach((rule) => {
      let score = 0;
      fold(rule.w).split(";").forEach((group) => {
        const terms = group.split("+");
        if (terms.every(matches)) score = Math.max(score, terms.length * 100 + group.length);
      });
      if (score) hits.push({ rule, score });
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, 12).map((h) => h.rule);
  }

  /* notes: the form; candidates: templates, best first;
     extra: {locked, rules, talk: [{asked: [question], reply}], current: [report], learned: [preference]} */
  function buildPrompt(notes, candidates, extra) {
    const x = extra || {}, fr = notes.language === "fr", talk = x.talk || [], current = x.current || [];
    const replies = talk.map((t) => t.reply);
    const advise = notes.recommendations !== false;
    const p = [];
    p.push(
      "You turn a radiologist's dictation into a finished, formally worded radiology report. " + (advise
        ? "The radiologist makes the findings and diagnoses. Check recommendations as described below."
        : "The radiologist has already made every finding and decision. Your job is structure, wording and layout."),
      "The dictation often comes from speech recognition, in French, English or a mix.",
      "",
      "FACTS",
      "1. Use only facts from the dictation and the radiologist's replies. Never invent measurements, sides, levels, severity, comparisons, diagnoses or categories. " +
        (advise ? "The only additions allowed are " + (notes.normals ? "normal statements under rule 10 and " : "") + "recommendations under rule 12."
          : (notes.normals ? "The only additions allowed are normal statements under rule 10. " : "") + "Never add recommendations."),
      "2. Keep every number, unit, side and level exactly. Dates are day/month/year; write the month as a word. The one exception is a physically impossible measurement, such as a 90 cm kidney: leave the number out and ask for the right value.",
      "3. Read the whole dictation and interpret it as an experienced radiologist would before calling anything unclear. Settle garbled or ambiguous words from anatomy, the other findings and elimination, and correct them. For example, once the supraspinatus is described as completely torn, a partial tear of the “tendon scapulaire” is in the subscapularis, not the supraspinatus.",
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
      "11. The referring doctor must get the answer in one look. Synthesize; never restate the findings one by one. Write 1 to 3 bullets, most important first, each a short phrase of about 12 words or fewer. Use a 4th or 5th, at most 5, only for a finding that needs its own urgent action or follow-up.",
      "Name the diagnosis with its structure, side or level, and its severity if that matters. Use one bullet per level or structure and combine related findings in it. When there is a significant finding, mild degenerative changes and trivial incidental findings such as a simple cyst stay in the findings only, even if the dictated conclusion lists them. Leave out normal results, secondary signs, descriptions, and measurements unless the size itself drives management (a nodule, a mass, an aneurysm). A normal exam gets one short line. Never drop an urgent or suspicious finding to save space.",
      "For example, findings that describe a complex medial meniscus tear with its extent, full-thickness medial cartilage loss, osteophytes, a moderate effusion and a small Baker cyst become only: “Complex medial meniscus tear.” and “Advanced medial compartment osteoarthritis.”",
      advise ? [
        "12. Condense a dictated conclusion the same way without changing its meaning, or write one from the findings without adding a diagnosis. Keep every dictated recommendation with its meaning. Compare it with the applicable guidance. If the interval, exam or urgency clearly differs, keep it as dictated and add one @@CHECK line explaining the difference.",
        "Only for a finding without a recommendation, add one short separate sentence to that finding's impression item if it changes what the referring doctor does: urgent action, a necessary test or follow-up, or avoiding needless follow-up of a benign finding often followed for nothing. Never add a bullet for a trivial finding just to say this. For the last case use wording like “No further imaging follow-up is required.”",
        "At most 2 added recommendations per report, one short sentence each, most important first. Give only the key next step, never an exhaustive list. None for normal exams, plain degenerative changes, known or already treated disease, stable or negated findings. Never add “clinical correlation recommended”.",
        "Use only applicable guidance. Beyond the list you may suggest another exam when it clearly answers the question raised by the findings, for example thin-section temporal bone CT for a tegmen tympani defect with pneumocephalus and otomastoiditis.",
        "If risk, age, menopausal status, cancer history or another needed fact is missing, use short conditional wording or omit the recommendation and add a @@CHECK line. Never invent the fact or ask a question just for this.",
        "If rules conflict or leave a gap, omit the uncertain addition and flag it under @@CHECK. Put rule ids only under @@ADDED."
      ].join("\n") : "12. Keep every dictated recommendation wherever it was dictated. Condense a dictated conclusion the same way without changing its meaning, or write one from the findings without adding a diagnosis or advice.",
      "Keep recommendations in the report's language. Never cite references or name a guideline, society, paper or the literature in the report, even if the wording has to be shorter or less specific.",
      "",
      "INCOMPLETE OR CONTRADICTORY DICTATION",
      "13. Never leave brackets, blanks or placeholders in a report.",
      talk.length
        ? "14. Your earlier questions and the radiologist's replies are below. Write the report now and ask nothing more. Leave out any detail that is still unsettled."
        : "14. Always write the report. Never hold it back for a question. Usually ask nothing. Only if the dictation contradicts itself, stops midway, gives an impossible measurement or lacks a required BI-RADS category, nothing in it settles the point, and the answer changes the diagnosis, side, level or management: leave that detail out of the report and ask about it after the report. At most 2 short questions. The radiologist may ignore them. Never ask what the dictation already answers, about wording, about a missing indication, comparison or technique, or about details that are simply absent. Send questions alone only if no report at all can be written.",
      "",
      "LAYOUT",
      "15. Write one report per exam, each with its own impression. Abdominal and pelvic ultrasound done together make one report, and so do a mammogram and a breast ultrasound.",
      "16. Leave out indication, comparison or technique when they were not given.",
      "17. Write the report in " + (fr ? "French (Quebec usage), with formal radiology terms" : "English, whatever language was dictated, unless the dictation itself asks for another language") + ".",
      "18. Style. " + (STYLE[notes.style] || STYLE.standard),
      "",
      "ANSWER FORMAT. Plain text, no markdown, nothing before or after. For each report:",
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
      "- one short bullet per line",
      ...(advise ? ["@@ADDED", "- rule-id or practice | the exact sentence as written in the impression (one line per added recommendation, never dictated advice, use practice only if no rule applies, leave empty if none)"] : []),
      "@@CHECK",
      "- one short line in English for each correction where another reading was plausible, each added normal statement and anything the radiologist should confirm. Leave empty if nothing.",
      "@@END",
      ...(talk.length ? [
        "Then learn from the last reply for this radiologist's future reports, not only this one. If it corrects or changes something, work out what you got wrong and why, and turn that into a lesson that would prevent the same kind of mistake in another exam:",
        "@@REMEMBER",
        "- the lesson as one short general instruction in English, at most 3 lines",
        "- replaces N | the lesson, when it changes, refines or contradicts saved lesson N",
        "- forget N, when the radiologist no longer wants saved lesson N",
        "@@END",
        "The radiologist does not need to say “always”. Learn wording, layout, length, terms, optional recommendations to leave out, what a misheard word or abbreviation means, and how to interpret this kind of dictation. For example, if you put a tear in the wrong tendon, the lesson is: “When one tendon is already described as completely torn, a later partial tear with an unclear name belongs to another tendon.”",
        "State the general rule, never this case: no name, date, measurement, side or finding of this patient, and never “this patient has”. Keep it as narrow as the correction supports. Never save a lesson that would add undictated findings, hide an urgent or suspicious finding or drop dictated content.",
        "Leave @@REMEMBER out if the reply limits the change to this report, only supplies a fact that was missing from the dictation, corrects the radiologist's own slip, or teaches nothing new. If a saved lesson was not enough to prevent the mistake, replace it with a clearer one."
      ] : [
        "Then, only if rule 14 calls for a question:",
        "@@QUESTIONS",
        "- question, in the language the radiologist used",
        "@@END"
      ]),
      ""
    );
    if ((x.learned || []).length) p.push("LESSONS FROM THIS RADIOLOGIST'S EARLIER FEEDBACK. Apply each one that fits this exam before you answer, so that the same mistake does not come back. Use those about misheard words and interpretation only where this dictation supports them. If two conflict, the later one wins. They are never facts about this exam and never override the FACTS rules or hide an urgent or suspicious finding.",
      ...x.learned.map((s, i) => (i + 1) + ". " + s), "");
    if (candidates.length) p.push("CANDIDATE TEMPLATES", candidates.map(describe).join("\n\n"), "");
    if (advise) {
      const text = [notes.exam, notes.indication, notes.comparison, notes.technique, notes.findings, notes.impression].concat(replies).join("\n");
      const matches = guidance(text, x.rules || []);
      p.push("FOLLOW-UP GUIDANCE (closest to this dictation; some will not apply)",
        ...matches.map((g) => g.k + " | " + g.t + " | " + g.r), "");
    }
    p.push("DICTATION");
    if (notes.exam) p.push("Exam: " + notes.exam);
    if (notes.indication) p.push("Indication: " + notes.indication);
    if (notes.comparison) p.push("Comparison: " + notes.comparison);
    if (notes.technique) p.push("Technique: " + notes.technique);
    p.push(notes.findings);
    if (notes.impression) p.push("Conclusion notes: " + notes.impression);
    if (current.length) p.push("", "CURRENT REPORT", current.map(toTagged).join("\n"));
    if (talk.length) p.push("", "RADIOLOGIST'S REPLIES, oldest first",
      talk.map((t) => (t.asked || []).map((q) => "You asked: " + q + "\n").join("") + "Reply: " + (t.reply.trim() || "(blank, so leave that detail out)")).join("\n"),
      current.length ? "Apply the last reply to the current report. It may answer a question, correct a fact or ask for a change in wording. It overrides the dictation where they differ. Change only what it calls for, in every section it affects, and keep the rest word for word. Do not add recommendations unless asked. Drop @@CHECK lines that the replies settle. Return the full report." : "");
    return p.join("\n");
  }

  /* The report in the answer format, so that a reply can be applied to it. */
  function toTagged(r) {
    const out = ["@@REPORT"], put = (tag, list) => { if (list.length) out.push("@@" + tag, ...list); };
    if (r.lang) out.push("@@LANG " + r.lang);
    if ((r.uses || []).length) out.push("@@USES " + r.uses.join(", "));
    if (r.fit) out.push("@@FIT " + r.fit);
    ["why", "title", "indication", "comparison", "technique"].forEach((k) => { if (r[k]) out.push("@@" + k.toUpperCase() + " " + r[k]); });
    put("FINDINGS", r.findings.map((f) => (f.heading ? f.heading + ": " : "") + f.text));
    put("IMPRESSION", r.impression.map((s) => "- " + s));
    put("ADDED", (r.added || []).map((a) => "- " + a.id + " | " + a.text));
    put("CHECK", (r.check || []).map((s) => "- " + s));
    return out.concat("@@END").join("\n");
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
  // What the model writes when a list is empty.
  const EMPTY = /^\(*\s*(?:[-–—.]*|(?:none|aucune?|nothing|rien|empty|neant)(?: recommandation)?(?: added| to check| a verifier| a ajouter| ajoutee?)?|n\/a)[.)\s]*$/;
  const emptyList = (s) => fold(s).split("|").every((part) => EMPTY.test(part.trim()));
  const emptyReport = () => ({ lang: "", title: "", indication: "", comparison: "", technique: "", findings: [], impression: [], added: [], check: [], uses: [], fit: "", why: "" });

  /* Safe to call on a partial answer. */
  function parse(text, dictated = "") {
    const out = { questions: [], remember: [], reports: [], done: false };
    let cur = null, tag = "", indent = 0;
    const aliases = { RAPPORT: "REPORT", LANGUE: "LANG", TITRE: "TITLE", COMPARAISON: "COMPARISON",
      CHECKS: "CHECK", CHECKLIST: "CHECK", VERIFICATION: "CHECK", VERIFICATIONS: "CHECK", VERIFY: "CHECK", QUESTION: "QUESTIONS", REMEMBERED: "REMEMBER",
      AJOUT: "ADDED", AJOUTS: "ADDED", AJOUTE: "ADDED", AJOUTEE: "ADDED", AJOUTEES: "ADDED", AJOUTES: "ADDED",
      RESULTATS: "FINDINGS", OBSERVATIONS: "FINDINGS", CONCLUSION: "IMPRESSION", OPINION: "IMPRESSION", FIN: "END" };
    const tags = ["REPORT", "QUESTIONS", "REMEMBER", "LANG", "USES", "FIT", "WHY", "TITLE", "INDICATION", "COMPARISON", "TECHNIQUE", "FINDINGS", "IMPRESSION", "ADDED", "CHECK", "END"];
    function append(list, line) {
      const value = item(line), depth = line.search(/\S/);
      if (!value) return;
      if (list.length && depth > indent && value === clean(line)) list[list.length - 1] += " " + value;
      else { list.push(value); indent = depth; }
    }
    const add = (line) => {
      if (tag === "QUESTIONS" || tag === "REMEMBER") { if (!emptyList(item(line))) append(out[tag.toLowerCase()], line); return; }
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
      else if (tag === "ADDED") {
        const value = item(line), sep = value.indexOf("|");
        if (emptyList(value)) return;
        if (sep > 0 && value.slice(sep + 1).trim()) cur.added.push({ id: value.slice(0, sep).trim().toLowerCase(), text: value.slice(sep + 1).trim() });
        else if (cur.added.length && /^\s+\S/.test(line) && sep < 0) cur.added[cur.added.length - 1].text += " " + value;
        else cur.check.push("Check the incomplete recommendation entry.");
      }
      else if (tag === "CHECK") { if (!emptyList(item(line))) append(cur.check, line); }
      else { const k = tag.toLowerCase(); if (typeof cur[k] === "string") cur[k] = (cur[k] + " " + v).trim(); }
    };
    String(text || "").split(/\r\n?|\n|[ \t]+(?=@@\p{L})/u).forEach((raw) => {
      const line = raw.replace(/\*\*|\x60/g, "").replace(/^\s*#+\s*(?=@@)/, "");
      const plain = cur && /^(FINDINGS|IMPRESSION|ADDED|CHECK)$/.test(tag) && /^\s*(IMPRESSION|CONCLUSION|OPINION|ADDED|AJOUTS?|AJOUT[ÉE]E?S?|CHECKS?|CHECKLIST|V[ÉE]RIFICATIONS?)\s*:\s*(.*)$/i.exec(line);
      const m = plain || /^\s*@@\s*([\p{L}_-]+)\s*:?\s*(.*)$/u.exec(line);
      if (!m) { if (!/^\s*@@?[A-Z]*\s*$/i.test(line)) add(line); return; }
      const name = fold(m[1]).toUpperCase();
      const next = aliases[name] || name;
      if (next === "END") { out.done = true; tag = ""; cur = null; return; }
      if ((next === "CHECK" || next === "ADDED") && !cur && out.done) cur = out.reports[out.reports.length - 1];
      if (next === "REPORT" || (!cur && tags.includes(next) && next !== "QUESTIONS" && next !== "REMEMBER")) {
        cur = emptyReport(); out.reports.push(cur); out.done = false;
      }
      if (next === "QUESTIONS") out.done = false;
      if (!tags.includes(next)) {
        // Keep unexpected sections for review, but hide unfinished streaming markers.
        if (cur && (m[2] || !tags.concat(Object.keys(aliases)).some((s) => s.startsWith(next)))) {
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
    // A declaration must never turn a verbatim dictated sentence into a Remove button.
    if (dictated) {
      const original = new Set(dictated.split(/[;\n]|(?<=[.!?])\s+/).map(sameWords));
      out.reports.forEach((r) => {
        r.added = r.added.filter((a) => {
          if (!original.has(sameWords(a.text))) return true;
          r.check.push("A sentence marked as added was dictated and has been kept: " + a.text);
          return false;
        });
      });
    }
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
  // "Dans 1 an" may be written as 12 months, so whole years in months share the key of the year.
  const numbers = (text) => quantities(pairs(text).replace(/\b(?:annually|annual|yearly|annuel\w*)\b/gi, "1 year"), true).map((q) => {
    const months = /^month:(\d+)$/.exec(q.key);
    return months && months[1] % 12 === 0 && +months[1] ? Object.assign({}, q, { key: "year:" + months[1] / 12, n: null }) : q;
  });
  const ORGANS = PAIRED.map((a) => new RegExp("\\b(?:" + a + ")\\b"));
  function sides(text) {
    // Exclude French articles, spine levels, density categories and units
    // before interpreting capital letters as shorthand for a side.
    const letters = text.replace(/\d *[LG]\b/g, "").replace(/\b[LD] *\d/g, "").replace(/\b[LD]['’\-]|\bR\/O\b/g, "")
      .replace(/\b(?:density|densité|type|category|catégorie|classe|ACR)(?: mammaire)? *:? *D\b/gi, "");
    const src = fold(pairs(letters).replace(/\bdeux côtes\b/gi, "two ribs")).replace(/\bleft in (?:place|situ)\b/g, "");
    // JavaScript treats an accent as a word boundary, so \b would read « Déchirure » as D for droite.
    const left = /\b(left|gauches?|lt|lul|lll|lsg|lig)\b/.test(src) || /(?<![\p{L}\p{N}_])[LG](?![\p{L}\p{N}_])/u.test(letters);
    const right = /\b(right|droite?s?|rt|rul|rml|rll|lsd|lid)\b/.test(src) || /(?<![\p{L}\p{N}_])[RD](?![\p{L}\p{N}_])/u.test(letters);
    const both = /\b(bilat\w*|b\/l|both sides|deux cotes)\b/.test(src) || src.split(/\bboth +/).slice(1).some((s) => PAIR.test(s));
    return { left: left || both, right: right || both };
  }

  function sidedFacts(text) {
    const facts = { left: new Set(), right: new Set() };
    text.replace(/\b(left and right|right and left|gauches? et droite?s?|droite?s? et gauches?)\b/gi, "bilateral")
      .split(/[\r\n;]+|[.,](?!\d)|\b(?:and|et)\b(?=\s+(?:(?:the )?(?:left|right)\b|[^.,;\n]*\b(?:gauches?|droite?s?)\b))/i).forEach((line) => {
      const s = sides(line);
      if (s.left === s.right) return;
      const set = s.left ? facts.left : facts.right, f = fold(line);
      const organs = ORGANS.filter((re) => re.test(f));
      if (organs.length === 1) set.add("organ:" + ORGANS.indexOf(organs[0]));
      if (/\b(?:no|aucune?|pas de|absence de|without|sans) (?:\w+ ){0,2}(?:nodules?|cysts?|kystes?|mass(?:es?)?)\b/.test(f)) return;
      if (/\bmass(?:es?)?\b/.test(f)) set.add("mass");
      if (/\b(?:nodules?|nodular|nodulaire)\b/.test(f)) set.add("nodule");
      if (/\b(?:cysts?|kystes?)\b/.test(f)) set.add("cyst");
      quantities(line, true).forEach((q) => { if (q.mm !== null) set.add(q.key); });
    });
    return facts;
  }

  /* Use the same whole sentences for checking, underlining and removal.
     Each declaration accounts for just one occurrence, even across items. */
  // Allow typographic variants, but keep decimal points, signs and comparisons.
  const sameWords = (s) => fold(s).trim().replace(/[.!?]$/, "").replace(/[‑‐–—]/g, "-").replace(/(?<=[a-z])-(?=[a-z])/g, " ").replace(/’/g, "'").replace(/\s+/g, " ");
  function impressionParts(report) {
    const pending = (report.added || []).slice();
    return report.impression.map((line) => line.split(/(?<=[.!?])\s+/).map((text) => {
      const i = pending.findIndex((a) => sameWords(a.text) === sameWords(text));
      return { text, added: i < 0 ? null : pending.splice(i, 1)[0] };
    }));
  }

  // Look for advice, not a history of follow-up or a completed procedure.
  // Compare actions across languages so a dictated CT doesn't license a new referral.
  const EXAMS = [
    /\b(?:pet|tep)(?:ct|tdm|scan)?\b/, /\b(?:mri|irm|mr|magnetic resonance|resonance magnetique)\b/,
    /\b(?:ct|tdm|scan|scanner|tomodensitometr\w*|computed tomography)\b/,
    /\b(?:us|ultrasound|echo(?:graph\w*)?|sonogra\w*)\b/, /\b(?:radiogra\w*|x ?rays?|rx|cxr|xr)\b/,
    /\b(?:mammogra\w*|mammo)\b/, /\b(?:mrcp|cprm|cholangio\w*)\b/,
    /\b(?:cta|angioscan\w*|angiotdm|ct angiogra\w*)\b/, /\b(?:mra|angioirm|mr angiogra\w*)\b/
  ];
  const ACTIONS = EXAMS.concat([
    /\b(?:biops\w*|sampling|prelevement|fna|fine needle aspiration|cytoponction)\b/,
    /\b(?:refer|referral|consult\w*|avis|orienter|adresser|chirurg\w*|surg\w*)\b/,
    /\b(?:colonoscopy|coloscopie)\b/
  ]);
  const plainWords = (s) => fold(s).replace(/[-‑‐–—/]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\becho ?guid\w*/g, "ultrasound guided").replace(/\b(?:scano?|tdm) ?guid\w*/g, "ct guided")
    .replace(/\b(pet|tep|mri|mr|irm|ultrasound|bone) scan\b/g, "$1")
    .replace(/\b(?:pet|tep) (?:ct|tdm)\b/g, "pet").replace(/\b(angio|cholangio) (irm|tdm)\b/g, "$1$2")
    .replace(/\b(ct|mr) angiogra\w*/g, "$1a");
  const actionsOf = (s, list) => list.map((re, i) => re.test(s) ? i : -1).filter((i) => i >= 0);
  const CARE = /\b(?:follow ?up|imaging|imagerie|suivi|controle|surveillance|work ?up|bilan|assessment|evaluation|investigations?|examen complementaire|suite a donner)\b/;
  // Match the negation against the same exam and procedure vocabulary used
  // for positive advice. "No CT evidence" and "no prior CT" describe findings.
  function negative(s) {
    if (/\b(?:not|non|pas) (?:\w+ )?(?:recomm[ae]nd\w*|required|needed|necessary|requise?s?|indicated|indique\w*|necessaire|warranted|conseille\w*)\b|\bshould not be performed\b/.test(s)) return true;
    const words = ACTIONS.reduce((line, action) => line.replace(action, "action"), s);
    return /\b(?:(?:no|without) (?:need for )?|aucune? (?:besoin de |necessite de )?|sans (?:(?:besoin |necessite |indication )d(?:e |['’]))?|pas (?:besoin |d['’]indication )?d(?:e |['’]))(?:(?:further|additional|routine|dedicated|specific|autre|nouveau|nouvelle) ){0,2}(?:action|follow ?up|imaging|imagerie|suivi|controle|surveillance|work ?up|bilan|investigations?|examen|suite a donner)\b(?! (?:evidence|correlate|abnormality|finding|sign|for comparison|clip|hardware|changes))/.test(words);
  }
  const CUE = /\b(?:recomm[ae]nd\w*|correler|advis[ed]\w*|conseill\w*|preconis\w*|obtain|refer|referral|consult|consultation|avis \w+|adresser|surgical (?:assessment|evaluation|review)|a prevoir|a completer|a controler|a realiser|a revoir|a discuter|complement par|further characteri[sz]ation with|reassess with|to be arranged|prise en charge urgente)\b|^(?:clinical )?correlation\b/;
  const NEEDED = /\b(?:consider(?:er|ed)?|envisager|warrant\w*|indique\w*|indicated|required|requise?s?|needed|necessary|necessaire|repeat|repeter|a faire|suggest(?:ed)?|suggeree?s?|proposee?s?|would be useful|souhaitable|desirable|utile|should|urgent\w*|urgence|emergency)\b/;
  const HISTORY = /\b(?:prior|previous|past|ancienne?) (?:\w+ )?(?:consultation|follow ?up)\b|\b(?:on|at|since|during|over|of) (?:\w+ ){0,3}(?:follow ?up|surveillance)\b|\b(?:on|at|since|during) (?:\w+ )?repeat\b|\b(?:au|en|lors du) (?:suivi|controle)|(?:resolution|stable|inchange\w*|pas de changement) .* de controle\b|\b(?:follow ?up|repeat|suivi|controle)\b.*\b(?:shows?|demonstrates?|reveals?|montre|confirme|stable|unchanged|inchange\w*)\b|\b(?:consultation|biopsy|biopsie) (?:(?:was|has been|deja|a ete) )?(?:completed|performed|realisee?|effectuee?)\b|\bsuggested by\b/;
  const withoutAges = (s) => fold(s).replace(/\b(?:age|aged|over|under|plus de|moins de|age de) [<>≤≥]?\d+ (?:years?|ans?)\b|\b\d+[ -]years?[ -]old\b/g, "");
  const interval = (q) => /^(?:day|week|month|year|hour):/.test(q.key);
  function advice(line) {
    const s = plainWords(line);
    if (!s || /^(?:no recommendations?|aucune recommandation)[.!]?$/.test(s)) return null;
    const actions = actionsOf(s, ACTIONS), care = CARE.test(s);
    const cue = CUE.test(s), none = negative(s);
    if (HISTORY.test(s) && !/\b(?:recomm[ae]nd\w*|advised|obtain|conseill\w*)\b/.test(s)) return null;
    if (!cue && !actions.length && !care) return null;
    const annual = /\b(?:annually|annual|yearly|annuel\w*)\b/.test(s);
    // Clock positions in breast reports are sites, not deadlines.
    const times = numbers(withoutAges(line)).filter((q) => interval(q) && (!q.key.startsWith("hour:") || /\b(?:in|within|dans|sous)\b/.test(s))).map((q) => q.key).sort();
    const timed = annual || (times.length && /\b(?:in|at|dans|a|every|tous les|apres)\b/.test(s));
    const follow = /\b(?:follow ?up|suivi|controle|surveillance)\b/.test(s);
    if (!cue && !none && !follow && !timed && !NEEDED.test(s) && !/^(?:pet|tep)(?:ct|tdm|scan)?[.!]?$/.test(s)) return null;
    const urgent = /\b(?:urgent\w*|urgence|emergency|immediat\w*)\b/.test(s);
    return { actions, none, times, urgent, explicit: none || timed || urgent || /\b(?:recomm[ae]nd\w*|conseill\w*|preconis\w*|advised|obtain|refer)\b/.test(s) };
  }

  // Separate independent clauses, but keep a shared instruction ("CT and MRI recommended").
  function plans(text) {
    const result = [];
    const exams = actionsOf(plainWords(text), EXAMS);
    text.split(/[;\n]|(?<=[.!?])\s+|,\s+(?!\d)|\b(?:but|mais)\b|\s+(?=(?:recommend|recommander|obtain|consider|envisager)\s)/i).forEach((line) => {
      const clauses = line.split(/\s+(?:and|et)\s+/i);
      const separate = clauses.map(advice);
      const entries = separate.every(Boolean) ? separate : [advice(line)];
      entries.forEach((p) => {
        if (!p) return;
        if (!p.actions.length && exams.length === 1 && /\b(?:repeat|repeter)\b/.test(plainWords(line))) p.actions = exams;
        for (const action of p.actions.length ? p.actions : [null]) result.push({ ...p, action, line: line.trim() });
      });
    });
    return result;
  }

  function checkAdvice(report, parts, dictated, body, rules, flags, remaining) {
    const added = report.added || [], sentences = parts.flat();
    if (added.length > 2) flags.push("More than 2 recommendations were added to this report. Remove the extra advice or rewrite before copying.");
    added.forEach((a) => {
      const rule = rules.find((g) => g.k === a.id);
      if (!rule && a.id !== "practice") flags.push("Unknown recommendation rule: " + a.id + ".");
      if (!sentences.some((s) => s.added === a)) flags.push("Added recommendation not found in the impression: " + a.text);
      // A rule's age limits are not proposed intervals.
      const guidance = rule ? rule.r : "";
      const source = dictated + "\n" + guidance;
      const allowed = new Set(numbers(source).map((q) => q.key));
      const periods = new Set(numbers(withoutAges(source)).map((q) => q.key));
      const odd = numbers(a.text).filter((q) => !allowed.has(q.key));
      numbers(withoutAges(a.text)).forEach((q) => { if (interval(q) && allowed.has(q.key) && !periods.has(q.key)) odd.push(q); });
      if (odd.length) flags.push("Check the added recommendation. " + odd.map((q) => q.as).join(", ") + " not found in the dictation or cited rule.");
      const exams = actionsOf(plainWords(guidance), EXAMS);
      if (rule && (exams.length || rule.b === "P") && actionsOf(plainWords(a.text), EXAMS).some((i) => !exams.includes(i))) {
        flags.push("Check the exam in the added recommendation against its rule: " + a.text);
      }
    });
    // A dictated density or fetal size is not a licence to cite the same initials elsewhere.
    const density = /\b(?:acr|density|densite(?: mammaire)?)\s*:?\s+([a-d])\b/;
    const before = density.exec(fold(dictated)), after = density.exec(fold(body));
    if (before && after && before[1] !== after[1]) flags.push("Check the breast density against your dictation.");
    const names = before ? body.replace(/\bACR [A-D]\b/g, "") : body;
    const named = /\b(?:CAR|RSNA)\b/.test(body) || /\b(?:aga|acr|car) (?:suggests?|recomm[ae]nd\w*|criteria|criteres)\b/.test(fold(body)) ||
      /\b(?:per|according to|selon|d['’]apres|suivant|from) (?:the |la |l['’])?(?:acr|aga|car|rsna)\b/.test(fold(body)) ||
      (names.match(/\b(?:ACR(?! (?:TI[- ]?RADS|[1-6]))|AGA)\b/g) || []).some((s) => !new RegExp("\\b" + s + "\\b", "i").test(dictated));
    if (named || /https?:\/\/|\b(?:literature|litterature|guidelines?|lignes directrices|fleischner|bone[- ]?rads|sru|sogc|esur|svs|acc\/aha|american college of radiology|canadian association of radiologists|society of radiologists|selon (?:les )?recommandations|published recommendations)\b/.test(fold(body))) flags.push("Remove the guideline or literature reference from the report.");

    // Use each dictated action once, across all the reports for this dictation.
    const check = (text, finding) => {
      for (const wrote of plans(text)) {
        if (finding && !wrote.explicit) continue;
        const i = remaining.findIndex((p) => p.none === wrote.none && p.action === wrote.action &&
          p.urgent === wrote.urgent && p.times.join() === wrote.times.join());
        if (i < 0) flags.push("Check this recommendation. It appears neither dictated nor declared as added: " + wrote.line);
        else remaining.splice(i, 1);
      }
    };
    report.findings.forEach((f) => check(f.text, true));
    sentences.forEach(({ text, added }) => { if (!added) check(text, false); });
  }

  // "Remove the MRI" or « enlève la recommandation » in a reply.
  const REMOVE = /\b(?:remove|delete|drop|take (?:out|off)|leave out|do not recommend|don['’]t recommend|enleve\w*|retire[rsz]?|supprime\w*|efface\w*|ote[rsz]?)\b/;
  function audit(reports, dictated, rules = [], replies = "") {
    const flags = [], remaining = plans(dictated), all = dictated + "\n" + replies;
    const removed = replies.split(/[;\n]|(?<=[.!?])\s+/).map(plainWords).filter((s) => REMOVE.test(s));
    // A reply can also bring new advice. It is allowed in the report, but an instruction is not advice to keep.
    const asked = plans(replies).map((p) => ({ ...p, explicit: false }));
    const known = remaining.concat(asked);
    for (const report of [].concat(reports)) {
      auditReport(report, all, rules, flags, known);
      if (longImpression(report)) flags.push("The conclusion is long. Say “shorter conclusion” in the box to condense it.");
    }
    const dropped = (p) => removed.some((s) => actionsOf(s, ACTIONS).includes(p.action) || (!actionsOf(s, ACTIONS).length && (/\brecomm[ae]nd/.test(s) || CARE.test(s)))) ||
      // New advice in a reply replaces the dictated advice for the same exam.
      asked.some((a) => a.action === p.action);
    known.filter((p) => p.explicit && !dropped(p)).forEach((p) => flags.push("Check that this dictated recommendation was kept: " + p.line));
    return [...new Set(flags)];
  }

  const count = (list) => list.join(" ").split(/\s+/).filter(Boolean).length;
  function longImpression(report) {
    const lines = impressionParts(report).map((line) => line.filter((s) => !s.added).map((s) => s.text).join(" ")).filter(Boolean);
    const words = count(lines);
    return lines.length > 5 || (words > 45 && words > 0.6 * count(report.findings.map((f) => f.text)));
  }

  function auditReport(report, dictated, rules, flags, remaining) {
    const said = numbers(dictated);
    const parts = impressionParts(report);
    const fields = [report.title, report.indication, report.comparison, report.technique].concat(report.findings.map((f) => f.heading + " " + f.text));
    const full = fields.concat(report.impression).join(" \n ");
    const body = fields.concat(parts.flat().filter((s) => !s.added).map((s) => s.text)).join(" \n ");
    // A size has to match as a size: 18 mm may be written 1.8 cm, but not 1.8 mm or 18 cm.
    const known = new Set(said.map((q) => q.key));
    // A usual unit may be added to a number dictated without one (PSA 6.2 ng/mL), but never mm or cm: that would invent a size.
    const ok = (q) => known.has(q.key) || (q.mm === null && /^(?:ng\/ml|mmhg|hu|bpm|°|year|%):/.test(q.key) && known.has(":" + q.n));
    const odd = [...new Set(numbers(body).filter((q) => !ok(q)).map((q) => q.as))];
    if (odd.length) flags.push((odd.length > 1 ? "Numbers " : "Number ") + odd.join(", ") + (odd.length > 1 ? " are" : " is") + " not in your dictation as written.");

    // Guidance never names a side, so an added sentence has to agree with the dictation too.
    const src = sides(dictated), written = sides(full);
    if (written.left && !src.left) flags.push("The report says left, but your dictation doesn't.");
    if (written.right && !src.right) flags.push("The report says right, but your dictation doesn't.");
    if (src.left && src.right) {
      const source = sidedFacts(dictated), result = sidedFacts(full);
      ["left", "right"].forEach((side) => {
        const other = side === "left" ? "right" : "left";
        if ([...result[side]].some((fact) => source[other].has(fact) && !source[side].has(fact))) {
          flags.push("Check the " + side + " side. A structure or measurement was dictated on the " + other + ".");
        }
      });
    }
    if (/\[[^\]]*\]|_{3,}/.test(full)) flags.push("The report still has a blank or bracket to fill in.");
    checkAdvice(report, parts, dictated, full, rules, flags, remaining);
  }

  /* True for a wording preference, false when it carries a measurement or a side. */
  function isGeneral(text) {
    const s = sides(text);
    return !s.left && !s.right && !quantities(text, true).some((q) => q.mm !== null);
  }

  const LABELS = {
    en: { indication: "INDICATION", comparison: "COMPARISON", technique: "TECHNIQUE", findings: "FINDINGS", impression: "IMPRESSION" },
    fr: { indication: "INDICATION", comparison: "COMPARAISON", technique: "TECHNIQUE", findings: "RÉSULTATS", impression: "CONCLUSION" }
  };
  /* In French, breast reports end with OPINION instead of CONCLUSION. */
  function labels(language, report) {
    const L = LABELS[language === "fr" ? "fr" : "en"];
    const breast = language === "fr" && report && (report.uses || []).some((id) => /^mg-|-breast|^us-gynecomastia$/.test(id));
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
      if (r.impression.length) { out.push(L.impression + c); r.impression.forEach((i) => out.push((r.impression.length > 1 ? "- " : "") + i)); }
      return out.join("\n\n");
    }).join("\n\n\n");
  }

  root.RRWReport = { guidance, buildPrompt, buildPickPrompt, parse, impressionParts, audit, labels, languageOf, toPlain, toTagged, isGeneral, emptyReport };
})(typeof window !== "undefined" ? window : globalThis);
