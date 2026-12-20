/* Runs in a browser (test/index.html) and in Node (node test/run.js). All dictations are invented. */
(function (root) {
  "use strict";
  function runTests({ templates, concepts, sources, cases, M, R, T }) {
    const fails = []; let total = 0;
    const check = (name, ok, detail) => { total++; if (!ok) fails.push(name + (detail ? ": " + detail : "")); };
    const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), "got " + JSON.stringify(got) + ", wanted " + JSON.stringify(want));

    /* data */
    const ids = new Set(templates.map((t) => t.id)), keys = new Set(sources.map((s) => s.k));
    check("template ids are unique", ids.size === templates.length);
    check("every source a template names exists", templates.every((t) => t.ref.every((r) => keys.has(r))));
    check("every template has sections", templates.every((t) => t.s.length >= 2 && t.s.every((x) => x[0] && x[1])));
    check("source links are https", sources.every((s) => /^https:\/\//.test(s.url)));
    check("every modality is covered", ["XR", "CT", "MR", "US", "MG", "FL", "NM", "IR", "DX", "OT"].every((m) => templates.some((t) => t.m === m)));

    /* matching */
    const matcher = M.createMatcher(templates, concepts);
    same("every concept is defined", matcher.missing, []);
    cases.forEach((c) => {
      const got = matcher.match(c.t, { exam: c.exam }).hits.map((h) => h.template.id);
      const want = [].concat(c.want), first = got.slice(0, want.length + (want.length > 1 ? 2 : 0));
      check("match " + c.t.slice(0, 60), want.every((w) => first.includes(w)), "wanted " + want + ", got " + got.slice(0, 4));
    });
    /* Every template has to be found by its own English and French name. The general one is a last resort, chosen by hand. */
    const lost = [];
    templates.filter((t) => t.id !== "ot-generic").forEach((t) => [t.en, t.fr].forEach((name) => { const first = matcher.match(name + ".").hits[0]; if (!first || first.template.id !== t.id) lost.push(name + " (got " + (first ? first.template.id : "nothing") + ")"); }));
    same("every template is found by its own name", lost, []);
    /* Every dictionary entry has to survive the cleaning that a dictation goes through. */
    const key = (a) => " " + T.fold(a.replace(/!$/, "")).replace(/[^a-z0-9]+/g, " ").trim() + (a.endsWith("!") ? " " : "");
    const dead = concepts.flatMap((c) => c.a.filter((a) => { const t = M.normalize(a.replace(/!$/, "")); return !c.a.some((b) => t.includes(key(b))); }).map((a) => c.n + ": " + a));
    same("every dictionary entry can match", dead, []);
    const hits = (text) => matcher.match(text).hits.map((h) => h.template.id);
    same("a full match leaves out half matches", hits("IRM du genou droit. Contrôle recommandé."), ["mr-knee"]);
    same("the exam is found after a comparison", matcher.match("Comparaison : aucune. IRM du genou droit.").modalities, ["MR"]);
    same("us is a word, US is an exam", [matcher.match("CT head. Please call us back.").modalities, matcher.match("US abdomen.").modalities, matcher.match("us abdomen.").modalities], [["CT"], ["US"], ["US"]]);
    check("nothing to match gives no templates", matcher.match("bonjour merci").hits.length === 0);
    check("a rib is not a side", M.normalize("côte").includes(" ribword ") && M.normalize("côté").includes(" side "));

    /* prompt */
    const notes = { exam: "", indication: "", comparison: "", technique: "", findings: "L4-L5 protrusion", impression: "", language: "en", style: "standard", normals: false };
    const p = R.buildPrompt(notes, [templates[0]], {});
    check("prompt carries the dictation and template", p.includes("L4-L5 protrusion") && p.includes("TEMPLATE " + templates[0].id));
    check("prompt allows questions the first time", p.includes("Ask up to 3 short questions"));
    const p2 = R.buildPrompt(notes, [], { qa: [{ q: "Side?", a: "" }] });
    check("prompt does not ask twice", !p2.includes("Ask up to 3 short questions") && p2.includes("A: (blank)"));

    /* reading the answer */
    const answer = "@@REPORT\n@@USES mr-lspine, mr-spine-postop\n@@FIT blend\n@@WHY Postoperative spine.\n@@TITLE MRI of the lumbar spine\n@@FINDINGS\nL4-L5: Broad-based protrusion: 4 mm.\nL5-S1: Normal.\n@@IMPRESSION\n- L4-L5 protrusion.\n@@CHECK\n- none\n@@END";
    const r = R.parse(answer);
    same("reads uses", r.reports[0].uses, ["mr-lspine", "mr-spine-postop"]);
    same("reads fit", r.reports[0].fit, "blend");
    same("reads findings", r.reports[0].findings, [{ heading: "L4-L5", text: "Broad-based protrusion: 4 mm." }, { heading: "L5-S1", text: "Normal." }]);
    same("ignores an empty check list", r.reports[0].check, []);
    check("knows when it is finished", r.done && !R.parse(answer.slice(0, 120)).done);
    for (let i = 0; i <= answer.length; i += 7) R.parse(answer.slice(0, i));
    same("reads questions", R.parse("@@QUESTIONS\n- Left or right?\n2. Size?\n@@END").questions, ["Left or right?", "Size?"]);
    same("reads two reports", R.parse(answer + "\n" + answer.replace("lumbar", "cervical")).reports.length, 2);
    check("hides a half-arrived tag", !JSON.stringify(R.parse(answer.slice(0, answer.indexOf("@@IMPRESSION") + 5)).reports).includes("@@"));
    same("plain text, English", R.toPlain(r.reports, "en"), "MRI OF THE LUMBAR SPINE\n\nFINDINGS:\n\nL4-L5: Broad-based protrusion: 4 mm.\n\nL5-S1: Normal.\n\nIMPRESSION:\n\nL4-L5 protrusion.");
    const fr = R.parse("@@REPORT\n@@TITLE IRM du genou\n@@FINDINGS\nMénisque interne: Déchirure de la corne postérieure avec extrusion.\n@@IMPRESSION\n- Déchirure.\n@@END").reports;
    check("plain text, French labels", R.toPlain(fr, "en").includes("RÉSULTATS :\n\nMénisque interne : Déchirure"));

    /* safety check */
    const rep = (text) => Object.assign(R.emptyReport(), { findings: [{ heading: "", text }] });
    same("numbers dictated are fine", R.audit(rep("A 1.8 cm nodule, 18 mm."), "nodule 18 mm"), []);
    same("number words are fine", R.audit(rep("A 6 mm tear."), "déchirure de six millimètres"), []);
    check("a new number is flagged", R.audit(rep("A 9 mm tear."), "déchirure de 6 mm").some((f) => f.includes("9")));
    check("a wrong side is flagged", R.audit(rep("Tear of the left meniscus."), "genou droit, déchirure").some((f) => f.includes("left")));
    same("a French side is understood", R.audit(rep("Right knee."), "genou droit"), []);
    check("a French article is not a side", R.audit(rep("Left shoulder."), "IRM de l'épaule droite").some((f) => f.includes("left")));
    same("a lone capital L is a side", R.audit(rep("Left shoulder."), "L shoulder"), []);
    check("a tenfold error is flagged", R.audit(rep("Nodule of 1.8 mm."), "nodule de 18 mm").length === 1 && R.audit(rep("Nodule of 180 mm."), "nodule de 18 mm").length === 1);
    same("cm and mm are both understood", R.audit(rep("Mass of 2.1 x 3 cm."), "masse de 21 x 30 mm"), []);
    same("reads a tag with a colon", R.parse("@@REPORT:\n@@TITLE: CT\n@@FINDINGS:\nLiver: Normal.\n@@END").reports[0].findings, [{ heading: "Liver", text: "Normal." }]);
    same("reads tags in bold", R.parse("**@@REPORT**\n**@@USES** `mr-knee`\n@@TITLE x").reports[0].uses, ["mr-knee"]);
    check("a wrong unit is flagged", R.audit(rep("Nodule of 18 cm."), "nodule de 18 mm").length === 1);
    check("a level is not a size", R.audit(rep("4 mm nodule."), "nodule du segment 4, 18 mm").length === 1);
    same("both sides of a pair are fine", R.audit(rep("Right and left knees."), "IRM des deux genoux"), []);
    check("\"both\" does not hide a wrong side", R.audit(rep("Left knee. Both menisci are intact."), "MRI right knee. Both menisci are intact.").some((f) => f.includes("left")));
    [["vingt-cinq millimètres", "25 mm"], ["quatre-vingt-dix-huit millimètres", "98 mm"], ["soixante et onze mm", "71 mm"], ["un virgule huit centimètre", "1.8 cm"], ["un centimètre et demi", "15 mm"], ["twenty-five millimeters", "2.5 cm"], ["2-3 mm", "0.2-0.3 cm"], ["de 2 à 3 mm", "2 to 3 mm"], ["18 par 20 mm", "1.8 x 2 cm"], ["2x3 cm", "20 x 30 mm"], ["1200 mL", "1,200 mL"], ["12 cm3", "12 cm³"], ["déchirure de grade III", "Grade 3 tear"], ["grade II-III", "grade 2 to 3"], ["deux cent dix mL", "210 mL"], ["le premier rayon", "ray 1"], ["12/03/2024", "March 12, 2024"]]
      .forEach(([said, written]) => same("\"" + said + "\" may be written " + written, R.audit(rep(written), said), []));
    same("a heading may start with a digit", R.parse("@@REPORT\n@@TITLE x\n@@FINDINGS\nBones: Normal.\n5th metatarsal: Fracture.\n@@END").reports[0].findings.map((f) => f.heading), ["Bones", "5th metatarsal"]);
    same("a clock position does not end a heading", R.parse("@@REPORT\n@@TITLE x\n@@FINDINGS\nLeft breast at 10:00: Mass.\n@@END").reports[0].findings, [{ heading: "Left breast at 10:00", text: "Mass." }]);
    same("tags in small letters are read", R.parse("@@report\n@@title x\n@@end").reports.length, 1);
    same("an empty check list in French is ignored", R.parse("@@REPORT\n@@TITLE x\n@@CHECK\n-\n- Rien\n@@END").reports[0].check, []);
    const spoken = (lang, text) => Object.assign(rep(text), { lang });
    same("the stated language decides the labels", [R.toPlain([spoken("fr", "Déchirure.")], "en").slice(0, 9), R.toPlain([spoken("en", "Small effusion.")], "fr").slice(0, 8)], ["RÉSULTATS", "FINDINGS"]);
    same("reads the language", R.parse("@@REPORT\n@@LANG fr\n@@TITLE x").reports[0].lang, "fr");
    same("a short French report is recognized without it", R.languageOf(rep("Déchirure méniscale interne."), "en"), "fr");
    same("joined letters are split", T.fold("Œsophage fœtal"), "oesophage foetal");
    check("a placeholder is flagged", R.audit(rep("Measures [size]."), "mesure").length === 1);
    return { total, fails };
  }
  root.runTests = runTests;
  if (typeof module !== "undefined") module.exports = runTests;
})(typeof window !== "undefined" ? window : globalThis);
