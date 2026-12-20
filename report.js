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

  /* Longer, more specific matches come first. A rule with several matching
     alternatives still takes just one place in the prompt. */
  function guidance(text, rules) {
    // Include joined scale names so "of" and "BI-RADS" cannot suggest O-RADS.
    const words = " " + fold(text).replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(bi|ti|pi|li|o|lung|cad) rads/g, "$& $1rads").replace(/\btr ([1-5])\b/g, "$& tr$1");
    const hits = [];
    rules.forEach((rule) => {
      let score = 0;
      fold(rule.w).split(";").forEach((group) => {
        const terms = group.split("+");
        if (terms.every((w) => words.includes(" " + w))) score = Math.max(score, terms.length * 100 + group.length);
      });
      if (score) hits.push({ rule, score });
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, 12).map((h) => h.rule);
  }

  /* notes: the form; candidates: templates, best first; extra: {locked, qa:[{q,a}], rules} */
  function buildPrompt(notes, candidates, extra) {
    const x = extra || {}, fr = notes.language === "fr", qa = x.qa || [];
    const advise = notes.recommendations !== false;
    const p = [];
    p.push(
      "You turn a radiologist's dictation into a finished, formally worded radiology report. " + (advise
        ? "The radiologist makes the findings and diagnoses. Check recommendations as described below."
        : "The radiologist has already made every finding and decision. Your job is structure, wording and layout."),
      "The dictation often comes from speech recognition, in French, English or a mix.",
      "",
      "FACTS",
      advise
        ? "1. Use only facts from the dictation and answers. Never invent measurements, sides, levels, severity, comparisons, diagnoses or categories. The only additions allowed are " + (notes.normals ? "normal statements under rule 10 and " : "") + "recommendations under rule 12."
        : notes.normals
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
      advise ? [
        "12. Preserve the meaning of a dictated conclusion or write one from the findings without new interpretation. Keep every dictated recommendation with its meaning. Compare it with the applicable guidance. If the interval, exam or urgency clearly differs, keep it as dictated and add one @@CHECK line explaining the difference.",
        "Only for a finding without a recommendation, add one short separate sentence to that finding's impression item if it changes what the referring doctor does: urgent action, a necessary test or follow-up, or avoiding needless follow-up of a benign finding often followed for nothing. For the last case use wording like “No further imaging follow-up is required.”",
        "At most 2 added recommendations per report, one sentence each, most important first. None for normal exams, plain degenerative changes, known or already treated disease, stable or negated findings. Never add “clinical correlation recommended”.",
        "Use only applicable guidance. Beyond the list you may suggest another exam when it clearly answers the question raised by the findings, for example thin-section temporal bone CT for a tegmen tympani defect with pneumocephalus and otomastoiditis.",
        "If risk, age, menopausal status, cancer history or another needed fact is missing, use short conditional wording or omit the recommendation and add a @@CHECK line. Never invent the fact or ask a question just for this.",
        "Keep recommendations in the report's language. Never cite references or name a guideline, society, paper or the literature in the report. Put rule ids only under @@ADDED."
      ].join("\n") : "12. If the radiologist dictated a conclusion, keep its meaning and every recommendation in it. If not, write one from the dictated findings without new interpretation or advice.",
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
      ...(advise ? ["@@ADDED", "- rule-id or practice | the exact sentence as written in the impression (one line per added recommendation, never dictated advice, use practice only if no rule applies, leave empty if none)"] : []),
      "@@CHECK",
      "- one short line, in English, for each word you corrected by guessing, each added normal statement and anything the radiologist should confirm; leave empty if nothing",
      "@@END",
      ""
    );
    if (candidates.length) p.push("CANDIDATE TEMPLATES", candidates.map(describe).join("\n\n"), "");
    if (advise) {
      const text = [notes.exam, notes.indication, notes.comparison, notes.technique, notes.findings, notes.impression].concat(qa.map((q) => q.a)).join("\n");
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
  // What the model writes when a list is empty.
  const EMPTY = /^[(\s]*(?:[-–—.]*|(?:none|aucune?|nothing|rien|empty)(?: added| to check| à vérifier| ajoutée?)?|n\/a)[|.)\s]*$/i;
  const emptyReport = () => ({ lang: "", title: "", indication: "", comparison: "", technique: "", findings: [], impression: [], added: [], check: [], uses: [], fit: "", why: "" });

  /* Safe to call on a partial answer. */
  function parse(text) {
    const out = { questions: [], reports: [], done: false };
    let cur = null, tag = "", indent = 0;
    const aliases = { RAPPORT: "REPORT", LANGUE: "LANG", TITRE: "TITLE", COMPARAISON: "COMPARISON",
      CHECKS: "CHECK", CHECKLIST: "CHECK", VERIFICATIONS: "CHECK", VERIFY: "CHECK", QUESTION: "QUESTIONS",
      AJOUT: "ADDED", AJOUTS: "ADDED", AJOUTE: "ADDED", AJOUTEE: "ADDED", AJOUTEES: "ADDED", AJOUTES: "ADDED",
      RESULTATS: "FINDINGS", OBSERVATIONS: "FINDINGS", CONCLUSION: "IMPRESSION", OPINION: "IMPRESSION", FIN: "END" };
    const tags = ["REPORT", "QUESTIONS", "LANG", "USES", "FIT", "WHY", "TITLE", "INDICATION", "COMPARISON", "TECHNIQUE", "FINDINGS", "IMPRESSION", "ADDED", "CHECK", "END"];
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
      else if (tag === "ADDED") {
        const value = item(line), sep = value.indexOf("|");
        if (sep > 0 && value.slice(sep + 1).trim()) cur.added.push({ id: value.slice(0, sep).trim().toLowerCase(), text: value.slice(sep + 1).trim() });
        else if (cur.added.length && /^\s+\S/.test(line) && sep < 0) cur.added[cur.added.length - 1].text += " " + value;
        else if (!EMPTY.test(value)) cur.check.push("Check the incomplete recommendation entry.");
      }
      else if (tag === "CHECK") { const c = item(line); if (!EMPTY.test(c)) append(cur.check, line); }
      else { const k = tag.toLowerCase(); if (typeof cur[k] === "string") cur[k] = (cur[k] + " " + v).trim(); }
    };
    String(text || "").split(/\r\n?|\n|[ \t]+(?=@@\p{L})/u).forEach((raw) => {
      const line = raw.replace(/\*\*|\x60/g, "").replace(/^\s*#+\s*(?=@@)/, "");
      const plain = cur && /^(FINDINGS|IMPRESSION)$/.test(tag) && /^\s*(IMPRESSION|CONCLUSION|OPINION|ADDED|CHECKS?|CHECKLIST)\s*:\s*(.*)$/i.exec(line);
      const m = plain || /^\s*@@\s*([\p{L}_-]+)\s*:?\s*(.*)$/u.exec(line);
      if (!m) { if (!/^\s*@@?[A-Z]*\s*$/i.test(line)) add(line); return; }
      const name = fold(m[1]).toUpperCase();
      const next = aliases[name] || name;
      if (next === "END") { out.done = true; tag = ""; cur = null; return; }
      if ((next === "CHECK" || next === "ADDED") && !cur && out.done) cur = out.reports[out.reports.length - 1];
      if (next === "REPORT" || (!cur && tags.includes(next) && next !== "QUESTIONS")) {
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

  /* Use the same whole sentences for checking, underlining and removal.
     Each declaration accounts for just one occurrence, even across items. */
  const sameWords = (s) => fold(s).replace(/[^a-z0-9]+/g, " ").trim(); // a missing full stop or another dash is still the same sentence
  function impressionParts(report) {
    const pending = (report.added || []).slice();
    return report.impression.map((line) => line.split(/(?<=[.!?])\s+/).map((text) => {
      const i = pending.findIndex((a) => sameWords(a.text) === sameWords(text));
      return { text, added: i < 0 ? null : pending.splice(i, 1)[0] };
    }));
  }

  // Look for advice, not a history of follow-up or a completed procedure.
  // Compare actions across languages so a dictated CT doesn't license a new referral.
  const ACTIONS = [
    /\b(?:pet|tep)\b/, /\b(?:mri|irm|mr)\b/, /\b(?:ct|tdm|scan|scanner)\b/,
    /\b(?:us|ultrasound|echo\w*|sonograph\w*)\b/, /\b(?:radiogra\w*|x ray|rx)\b/,
    /\b(?:biops\w*|sampling|prelevement|fna|cytoponction)\b/,
    /\b(?:refer\w*|consult\w*|avis|orienter|adresser|chirurg\w*|surg\w*)\b/,
    /\b(?:colonoscopy|coloscopie)\b/, /\b(?:mrcp|cholangio\w*)\b/
  ];
  const CARE = "(?:follow ?up|imaging|imagerie|suivi|controle|surveillance|work ?up|bilan|evaluation|investigations?)";
  const NOTHING_NEEDED = new RegExp("\\b(?:no|aucune?|sans|without|pas (?:de |d.)?)\\s*(?:\\w+ ){0,2}?" + CARE + "\\b|\\b" + CARE + "(?: [\\w'’]+){0,3}? (?:not|non|pas)\\b", "g");
  const plainWords = (s) => fold(s).replace(/[-‑–/]/g, " ").replace(/\b(?:pet|tep) (?:ct|tdm|scan)\b/g, "pet").trim();
  /* Null when the line gives no advice. Otherwise the exams and referrals it names, and whether it only says that nothing is needed. */
  function advice(line) {
    const s = plainWords(line), actions = plan(s);
    return actions && { actions, none: s.search(NOTHING_NEEDED) >= 0 && (!actions.length || !/[,;]|\b(?:but|mais)\b/.test(s)) };
  }
  function plan(s) {
    const follow = /\b(?:follow ?up|suivi|controle|surveillance)\b/.test(s);
    const cue = /\b(?:recomm[ae]nd\w*|correlation|correler|advis[ed]\w*|conseill\w*|preconis\w*|obtain|refer|referral|consultation|avis (?:chirurgical|specialise|urgent|orthopedique)|a prevoir|a completer|a controler|urgent (?:assessment|evaluation)|prise en charge urgente)\b/.test(s);
    const timed = /\b(?:in|at|dans|a) (?:\d+|six|twelve|douze|three|trois|one|un) (?:months?|mois|weeks?|semaines?|years?|ans?)\b/.test(s);
    const actions = ACTIONS.map((re, i) => re.test(s) ? i : -1).filter((i) => i >= 0);
    if (cue) return actions;
    if (/\b(?:stable|stability|unchanged|inchange\w*|resol\w*|improv\w*)\b[^,;]* (?:on|at|since|during|over) (?:\w+ ){0,3}follow ?up\b|\b(?:on|at|since|during) (?:\w+ )?(?:follow ?up|repeat)\b|\b(?:au|en|lors du) (?:suivi|controle)\b|\b(?:follow ?up|repeat|suivi|controle).*(?:shows?|demonstrates?|reveals?|montre|stable|unchanged)\b/.test(s)) return null;
    const test = actions.length || /\b(?:imaging|imagerie|assessment|evaluation|bilan|investigations?)\b/.test(s);
    const needed = /\b(?:consider(?:er)?|envisager|warrant\w*|indique\w*|indicated|required|needed|necessary|necessaire|repeat|repeter|a faire|suggested|suggeree?|urgent\w*)\b/.test(s);
    return follow || (test && (timed || needed)) ? actions : null;
  }

  function checkAdvice(report, parts, dictated, body, rules, flags) {
    const added = report.added || [], sentences = parts.flat();
    if (added.length > 2) flags.push("More than 2 recommendations were added to this report.");
    added.forEach((a) => {
      const rule = rules.find((g) => g.k === a.id);
      if (!rule && a.id !== "practice") flags.push("Unknown recommendation rule: " + a.id + ".");
      if (!sentences.some((s) => s.added === a)) flags.push("Added recommendation not found in the impression: " + a.text);
      const allowed = new Set(numbers(dictated + "\n" + (rule ? rule.r : "")).map((q) => q.key));
      const odd = numbers(a.text).filter((q) => !allowed.has(q.key));
      if (odd.length) flags.push("Check the added recommendation. " + odd.map((q) => q.as).join(", ") + " not found in the dictation or cited rule.");
    });
    // ACR is also a breast density scale and AGA a normal fetal size, so those two may stay when dictated.
    const named = (body.match(/\b(?:ACR(?! (?:TI[- ]?RADS|[1-6]))|CAR|AGA|RSNA)\b/g) || []).some((s) => !/^(?:ACR|AGA)$/.test(s) || !new RegExp("\\b" + s + "\\b", "i").test(dictated));
    if (named || /\b(?:literature|litterature|guidelines?|lignes directrices|fleischner|bone[- ]?rads|sru|sogc|esur|svs|acc\/aha|american college of radiology|canadian association of radiologists|society of radiologists|selon (?:les )?recommandations)\b/.test(fold(body))) flags.push("Remove the guideline or literature reference from the report.");
    // Each dictated action allows one in the report, even when several were dictated in one sentence.
    const plans = dictated.split(/[;\n]|(?<=[.!?])\s+/).map(advice).filter((p) => p && !p.none);
    let nothing = (plainWords(dictated).match(NOTHING_NEEDED) || []).length;
    sentences.forEach(({ text, added }) => {
      if (added) return;
      const wrote = advice(text);
      if (!wrote || (wrote.none && nothing-- > 0)) return;
      const { actions, none } = wrote;
      const i = none ? -1 : plans.findIndex((p) => !actions.length || !p.actions.length || actions.some((a) => p.actions.includes(a)));
      if (i < 0) { flags.push("Check this recommendation. It appears neither dictated nor declared as added: " + text); return; }
      const left = plans[i].actions.filter((a) => !actions.includes(a));
      if (!actions.length || !left.length) plans.splice(i, 1); else plans[i].actions = left;
    });
  }

  /* ---------- safety check: numbers and sides that were never dictated ---------- */
  function audit(report, dictated, rules = []) {
    const flags = [], said = numbers(dictated);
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
    checkAdvice(report, parts, dictated, full, rules, flags);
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

  root.RRWReport = { guidance, buildPrompt, buildPickPrompt, parse, impressionParts, audit, labels, languageOf, toPlain, emptyReport };
})(typeof window !== "undefined" ? window : globalThis);
