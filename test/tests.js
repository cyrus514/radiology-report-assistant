/* Runs in a browser (test/index.html) and in Node (node test/run.js). All dictations are invented. */
(function (root) {
  "use strict";
  function runTests({ templates, concepts, sources, recommendations, cases, M, R, T }) {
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
    check("the report never waits for a question", p.includes("Always write the report") && p.includes("At most 2 short questions") && !/do not write a report/i.test(p));
    const p2 = R.buildPrompt(notes, [], { talk: [{ asked: ["Side?"], reply: "" }] });
    check("prompt does not ask twice", !p2.includes("@@QUESTIONS") && p2.includes("You asked: Side?\nReply: (blank"));
    check("the prompt asks for a synthesized conclusion", p.includes("never restate the findings") && p.includes("at most 5"));
    check("the prompt settles tendons by elimination", p.includes("elimination") && p.includes("physically impossible measurement"));
    const drafted = Object.assign(R.emptyReport(), { title: "MRI knee", lang: "en", uses: ["mr-knee"], fit: "match", why: "Knee.", findings: [{ heading: "Menisci", text: "Tear." }, { heading: "", text: "Effusion." }],
      impression: ["Tear. MRI recommended.", "Effusion."], added: [{ id: "practice", text: "MRI recommended." }], check: ["Side."] });
    same("a report survives being sent back for an update", R.parse(R.toTagged(drafted)).reports[0], Object.assign({}, drafted, { findings: [{ heading: "Menisci", text: "Tear. Effusion." }] }));
    const p3 = R.buildPrompt(notes, [], { talk: [{ asked: [], reply: "Shorter conclusion." }], current: [drafted], learned: ["Keep the conclusion to 2 bullets."] });
    check("feedback goes with the current report and learned preferences", p3.includes("CURRENT REPORT\n@@REPORT") && p3.includes("Reply: Shorter conclusion.") && p3.includes("@@REMEMBER") && p3.includes("1. Keep the conclusion to 2 bullets."));
    check("corrections are lessons, patient facts are not", p3.includes("work out what you got wrong and why") && p3.includes("State the general rule, never this case") && p3.includes("replaces N |"));
    check("no preference is requested without feedback", !p.includes("@@REMEMBER") && !p.includes("EARLIER FEEDBACK"));
    const learnt = R.parse(R.toTagged(drafted) + "\n@@REMEMBER\n- Use short bullets.\n@@END");
    same("reads a preference after the report", [learnt.remember, learnt.reports.length, learnt.done], [["Use short bullets."], 1, true]);
    same("an empty question list is not a question", R.parse(R.toTagged(drafted) + "\n@@QUESTIONS\n- none\n@@END").questions, []);
    same("patient details are not preferences", ["Use short bullets.", "Limit the conclusion to 3 bullets.", "The nodule is 9 mm.", "The tear is on the left."].map(R.isGeneral), [true, true, false, false]);
    same("several conclusions are bullets in the copy", R.toPlain([drafted], "en").split("IMPRESSION:\n\n")[1], "- Tear. MRI recommended.\n\n- Effusion.");
    const say = (impression, findings) => Object.assign(R.emptyReport(), { findings: [{ heading: "", text: findings || "Tear." }], impression });
    const flagged = (r, said, replies) => R.audit(r, said, [], replies).join(" ");
    check("a conclusion that repeats the report is flagged", /conclusion is long/.test(flagged(say(["word ".repeat(50)], "word ".repeat(60)), "")));
    check("a short conclusion is not flagged", !/conclusion is long/.test(flagged(say(["Complete, retracted supraspinatus tear.", "Partial upper subscapularis tear."], "word ".repeat(45)), "")));
    check("an accented word is not a side", /says right/.test(flagged(say(["Right tear."]), "Déchirure.")) && /says left/.test(flagged(say(["Left pain."]), "Gêne.")) && !flagged(say(["Right tear."]), "Genou D, déchirure."));
    check("a number or side from a reply is accepted", !flagged(say(["Left tear of 9 mm."]), "Tear.", "Left, 9 mm."));
    check("advice removed by a reply is not reported missing", !flagged(say(["Tear."]), "Tear. MRI recommended.", "Enlève la recommandation d'IRM."));
    check("other advice is still protected after a removal", /was kept: Biopsy/.test(flagged(say(["Tear."]), "Tear. MRI recommended. Biopsy recommended.", "Remove the MRI.")));
    check("a reply can replace dictated advice", !flagged(say(["Tear. CT recommended in 3 months."]), "Tear. CT recommended in 6 months.", "CT recommended in 3 months."));
    check("feedback itself is not advice to keep", !flagged(say(["Tear."]), "Tear.", "Shorter conclusion, no need to recommend follow-up."));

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
    /* Ordinary dictations with a correct report: a warning here would teach people to ignore warnings. */
    [["Gonarthrose Kellgren 3 du genou droit", "Right knee osteoarthritis, Kellgren-Lawrence grade 3"], ["Grade 3 de Kellgren", "Kellgren-Lawrence 3"], ["Infiltration graisseuse Goutallier 2", "Goutallier grade 2 fatty infiltration"], ["Schatzker II", "Schatzker type 2 fracture"],
      ["Un nodule de 4 mm. Un deuxième nodule de 6 mm.", "One nodule measures 4 mm. A second nodule measures 6 mm."], ["Un des nodules mesure 1 cm", "One of the nodules measures 10 mm"], ["Fracture du 5e métatarsien", "Fracture of the fifth metatarsal"], ["Fracture of the 5th metatarsal", "Fracture du 5e métatarsien"],
      ["Segment VII, lésion de 2,3 cm LI-RADS 5", "2.3 cm lesion in segment 7, LI-RADS category 5 (LR-5)"], ["Prostate 45 cc, PSA 6.2", "Prostate volume 45 mL. PSA 6.2 ng/mL"], ["Listhésis grade 1 de L4 sur L5 de 5 mm", "Grade I anterolisthesis of L4 on L5 measuring 5 mm"], ["Comparé à mars 2025", "Comparison: CT of March 2025"],
      ["Sténose de 50 à 69 pour cent de la carotide droite", "50-69% stenosis of the right carotid artery"], ["BI-RADS 4B sein droit à 10 heures, 3 cm du mamelon, 12 mm", "Right breast, 10 o'clock, 3 cm from the nipple: 12 mm mass. BI-RADS 4B."], ["Suivi dans six mois, patient de 62 ans", "62-year-old patient. Follow-up in 6 months."],
      ["Nodule LSD 8 mm", "Right upper lobe nodule, 8 mm"], ["Nodule LIG 8 mm", "Left lower lobe nodule, 8 mm"], ["Rétraction de 2 cm, Patte 2", "Retracted 2 cm, Patte stage 2"], ["Scoliose de 15 degrés, Risser 4", "15-degree scoliosis, Risser stage 4"], ["VEMS 2,1 L", "FEV1 2.1 L"]]
      .forEach(([said, written]) => same("no false warning: " + said, R.audit(rep(written), said), []));
    [["Grade 2", "Grade 3"], ["Kellgren 2", "Kellgren-Lawrence grade 3"], ["BI-RADS 4", "BI-RADS 3"], ["Fracture du 5e métatarsien", "Fracture of the fourth metatarsal"], ["Nodule de 4 mm", "Two nodules of 4 mm"], ["Nodule de 9", "Nodule of 9 mm"], ["PSA 6.2", "PSA 62 ng/mL"]]
      .forEach(([said, written]) => check("flagged: " + said + " written as " + written, R.audit(rep(written), said).length > 0));
    check("a placeholder is flagged", R.audit(rep("Measures [size]."), "mesure").length === 1);

    /* Compare values in context, in both directions. */
    [
      ["-2.6", "2.6"], ["0.5 cm", "5 cm"], ["1.001 mm", "1.002 mm"],
      ["18 mm", "18"], ["18 mm", "18 mL"], ["3 cm²", "3 cm³"], ["3 mL", "3 mg"],
      ["10 mg", "10 g"], ["3 cm/s", "3 cm"], ["6 weeks", "6 months"],
      ["dose 4 mGy", "4 Gy"], ["3 mm", "3%"], ["30 pour cent", "100"],
      ["L4-L5", "T4-T5"], ["L4-L5", "grade 4"], ["4", "2004"],
      ["grade 2", "grade III"], ["no nodule", "two nodules"], ["un nodule", "grade 1"],
      ["nodule 5 mm", "nodule six millimètres"], ["PI-RADS 4", "PI-RADS 4A"],
      ["12/03/24", "April 12, 2024"], ["5 mm", "0.5 mm"], ["-1.2", "+1.2"]
    ].forEach(([said, written]) => check("reject " + said + " -> " + written, R.audit(rep(written), said).length > 0));
    [
      ["2 × 3 × 4 cm", "20 x 30 x 40 mm"], ["12 mm", "1.2-centimeter"],
      ["0.5 cm", ".5 cm"], ["3 cm³", "3 cm3"], ["3 cc", "3 mL"], ["6 semaines", "6 weeks"],
      ["cent quatre-vingt-deux mm", "182 mm"], ["one hundred and twenty mm", "120 mm"],
      ["one point zero five cm", "10.5 mm"], ["moins deux virgule six", "−2.6"],
      ["12/03/24", "March 12, 2024"], ["30 pour cent", "30%"], ["2 cm et 3 mm", "20 mm, 3 mm"],
      ["2 cm", "two centimeters"], ["segment IV", "segment 4"], ["grade II-III", "grade II to III"]
    ].forEach(([said, written]) => same("accept " + said + " -> " + written, R.audit(rep(written), said), []));
    [["right", "bilateral"], ["droite", "bilatérale"], ["right", "Lt knee"], ["left", "R knee"],
      ["genou droit", "genou G"], ["L 4 protrusion", "Left protrusion"], ["2 L fluid", "Left effusion"]]
      .forEach(([said, written]) => check("reject side " + said + " -> " + written, R.audit(rep(written), said).length > 0));
    [["RUL nodule", "right upper lobe nodule"], ["genou G", "left knee"], ["épaule D", "right shoulder"],
      ["both knees, right worse", "Left and right knees"], ["nodules bilatéraux, surtout à droite", "left nodule"],
      ["IRM de l’épaule", "L’épaule"], ["L4", "L 4"]]
      .forEach(([said, written]) => same("accept side " + said + " -> " + written, R.audit(rep(written), said), []));

    check("signed T-score after text", R.audit(rep("T-score 2.5"), "T-score -2.5").length > 0);
    same("an article does not add a number", R.audit(rep("Une masse."), "mass"), []);
    same("spine shorthand", R.audit(rep("C5-C6"), "C5-6"), []);
    same("clock position", R.audit(rep("at 10 o'clock"), "à 10 heures"), []);
    same("second as a duration", R.audit(rep("1 second"), "1 seconde"), []);
    same("percent range", R.audit(rep("20% to 30%"), "20 à 30 %"), []);
    same("dimensions in a list", R.audit(rep("4 mm and 6 mm"), "4 et 6 mm"), []);
    same("grade one in French", R.audit(rep("grade I"), "grade un"), []);
    same("a translated French measure", R.audit(rep("1 mm"), "un millimètre"), []);
    check("a zero is not dropped", R.audit(rep("20 mm"), "twenty zero mm").length > 0);

    const read = (s) => R.parse("@@REPORT\n@@TITLE CT\n@@FINDINGS\n" + s + "\n@@END").reports[0];
    same("decimal starts an impression", read("@@IMPRESSION\n1.8 cm mass.\n2.5 cm cyst.").impression, ["1.8 cm mass.", "2.5 cm cyst."]);
    same("numeric heading", read("Liver: Normal.\n10:00: Cyst.").findings[1], { heading: "10:00", text: "Cyst." });
    same("abbreviated heading", read("Bones: Normal.\nArt. sacro-iliaques : Intactes.").findings[1], { heading: "Art. sacro-iliaques", text: "Intactes." });
    same("long heading", read("Liver: Normal.\nRight kidney, collecting system, upper ureter and adjacent retroperitoneum: Clear.").findings.length, 2);
    same("empty headings keep their children", read("Right breast:\n10:00: Mass.\nLeft breast:\n10:00: Cyst.").findings,
      [{ heading: "Right breast", text: "10:00: Mass." }, { heading: "Left breast", text: "10:00: Cyst." }]);
    same("a bullet is not a negative sign", read("@@IMPRESSION\n-2.6 T-score").impression, ["-2.6 T-score"]);
    same("nested findings retain heading", read("Liver: Enlarged.\n  Segment IV: Cyst.\nSpleen: Normal.").findings[0].text, "Enlarged. Segment IV: Cyst.");
    same("an unfamiliar tag does not swallow text", read("Liver: Normal.\n@@OTHER Incidental cyst.\nNo fluid.").findings[1], { heading: "OTHER", text: "Incidental cyst. No fluid." });
    same("French answer tags", read("@@RÉSULTATS\nFoie : Normal.\n@@CONCLUSION\n- Kyste.").impression, ["Kyste."]);
    same("a cut-off second report is incomplete", R.parse(answer + "\n@@REPORT\n@@TITLE CT").done, false);
    same("CR line breaks", R.parse(answer.replace(/\n/g, "\r")).reports.length, 1);
    same("markdown tags", read("### @@IMPRESSION\n- Clear.").impression, ["Clear."]);
    same("no report tag, explicit title", R.parse("@@TITLE CT\n@@FINDINGS\nLiver: Normal.\n@@END").reports.length, 1);
    same("preserve headings with no following content", read("Liver: Normal.\nNo effusion:").findings[1], { heading: "", text: "No effusion:" });

    [["CTPA", "CT"], ["Angioscanner thoracique", "CT"], ["CT KUB", "CT"], ["MR knee", "MR"],
      ["MRI knee. X-ray recommended.", "MR"], ["Mammographie. Échographie recommandée.", "MG"]]
      .forEach(([s, mod]) => same("current modality " + s, matcher.match(s).modalities, [mod]));

    /* Check the actual records loaded by the page, including the section an item belongs to. */
    const byId = Object.fromEntries(templates.map((a) => [a.id, a]));
    const has = (id, section, pattern) => check(id + " " + section + " includes " + pattern,
      byId[id].s.some(([h, items]) => h === section && pattern.test(items)));
    const scale = (id, pattern) => check(id + " scale " + pattern, pattern.test(byId[id].scale));
    const name = (id, lang, pattern) => check(id + " " + lang + " " + pattern, pattern.test(byId[id][lang]));
    ["mg-diagnostic", "mg-us-combined", "mg-cesm", "mg-implant"].forEach((id) => scale(id, /A almost entirely fatty.*D extremely dense/));
    ["mg-screening", "mg-diagnostic", "mg-us-combined", "mg-cesm", "mg-implant", "us-breast", "us-gynecomastia", "mr-breast"]
      .forEach((id) => scale(id, /0 incomplete.*prior.*4 suspicious.*6 known biopsy-proven/));
    name("ir-breast-stereo-biopsy", "fr", /tomosynthèse/);
    name("ir-picc", "fr", /midline|mi-long/i);
    name("fl-vcug", "fr", /urétro/i);
    name("fl-arthrogram-injection", "fr", /articulaire/);
    name("ct-temporal-postop", "fr", /mastoïde.*oreille moyenne/);
    name("us-dvt-arm", "en", /DVT/);
    name("us-renal", "en", /kidneys and bladder/);
    name("ct-stone", "en", /urinary tract/i);
    name("us-tips", "en", /Doppler/);
    name("us-tips", "fr", /Doppler du TIPS/);
    has("ct-ctv-head", "Venous system", /straight/);
    has("ct-adrenal", "Left adrenal gland", /unenhanced attenuation.*washout/);
    ["Left circumflex", "Right coronary"].forEach((h) => has("ct-ffr", h, /FFR-CT/));
    ["ct-cta-neck", "ct-cta-head-neck", "mr-mra-neck"].forEach((id) => scale(id, /near.occlusion.*total occlusion/));
    scale("ct-stroke", /10 .*MCA/);
    scale("ct-coronary", /0 no plaque or stenosis.*1 .*plaque.*no stenosis/);
    scale("ct-tlspine-trauma", /A0 minor.*A1 to A4/);
    scale("ct-lung-screening", /2 benign .*indolent/);
    ["ct-liver", "mr-liver", "us-ceus-liver"].forEach((id) => scale(id, /LR-NC.*LR-M probably or definitely malignant/));
    scale("mr-neck-cancer", /0 incomplete/);
    scale("mr-knee", /4 .*subchondral bone/);
    scale("xr-lspine", /I .*through 25%.*II over 25%/);
    has("mr-cspine", "Facet and uncovertebral joints", /by level/);
    has("mr-lspine", "T12-L1", /canal/);
    has("ct-lspine", "T12-L1", /canal/);
    has("mr-endometriosis", "Posterior compartment", /uterosacral/);
    has("mr-prostate", "Lesions", /DCE positive or negative/);
    has("mr-rectal", "Lymph nodes and deposits", /N stage/);
    has("us-thyroid", "Nodules", /TI-RADS category/);
    has("us-adnexal", "Lesion", /O-RADS/);
    has("us-ob-bpp", "Biophysical profile", /nonstress test/);
    has("us-ob-early", "Gestational sac", /yolk sac/);
    has("us-penile", "Tunica albuginea", /plaques/);
    has("us-dvt-arm", "Superficial veins", /basilic and cephalic/);
    has("us-dvt-arm", "Deep arm veins", /axillary.*brachial/);
    has("xr-knee", "Joint", /loose bod/);
    has("xr-shoulder", "Visible chest", /lung.*ribs/);
    has("ir-spine-injection", "Contrast", /presence or absence of vascular/);
    has("ir-catheter-removal", "Technique", /integrity/);
    has("us-prostate-trus", "PSA density", /if dictated/);
    has("dx-dxa", "Category", /Z-score/);
    has("nm-heart-viability", "Radiopharmaceutical", /dose/);
    has("nm-muga", "Right ventricle", /ejection fraction/);
    has("ir-lung-biopsy", "Target", /side/);
    has("ct-biopsy", "Target", /side/);

    [
      ["12 mg", "12 mg/mL"], ["6 mm", "6 mm/h"], ["5 mL/min", "5 mL"],
      ["grade II", "grade IIIA"], ["Bosniak IIF", "Bosniak III"], ["ACR 4", "ACR III"],
      ["category 4", "category 4X"], ["5 mm", "5 mm3"], ["5 HU", "5 kPa"],
      ["T-score -2.4", "T-score 2.4"], ["2.5 cm", "25 cm/s"], ["4 cm²", "4 cm3"],
      ["Taille 0,125 mg", "125 mg"], ["grade 3", "3 mm"], ["3 mm", "grade 3"],
      ["Left 4 mm, right 8 mm", "Left 8 mm, right 4 mm"],
      ["Rein droit 8 cm. Rein gauche 9 cm.", "Left kidney 8 cm. Right kidney 9 cm."],
      ["Densité mammaire D", "Right breast"], ["L'épaule", "R shoulder"],
      ["Left knee. Right shoulder.", "Right knee."], ["genou gauche, épaule droite", "Left shoulder"],
      ["right knee", "Both knees"], ["Tear left knee", "Both knees affected"],
      ["4 mm", "right upper lobe, 4 mm"], ["Nodule gauche", "RUL nodule"]
    ].forEach(([said, written]) => check("flag " + said + " -> " + written, R.audit(rep(written), said).length > 0));
    [
      ["kyste et masse", "Un kyste et une masse"], ["deux mille vingt-quatre", "2024"],
      ["dix heures", "10:00"], ["10 o'clock", "10 h"], ["one second", "1 second"],
      ["BI-RADS quatre A", "BI-RADS 4A"], ["grade IIa", "grade 2A"], ["Bosniak IIF", "Bosniak 2F"],
      ["0,125 mg", "0.125 mg"], ["2 L", "2000 mL"], ["5 mg", "0.005 g"], ["3 Gy", "3000 mGy"],
      ["20 cm/s", "0.2 m/s"], ["3 cm²", "300 mm²"], ["3 cm³", "3000 mm³"],
      ["3 cubic centimeters", "3 mL"], ["-4 to -2 HU", "-4 HU to -2 HU"],
      ["nodule 5 mm", "5 mm nodule"], ["4, 5 and 6 mm", "4 mm, 5 mm and 6 mm"],
      ["2 mm à 3 mm", "0.2–0.3 cm"], ["one and a half centimeters", "15 mm"],
      ["Mesure deux centimètres et demi", "25 mm"], ["nodule 1.1 x 1.8 cm", "11 × 18 mm"],
      ["Rein droit 8 cm. Rein gauche 9 cm.", "Left kidney 90 mm. Right kidney 80 mm."],
      ["Épaule gauche. Genou droit.", "Right knee. Left shoulder."],
      ["both elbows", "Left and right elbows"], ["les deux mains", "left and right hands"],
      ["Doppler", "Doppler"], ["genou droit", "genou droit et ses deux ménisques"]
    ].forEach(([said, written]) => same("equivalent " + said + " -> " + written, R.audit(rep(written), said), []));

    same("a level can be followed by a number without a space", read("Bones: Normal.\nL4-L5:3 mm protrusion.").findings[1],
      { heading: "L4-L5", text: "3 mm protrusion." });
    same("omit empty heading before unrelated heading", read("Liver:\nKidney: Cyst.").findings.at(-1),
      { heading: "Kidney", text: "Cyst." });
    same("several clock sites retain side", read("Left breast:\n1:00: Mass.\n2:00: Cyst.").findings,
      [{ heading: "Left breast", text: "1:00: Mass. 2:00: Cyst." }]);
    same("a wrapped impression stays with its item", read("@@IMPRESSION\n- Tear of the\n  left meniscus.\n- Cyst.").impression, ["Tear of the left meniscus.", "Cyst."]);
    same("a wrapped question keeps its context", R.parse("@@QUESTIONS\n- Is the nodule on the\n  right or left?\n@@END").questions, ["Is the nodule on the right or left?"]);
    same("a finding sentence with an internal colon is not a new heading", read("Liver: Normal.\nUnchanged. Size: 10 cm.").findings[0].text, "Normal. Unchanged. Size: 10 cm.");
    same("new report has its own indentation", R.parse(answer + "\n@@REPORT\n@@FINDINGS\n  First line\n  Spleen: Normal.\n@@END").reports[1].findings.length, 2);
    same("explicit report title on opener", R.parse("@@REPORT CT chest\n@@FINDINGS\nLungs: Clear.\n@@END").reports[0].title, "CT chest");
    same("a report's metadata without a report opener is retained", R.parse("@@LANG fr\n@@USES us-breast\n@@TITLE Échographie\n@@END").reports[0].uses, ["us-breast"]);
    same("a colon and digit stay in the heading", read("Mass at 1:30: 12 mm.").findings[0].heading, "Mass at 1:30");
    same("a second report cannot be hidden by the previous end tag", R.parse(answer + "\n@@REPORT\n@@LANG en").done, false);
    same("a real template with abbreviated breast name has French opinion", R.labels("fr", Object.assign(rep(""), {uses:["us-gynecomastia"]})).impression, "OPINION");
    same("French preposition is not a category modifier", R.audit(rep("BI-RADS 4 à gauche."), "Left BI-RADS 4"), []);
    same("les deux is both", R.audit(rep("Les deux genoux."), "Both knees."), []);
    same("first dimension one", R.audit(rep("10 × 20 mm"), "un par deux centimètres"), []);
    same("trailing dimension inherits the leading unit", R.audit(rep("3 × 4 mm"), "3 mm x 4"), []);
    same("both sides given together", R.audit(rep("Left knee. Right knee."), "Left and right knees."), []);
    same("L-spine isn't left", R.audit(rep("L-spine."), "Lumbar spine."), []);
    same("MRI T2 is not two minutes", R.audit(rep("T2 hyperintensity."), "hypersignal T2"), []);
    check("a different RAD category cannot borrow the clock position", R.audit(rep("BI-RADS 3"), "BI-RADS 4, at 3 o'clock").length > 0);
    check("grade cannot borrow a count", R.audit(rep("grade 2"), "two nodules grade 3").length > 0);
    check("grade does not license grade change in another scale", R.audit(rep("BI-RADS 2"), "BI-RADS 3, density type 2").length > 0);
    check("a new report number after an abbreviated level is caught", R.audit(rep("C4-C5, 6 mm"), "C4-C5, 5 mm").length > 0);

    [
      ["un virgule zéro un mm", "1.01 mm"], ["deux centimètres par un", "2 x 1 cm"],
      ["D5-D6 fracture", "T5-T6 fracture"], ["D 5 fracture", "T5 fracture"], ["10:30", "10 h 30"],
      ["5 mg/ml", "5 mg per mL"], ["18mm", "18‑mm"], ["6 à 7 mm", "6—7 mm"],
      ["150 bpm", "150 beats per minute"], ["150 battements par minute", "150 bpm"],
      ["les deux genoux", "2 knees"], ["bilateral knees", "les deux genoux"],
      ["CT chest. Tube unchanged.", "Tube left in place."],
      ["2 cm x 3 mm", "20 × 3 mm"], ["1 mm by 0.2 cm", "1 by 2 mm"],
      ["T score -2,6", "T-score −2.6"], ["deux cent mille", "200000"],
      ["De 3 à 5 mm", "3 to 5 millimeters"], ["un nodule de 5 mm", "A 5 mm nodule"],
      ["trois nodules 5, 7, 9 mm", "three nodules 5 mm, 7 mm, 9 mm"],
      ["2 kystes, 15 et 20 mm", "two cysts 15 mm and 20 mm"]
    ].forEach(([said, written]) => same("same value " + said + " -> " + written, R.audit(rep(written), said), []));
    check("a bare 1 cannot replace 1 millimetre", R.audit(rep("1 mm"), "un nodule de 2 mm").length > 0);
    check("a subgrade suffix matters", R.audit(rep("grade IIIB"), "grade IIIA").length > 0);
    check("a negative score cannot borrow a positive number", R.audit(rep("T score -1.1"), "T score 1.1").length > 0);
    check("a minus after a colon survives", R.audit(rep("Density: -40 HU"), "Density: 40 HU").length > 0);
    check("a written unambiguous single count is audited", R.audit(rep("Un seul nodule."), "deux nodules").length > 0);
    check("an unrelated verb does not license a left-sided finding", R.audit(rep("Left tube"), "Tube left in place.").length > 0);
    check("a changed clock minute is flagged", R.audit(rep("10:15"), "10 h 30").length > 0);

    check("2 knees cannot silently replace one side", R.audit(rep("2 knees"), "Right knee").length > 0);
    same("a rib count is not bilateral", R.audit(rep("Fracture de deux côtes droites."), "two right rib fractures"), []);
    same("bilateral shoulders in French", R.audit(rep("Les deux épaules"), "bilateral shoulders"), []);
    check("two lobes do not license left lung", R.audit(rep("Left lung"), "Two lobes of the right lung").length > 0);
    same("a two-sided organ count and a measurement stay separate", R.audit(rep("Both kidneys. Left 8 cm."), "les deux reins, gauche 8 cm"), []);

    [
      ["T-score -2.6", "score T -2,6"], ["Z score -2.1", "Score Z : -2,1"],
      ["BI-RADS 4", "BI-RADS category 4"], ["PI-RADS 4", "PI-RADS score 4"],
      ["TR4", "TI-RADS 4"], ["TI-RADS 4", "ACR TI-RADS TR4"],
      ["Nodule #2, 6 mm", "Nodule 2 measures 6 mm."], ["5mm x 3", "5 x 3 mm"],
      ["2.3cm x 4 x 5", "23 x 40 x 50 mm"], ["4 mm x 2 cm x 3", "4 × 20 × 30 mm"],
      ["T score -2,5", "T-score: -2.5"], ["grade : III", "grade 3"], ["BI-RADS: 4", "BI-RADS 4"]
    ].forEach(([said, written]) => same("equivalent label or dimension " + said + " -> " + written, R.audit(rep(written), said), []));
    check("T and Z scores aren't interchangeable", R.audit(rep("Z-score -2.5"), "T-score -2.5").length > 0);
    check("a lesion number is not a length", R.audit(rep("2 mm"), "Nodule #2, 6 mm").length > 0);
    check("wrong second dimension cannot pass without units", R.audit(rep("3 mm x 8"), "3 mm x 5").length > 0);

    const allowNormals = R.buildPrompt(Object.assign({}, notes, { normals: true }), [templates[0]]);
    check("the normal-statement option has an explicit exception in both rules",
      allowNormals.includes("normal statements under rule 10") && !allowNormals.includes("Use only the headings that have dictated content") &&
      allowNormals.includes("List each added one under @@CHECK"));
    check("no normal statements unless asked for", p.includes("Use only the headings that have dictated content") && p.includes("Do not write normal statements") && !p.includes("rule 10"));
    const locked = R.buildPrompt(notes, [templates[0]], { locked: true });
    check("a locked template never also asks for a different order", locked.includes("chose the first template") && !locked.includes("build your own structure"));
    check("a breast procedure is not automatically missing a diagnostic assessment", !p.includes("a breast exam has no BI-RADS category"));

    const checks = read("Liver: Normal.\n@@IMPRESSION\n- Stable.\n@@CHECKS\n- Verify side.");
    same("variant check marker stays outside report", checks.check, ["Verify side."]);
    check("never copy the check list as findings", !R.toPlain([checks], "en").includes("Verify side."));
    same("a trailing check belongs to the preceding exam", R.parse(answer + "\n@@CHECK\n- Verify level.\n@@END").reports[0].check, ["Verify level."]);
    same("plain impression header after tagged findings", read("Liver: Normal.\nIMPRESSION: Stable.").impression, ["Stable."]);
    same("plain French conclusion after tagged findings", read("Foie : Normal.\nCONCLUSION : Stable.").impression, ["Stable."]);
    same("explicit no items is empty", read("Liver: Normal.\n@@CHECK\n- Nothing to check.").check, []);
    same("skip fences in an impression", read("Liver: Normal.\n@@IMPRESSION\n- Stable.\n" + "\x60\x60\x60").impression, ["Stable."]);
    same("single question alias", R.parse("@@QUESTION\n- Side?\n@@END").questions, ["Side?"]);
    same("a bare inline end marker stays out of copied content", read("Liver: Normal. @@END").findings[0].text, "Normal.");
    same("inline tag starts a new section", read("Liver: Normal. @@IMPRESSION Stable.").impression, ["Stable."]);

    same("a measurement after a spine level isn't a clock", R.audit(rep("L4-L5 protrusion of 12 mm"), "L4-5: 12 mm protrusion"), []);
    same("a numbered lesion isn't a time", R.audit(rep("Lesion 2 measures 14 mm"), "Lesion 2: 14 mm"), []);
    check("units following a numbered heading still matter", R.audit(rep("Lesion 2: 14 cm"), "Lesion 2: 14 mm").length > 0);

    /* Follow-up guidance */
    const rules = recommendations, ruleIds = new Set(rules.map((g) => g.k));
    const told = (impression, added) => Object.assign(R.emptyReport(), { findings: [{ heading: "", text: "x" }], impression, added });
    [[["3 mm gallbladder polyp. No further imaging follow-up is required."], "Polype de 3 mm de la vésicule", [{ id: "gallbladder-polyp", text: "No further imaging follow-up is required" }]],
      [["Correlation with radiographs is recommended."], "Corrélation avec des radiographies", []],
      [["Healing fracture, surgical hardware in place."], "Fracture en voie de guérison, matériel chirurgical en place", []]]
      .forEach(([line, said, added]) => same("no false advice warning: " + line[0], R.audit(told(line, added), said, rules), []));
    same("an added sentence without its full stop can still be removed", R.impressionParts(told(["Polyp. No follow-up is required."], [{ id: "practice", text: "No follow-up is required" }]))[0].map((s) => !!s.added), [false, true]);
    [["Pneumatocéphalie avec oto-mastoïdite gauche", "pneumocephalus"], ["Occlusion du grêle", "bowel"], ["Micro polype de 3 mm de la vésicule biliaire", "gallbladder-polyp"]]
      .forEach(([said, id]) => check("guidance for " + said, R.guidance(said, rules).some((g) => g.k === id)));
    [[["Suspicious nodule. PET-CT is recommended. Thoracic surgery consultation is recommended."], "Nodule suspect. TEP scan et consultation en chirurgie thoracique recommandés"],
      [["Stable nodule at 2-year follow-up."], "Nodule stable au suivi de 2 ans"],
      [["Polyp. No follow-up is required.", "Nodule. PET-CT is recommended."], "Pas de suivi nécessaire pour le polype, TEP scan recommandé pour le nodule"],
      [["Breast density ACR B."], "Densité mammaire ACR B"], [["Normal growth, AGA."], "Foetus AGA, croissance normale"],
      [["Polyp. No follow-up is required."], "Polype, aucun suivi nécessaire"], [["Polyp. No follow-up is required."], "Polype. Un suivi n'est pas nécessaire"],
      [["Polyp. No follow-up MRI is required."], "Polype. Suivi par IRM non nécessaire."]]
      .forEach(([line, said]) => same("no false advice warning: " + line.join(" "), R.audit(told(line, []), said, rules), []));
    [["Nodule. CT in 3 months is recommended.", "Nodule. Aucun suivi nécessaire dans 3 mois"], ["Nodule. PET-CT is recommended. Chest CT is recommended.", "Nodule, TEP scan recommandé"],
      ["Nodule. No follow-up is required.", "Nodule, suivi recommandé"], ["Nodule. No follow-up per ACR.", "Nodule, aucun suivi nécessaire"],
      ["Polyp. No follow-up is required. Cyst. No follow-up is required.", "Polype, aucun suivi. Kyste."]]
      .forEach(([line, said]) => check("advice warning: " + line, R.audit(told([line], []), said, rules).length > 0));
    ["- n/a", "- (none)", "- empty", "- none |", "None added.", "- Aucune."].forEach((e) => same("empty list of additions " + e, read("@@IMPRESSION\n- a\n@@ADDED\n" + e + "\n@@CHECK").check, []));
    same("a plain ADDED heading stays out of the report", read("@@IMPRESSION\n- Polyp. No follow-up.\nADDED:\n- Practice | No follow-up.").added, [{ id: "practice", text: "No follow-up." }]);
    [["Angioscan. Embolie segmentaire du LID", "pulmonary-embolism"], ["Anévrysme de la communicante antérieure", "brain-aneurysm"], ["HSA diffuse", "hemorrhage"], ["Tassement de L1 récent", "vertebral"]]
      .forEach(([said, id]) => check("guidance for " + said, R.guidance(said, rules).some((g) => g.k === id)));
    same("a finding that correlates with another exam is not advice", R.audit(told(["Lesion correlates with the ultrasound finding."], []), "Lésion vue en échographie", rules), []);
    check("distinct recommendation ids", ruleIds.size === rules.length && rules.length > 0);
    check("recommendations have a basis and sources", rules.every((g) => g.t && g.r && g.w && /^[GSP]$/.test(g.b) &&
      (g.b === "P" || g.ref.length) && g.ref.every((k) => keys.has(k))));
    const matches = (s) => R.guidance(s, rules).map((g) => g.k);
    const examples = [
      ["Micropolype vésiculaire de 3 mm.", "3 mm gallbladder micropolyp.", "gallbladder-polyp", "No further imaging follow-up is required.", /≤6 mm.*no further imaging/],
      ["Nodule pulmonaire spiculé de 12 mm.", "Spiculated lung nodule of 12 mm.", "lung-suspicious", "Recommend PET-CT, tissue sampling and thoracic referral.", /PET-CT.*tissue sampling.*thoracic/],
      ["Appendicite aiguë.", "Acute appendicitis.", "appendicitis", "Urgent surgical consultation is recommended.", /urgent surgical consultation/],
      ["Pneumocéphalie avec otomastoïdite.", "Pneumocephalus with otomastoiditis.", "pneumocephalus", "Obtain thin-section temporal bone CT to look for a tegmen tympani defect.", /thin-section CT.*tegmen tympani/]
    ];
    examples.forEach(([fr, en, id, sentence, pattern]) => {
      same("closest guidance in both languages " + id, [matches(fr)[0], matches(en)[0]], [id, id]);
      const prompt = R.buildPrompt({ findings: fr }, [], { rules });
      check("guidance for " + id, prompt.includes("FOLLOW-UP GUIDANCE") && prompt.includes("@@ADDED") && prompt.includes(id + " |") && pattern.test(prompt));
      const added = read("@@IMPRESSION\n- " + en + " " + sentence + "\n@@ADDED\n- " + id + " | " + sentence);
      same("reads added sentence " + id, added.added, [{ id, text: sentence }]);
      same("no false flags " + id, R.audit(added, fr, rules), []);
      check("plain report has only the sentence " + id, R.toPlain([added], "en").endsWith(sentence) && !R.toPlain([added], "en").includes("|"));
      check("undeclared " + id, R.audit(Object.assign({}, added, { added: [] }), fr, rules).some((s) => /declared/.test(s)));
    });
    same("no match within words", matches("pseudoappendicite"), []);
    same("requires both terms", matches("Otomastoïdite."), []);
    check("French prefixes fold", matches("Kystes rénaux.").includes("renal-cyst"));
    same("only the dictated scale", matches("Mammogram of the left breast. BI-RADS 4."), ["birads"]);
    same("spiculation alone doesn't identify a lung nodule", matches("Breast MRI. Nodule spiculé. BI-RADS 5."), ["birads"]);
    check("French lobe and spiculation", matches("Nodule spiculé du lobe supérieur droit.")[0] === "lung-suspicious");
    same("spaced scale category", matches("TR 3."), ["tirads"]);
    check("scale with punctuation", matches("PI-RADS 4").includes("pirads"));
    const many = Array.from({ length: 16 }, (_, i) => ({ k: i, w: i === 15 ? "abc+def" : "abc" }));
    same("at most twelve, strongest first", R.guidance("DEF ABC", many).map((g) => g.k), [15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const off = R.buildPrompt({ findings: "Appendicitis.", recommendations: false }, [], { rules });
    check("off keeps original constraints", !/FOLLOW-UP GUIDANCE|@@ADDED|surgical consultation/.test(off) && off.includes("without adding a diagnosis or advice"));
    const on = R.buildPrompt(notes, [], { rules, talk: [{ asked: ["Finding?"], reply: "Appendicite." }] });
    check("on includes answers, limits and no conflicting instructions", on.includes("appendicitis |") && on.includes("At most 2") && !on.includes("without adding a diagnosis or advice"));
    const line = "Contrôle échographique dans 12 mois.";
    const tagged = "@@REPORT\n@@CONCLUSION\n- Polype. " + line + "\n@@AJOUTS\n- gallbladder-polyp | " + line + "\n@@FIN";
    for (let i = 1; i < tagged.length; i++) R.parse(tagged.slice(0, i));
    const polyp = R.parse(tagged).reports[0];
    same("French additions", polyp.added, [{ id: "gallbladder-polyp", text: line }]);
    same("rule permits interval", R.audit(polyp, "Polype vésiculaire.", rules), []);
    const withAdvice = (text, id = "practice") => Object.assign(R.emptyReport(), { impression: ["Nodule. " + text], added: [{ id, text }] });
    check("wrong side in an added sentence", R.audit(withAdvice("Obtain MRI of the left hip."), "Douleur de la hanche droite.", rules).some((s) => /left/.test(s)));
    same("right side in an added sentence", R.audit(withAdvice("Obtain MRI of the left hip."), "Douleur de la hanche gauche.", rules), []);
    same("dictated interval in addition", R.audit(withAdvice("Repeat CT in six months."), "Six mois.", rules), []);
    check("wrong interval unit", R.audit(withAdvice("Repeat US in 12 weeks.", "gallbladder-polyp"), "", rules).some((s) => /12/.test(s)));
    check("cannot borrow from another rule", R.audit(withAdvice("Repeat CT in 12 months.", "appendicitis"), "", rules).some((s) => /12/.test(s)));
    const bad = withAdvice("Repeat CT.", "missing-rule");
    bad.impression = ["Left mass of 9 mm."];
    bad.added.push(...polyp.added, ...polyp.added);
    const warnings = R.audit(bad, "", rules).join(" ");
    [/Unknown/, /not found in the impression/, /More than 2/, /left/, /9 mm/].forEach((pattern) => check("flag " + pattern, pattern.test(warnings)));
    ["According to Fleischner.", "Selon la littérature.", "ACR guidelines.", "Per CAR."].forEach((s) => check("reference " + s, R.audit(rep(s), s, rules).length > 0));
    const imp = (text, said) => R.audit(Object.assign(R.emptyReport(), { impression: [text] }), said, rules);
    same("dictated recommendation in translation", imp("PET-CT is recommended.", "TEP scan recommandé."), []);
    same("dictated interval in translation", imp("Repeat ultrasound in 6 months.", "Contrôle échographique dans six mois."), []);
    same("historical follow-up", imp("Stable nodule on follow-up CT.", "Nodule stable."), []);
    same("historical repeat exam", imp("Repeat CT shows resolution.", "Résolution au contrôle."), []);
    same("stability is not advice", imp("Stable at 6 months.", "Stable à six mois."), []);
    same("suggesting a finding is not advice", imp("Aspect suggérant un kyste.", "Probable cyst."), []);
    check("no further imaging still counts as advice", imp("No further imaging is needed.", "Polyp.").length === 1);
    check("one dictated plan does not cover another", imp("Follow-up recommended. Urgent surgical consultation advised.", "Follow-up recommended.").length === 1);
    same("dictated category is not a citation", imp("BI-RADS 3.", "BI-RADS 3."), []);
    check("unrelated advice still checked", imp("CT follow-up recommended. Surgical consultation advised.", "Contrôle TDM recommandé.").length === 1);
    check("undeclared French recommendation", imp("Avis chirurgical urgent.", "Appendicite.").length === 1);

    // Check each action, its direction and its timing, including plans written together.
    [
      ["CT recommended.", "CT and MRI recommended."],
      ["Recommend PET-CT.", "PET-CT and biopsy advised."],
      ["Suivi recommandé.", "Recommend surgery."],
      ["CT suggested.", "Follow-up MRI and CT advised."],
      ["Suivi recommandé.", "Suivi et biopsie recommandés."],
      ["IRM non indiquée.", "MRI recommended."],
      ["No biopsy recommended.", "Biopsie recommandée."],
      ["Recommend CT.", "No CT is recommended."],
      ["Aucun suivi.", "Aucun suivi. Biopsie conseillée."],
      ["Pas de suivi, TDM recommandée.", "Follow-up CT recommended. MRI advised."],
      ["No further imaging follow-up is required.", "No follow-up. No imaging is required."],
      ["CT chest, recommend PET-CT.", "CT advised."],
      ["Suivi par TDM dans 3 mois. IRM dans 6 mois.", "CT in 6 months. MRI in 3 months."],
      ["Stable depuis 6 mois. IRM dans 3 mois.", "MRI recommended in 6 months."],
      ["TDM dans six mois.", "Repeat CT in a year."],
      ["Repeat CT in 6 months.", "Annual CT recommended."],
      ["Contrôle par mammographie.", "Repeat ultrasound."],
      ["Recommend CTA.", "MRA recommended."],
      ["Recommend PET-CT.", "Recommend chest CT and PET-CT."],
      ["Nodule.", "Biopsy should be performed."],
      ["Nodule.", "Une TDM est à réaliser."],
      ["Nodule.", "Un avis pneumologique est souhaitable."],
      ["Appendicite.", "Avis chirurgical en urgence."],
      ["Kyste.", "Pas d’imagerie complémentaire."],
      ["Polyp.", "Aucun examen complémentaire nécessaire."],
      ["Polype.", "No additional work-up."],
      ["Mass.", "Biopsy warranted."],
      ["Nodule.", "Suggest PET/CT."],
      ["Masse.", "À revoir par IRM."],
      ["Pneumonia.", "Repeat CXR."],
      ["Nodule.", "Surveillance annuelle."],
      ["Nodule.", "Annual CT."],
      ["Appendicitis.", "Emergency surgical assessment."],
      ["Nodule.", "CT in 2 days."],
      ["CT follow-up shows resolution.", "CT follow-up advised."],
      ["No change on follow-up CT.", "No further follow-up."],
      ["Suivi au long cours en oncologie.", "PET-CT recommended."],
      ["No abnormality on imaging.", "No further imaging is needed."],
      ["Aucun changement au contrôle.", "Aucun contrôle nécessaire."],
      ["Rein droit normal. Kyste du rein gauche.", "Right renal cyst."],
      ["Nodule à gauche, kyste à droite.", "Right nodule."],
      ["Nodule du LID. Kyste à gauche.", "Left lower lobe nodule."],
      ["D’aspect bénin à gauche.", "Right lesion."],
      ["ACR D.", "Right breast."],
      ["Densité ACR C.", "Breast density ACR C. Follow-up per ACR."],
      ["Fœtus AGA.", "AGA. Selon l’AGA."],
      ["Polyp.", "Per acr."], ["Polyp.", "Selon la CAR."],
      ["ACR 4.", "Follow-up according to ACR 4."],
      ["Kyste.", "Selon les recommandations de la société."],
      ["Nodule.", "According to published recommendations."],
      ["Nodule.", "https://example.org/"]
    ].forEach(([said, written]) => check("review " + said + " -> " + written, imp(written, said).length > 0));
    [
      ["Pas de suivi, TEP-TDM recommandée.", "No follow-up. PET/CT advised."],
      ["IRM recommandée mais pas de suivi échographique.", "MRI advised. No follow-up ultrasound."],
      ["Pas de suivi et TDM conseillée.", "No follow-up. CT advised."],
      ["Aucun contrôle pour le kyste, aucun suivi pour le polype.", "No follow-up. No follow-up."],
      ["Pas d'IRM nécessaire.", "MRI is not required."],
      ["Pas d’imagerie complémentaire.", "No further imaging follow-up is required."],
      ["Aucune surveillance indiquée.", "No follow-up needed."],
      ["Contrôle échographique conseillé.", "Follow-up ultrasound recommended."],
      ["TDM de contrôle dans quatre mois.", "CT in four months."],
      ["Biopsie et IRM recommandées.", "Biopsy advised. MRI recommended."],
      ["Recommend biopsy. Recommend MRI.", "Biopsy and MRI recommended."],
      ["Repeat CT in 3 months and repeat CT in 6 months.", "TDM dans 3 mois. TDM dans 6 mois."],
      ["Recommend CT and MRI.", "MRI recommended. CT recommended."],
      ["TDM recommandée. Pas de suivi par IRM.", "CT advised. No MRI follow-up."],
      ["Échographie conseillée.", "Sonogram recommended."],
      ["Radiographie recommandée.", "CXR advised."],
      ["TEP-TDM conseillée.", "PETCT advised."],
      ["Biopsie recommandée.", "Tissue sampling is advised."],
      ["Contrôle dans un an.", "Follow-up in a year."],
      ["Densité mammaire ACR D.", "Breast density ACR D."],
      ["Normal.", "No abnormality on follow-up imaging."],
      ["Stable.", "Follow-up CT demonstrates stability."],
      ["Nodule stable.", "Nodule inchangé au contrôle."],
      ["Résolution.", "Résolution sur le scanner de contrôle."],
      ["Stable depuis deux ans.", "Stable over two years of follow-up."],
      ["Amélioration.", "Interval improvement on repeat imaging."],
      ["Nodule stable.", "Stable nodule on the follow-up scan."],
      ["Normal.", "No prior imaging available."],
      ["Fracture.", "Surgical hardware in place."],
      ["Biopsie réalisée.", "Biopsy was performed."],
      ["Déjà vu en chirurgie.", "Surgical consultation completed."],
      ["Kyste.", "Cyst suggested by MRI."],
      ["Kyste.", "IRM en faveur d’un kyste."],
      ["Concordant.", "Good correlation with prior MRI."],
      ["D’accumulation lente.", "D’accumulation lente."],
      ["Genou gauche. Épaule droite.", "Left knee and right shoulder."],
      ["Lésions des deux côtés.", "Bilateral lesions."]
    ].forEach(([said, written]) => same("accept advice or history " + written, imp(written, said), []));
    check("advice in findings is still checked", R.audit(rep("Nodule. Recommend MRI."), "Nodule.", rules).some((f) => /declared/.test(f)));
    check("an explicit dictated plan cannot silently disappear", imp("Nodule.", "Nodule. TDM recommandée.").length > 0);
    check("a named exam cannot disappear from a combined plan", imp("CT recommended.", "Recommend CT and MRI.").length > 0);
    check("a named exam cannot be changed in an addition", R.audit(withAdvice("Repeat MRI in 6 weeks.", "pneumonia"), "Pneumonia.", rules).length > 0);
    check("a rule age is not a follow-up interval", R.audit(withAdvice("Repeat radiograph in 50 years.", "pneumonia"), "Pneumonia.", rules).length > 0);
    check("an age in the dictation is not a follow-up interval", imp("Repeat CT in 5 years.", "5 years old. Repeat CT in 3 months.").length > 0);
    check("matching ignores dash style", !!R.impressionParts(told(["Obtain PET‑CT."], [{ id: "practice", text: "Obtain PET-CT" }]))[0][0].added);
    check("a decimal is not an interval range", !R.impressionParts(told(["CT in 1.2 years."], [{ id: "practice", text: "CT in 1–2 years." }]))[0][0].added);
    check("a changed inequality must not match", !R.impressionParts(told(["CT if >6 mm."], [{ id: "practice", text: "CT if <6 mm." }]))[0][0].added);
    same("French plain metadata stays outside the impression", read("@@IMPRESSION\n- Kyste.\nAJOUTS : aucun\nVÉRIFICATIONS : Vérifier le côté.").impression, ["Kyste."]);
    same("plain checks following added are retained", read("@@ADDED\nnone\nCHECK: Verify side.").check, ["Verify side."]);
    same("empty lines are not continuations of a declaration", read("@@ADDED\npractice | Repeat CT.\n  (none)").added[0].text, "Repeat CT.");
    ["None | None", "Aucune recommandation ajoutée.", "Rien à ajouter.", "(néant)", "N/A |", "—"].forEach((s) => {
      const r = read("@@ADDED\n" + s + "\n@@CHECK\n" + s);
      same("empty metadata " + s, r.check.concat(r.added), []);
    });
    check("keep substantive checks", read("@@CHECK\n- None of the measurements agree.").check.length === 1);
    check("keep dictated advice and exclude citations even with guidance off", /every dictated recommendation/i.test(off) && /never cite/i.test(off));
    check("omit uncertain advice instead of inventing a threshold", /conflict|gap/.test(on));
    check("keep added advice selective", /exhaustive/.test(on) && /shorter/.test(on));
    const plans = [told(["CT recommended."], []), told(["MRI recommended."], [])];
    same("dictated plans may be spread over reports", R.audit(plans, "Recommend CT and MRI.", rules), []);
    check("two reports cannot reuse one dictated plan", R.audit([plans[0], plans[0]], "CT recommended.", rules).length > 0);
    check("ACR in a density does not allow a citation", imp("Breast density ACR B. Per ACR.", "Densité ACR B.").length > 0);
    check("literal guideline language even if dictated", imp("Per AGA.", "AGA").length > 0);
    check("a missing negative recommendation matters", imp("Cyst.", "Kyste. Aucun suivi nécessaire.").length > 0);
    same("laterality in each report still checked separately", R.audit([told(["Left knee."], []), told(["Right hip."], [])], "Genou gauche et hanche droite.", rules), []);
    same("clause order does not affect matching", imp("MRI in six months. CT in three months.", "CT in three months. MRI in six months."), []);
    ["No CT evidence of pneumonia.", "No CT correlate.", "No prior CT for comparison.", "No correlation with imaging.",
      "No other CT abnormality.", "No interval change on follow-up.", "Pas d’anomalie au contrôle.", "No imaging evidence of recurrence."]
      .forEach((s) => same("observation " + s, imp(s, "Stable."), []));
    ["An MRI would be useful.", "Clinical correlation.", "Consult thoracic surgery.", "Une IRM est proposée.", "CT in a week."]
      .forEach((s) => check("advice " + s, imp(s, "Nodule.").length > 0));
    same("English article in a time interval", R.audit(rep("Repeat CT in a year."), "TDM de contrôle dans un an."), []);
    check("no finding on one side does not license that side", imp("Left nodule.", "Nodule à droite. Aucun nodule à gauche.").length > 0);
    [
      ["RML spiculated nodule.", "lung-suspicious"], ["RML nodule.", "lung-nodule"],
      ["Suspicious pulmonary nodule.", "lung-suspicious"], ["Masse du lobe moyen.", "lung-suspicious"],
      ["Micropolype de la VB.", "gallbladder-polyp"], ["Kystes des reins.", "renal-cyst"],
      ["Masses rénales.", "renal-mass"], ["Nodules rénaux.", "renal-mass"], ["Kyste de la rate.", "spleen"],
      ["Occlusion colique.", "bowel"], ["Colonic obstruction.", "bowel"], ["Bowel ischaemia.", "bowel"],
      ["Subarachnoid haemorrhage.", "hemorrhage"], ["Hématome intracérébral.", "hemorrhage"],
      ["SAH.", "hemorrhage"], ["Subdural haematoma.", "hemorrhage"], ["Acute intracerebral hemorrhage.", "hemorrhage"],
      ["PE on CTPA.", "pulmonary-embolism"], ["Angioscan thoracique. EP.", "pulmonary-embolism"],
      ["TDM thoracique. Embolie sous-segmentaire.", "pulmonary-embolism"],
      ["Pneumocéphalie avec oto-mastoïdite.", "pneumocephalus"], ["Pneumocephalus with mastoiditis.", "pneumocephalus"],
      ["Embolie pulmonaire sans signe de surcharge.", "pulmonary-embolism"],
      ["Pas de pneumothorax. Pneumonie.", "pneumonia"], ["No prior imaging. Acute appendicitis.", "appendicitis"],
      ["TR-4", "tirads"], ["O RADS 3.", "orads"], ["LR-5.", "lirads"],
      ["AVC ischémique aigu.", "stroke"], ["Acute infarct of the brain.", "stroke"]
    ].forEach(([s, id]) => check("retrieve " + s, matches(s).includes(id)));
    [
      ["Thyroid nodule. Rule out malignancy.", "lung-nodule"], ["Nodule du ligament.", "lung-nodule"],
      ["Nodule palpébral. Lidocaïne.", "lung-nodule"], ["Nodule spiculé du lobe thyroïdien.", "lung-suspicious"],
      ["Thrombose pulmonaire massive.", "lung-suspicious"], ["Heart rate normal. Liver lesion.", "spleen"],
      ["Unruptured splenic artery aneurysm.", "brain-aneurysm"], ["Anévrisme de l’aorte rompu.", "brain-aneurysm"],
      ["Acute renal infarct.", "stroke"], ["Acute myocardial infarction.", "stroke"],
      ["Airway free of debris.", "free-air"], ["Pneumocéphalie. Mastoïdes normales.", "pneumocephalus"],
      ["No acute appendicitis.", "appendicitis"], ["Pas de pneumonie.", "pneumonia"], ["Absence d’embolie pulmonaire.", "pulmonary-embolism"],
      ["No evidence of acute stroke.", "stroke"], ["Sans pneumothorax.", "pneumothorax"],
      ["Pas d’AVC.", "stroke"], ["No evidence of DVT.", "dvt"], ["TR12", "tirads"],
      ["Pneumocéphalie, cellules mastoïdiennes claires.", "pneumocephalus"]
    ].forEach(([s, id]) => check("avoid " + id + " for " + s, !matches(s).includes(id)));
    const guidanceFor = (id) => rules.find((g) => g.k === id).r;
    check("suspicious lung nodule does not demand every next step", !/PET-CT, tissue sampling and/.test(guidanceFor("lung-suspicious")));
    check("the renal attenuation ranges explicitly name the contrast phase", /without contrast.*−10.*20 HU.*70 HU/i.test(guidanceFor("renal-cyst")));
    check("the aneurysm rule makes referral clear where ranges overlap", /referral/i.test(guidanceFor("aaa")));
    check("the thyroid rule distinguishes the two possible actions", /below|overlap/.test(guidanceFor("tirads")));

    [
      ["MRI in 6 months.", "Repeat MRI."], ["TDM recommandée à 3 et 6 mois.", "CT in 3 months."],
      ["CT in 6 months.", "CT in 6 months and MRI in 6 months."], ["IRM conseillée.", "MRI should not be performed."],
      ["Kyste.", "TDM non requise."], ["Polype.", "Aucune suite à donner."], ["Nodule.", "Biopsy may be considered."],
      ["Masse.", "Complément par IRM."], ["Nodule.", "Reassess with CT."],
      ["Lesion.", "Further characterization with MRI."], ["Appendicitis.", "Surgical evaluation."],
      ["Masse.", "Consider fine-needle aspiration."], ["Masse.", "Adresser en oncologie."],
      ["Aucun contrôle nécessaire.", "Un suivi est requis."], ["Nodule.", "CT to be arranged."],
      ["Aucun suivi.", "Pas de suivi. IRM à discuter."], ["Nodule.", "An MRI is suggested."],
      ["Nodule.", "Imaging follow-up as per ACR recommendations."],
      ["Breast density ACR A.", "ACR A. ACR suggests MRI."],
      ["Croissance AGA.", "Fetus AGA. AGA recommendations apply."],
      ["Nodule.", "Recommander un TEP."], ["Suivi TDM à 3 mois.", "CT in 3 months. CT in 3 months."],
      ["Nodule. CT in six months.", "Nodule."]
    ].forEach(([said, written]) => check("check plan " + written, imp(written, said).length > 0));
    [
      ["TDM à 3 et 6 mois.", "CT at 3 and 6 months."],
      ["CT chest. Recommend repeat in 6 months.", "Repeat CT in 6 months."],
      ["Contrôle à un an.", "Annual follow-up."],
      ["Contrôle annuel conseillé.", "Follow-up advised in one year."],
      ["CT in 6 months.", "6-month follow-up CT."],
      ["IRM recommandée.", "A follow-up MRI is recommended."],
      ["TDM non requise.", "CT not required."],
      ["Pas d’indication de contrôle.", "No follow-up needed."],
      ["Échographie de contrôle normale.", "Normal follow-up ultrasound."],
      ["Stable.", "Stable on surveillance imaging."],
      ["Stable.", "Le contrôle confirme la stabilité."],
      ["Stable.", "Pas de changement sur le scanner de contrôle."],
      ["Nodule stable.", "Follow-up study reveals a stable nodule."],
      ["Consultation chirurgicale effectuée.", "Prior surgical consultation."],
      ["Densité ACR B.", "ACR B density."], ["Croissance AGA.", "AGA fetus."],
      ["Nodule à droite. Pas de nodule à gauche.", "No left nodule. Right nodule."]
    ].forEach(([said, written]) => same("plan or history " + written, imp(written, said), []));
    check("a timed finding recommendation must be declared", R.audit(rep("Repeat CT in 6 months."), "Stable for 6 months.", rules).length > 0);
    check("added interval cannot borrow age in dictation", R.audit(withAdvice("Repeat CT in 5 years."), "5 years old.", rules).length > 0);
    check("surgical rule cannot be used to add an unrelated scan", R.audit(withAdvice("Obtain brain MRI.", "appendicitis"), "Appendicite.", rules).length > 0);
    check("yearly advice is a real interval", R.audit(withAdvice("Annual CT.", "lung-suspicious"), "Spiculated lung nodule.", rules).length > 0);
    same("yearly guidance supports a one-year interval", R.audit(withAdvice("CTA in one year.", "splenic-artery"), "Splenic artery aneurysm.", rules), []);
    same("a negative finding does not produce a false side swap", imp("Right nodule. No left nodule.", "Nodule droit. Pas de nodule gauche."), []);
    same("ACR scale with no citation", imp("ACR TI-RADS TR4.", "TR4"), []);
    same("plain French singular check is read", read("@@IMPRESSION\n- Kyste.\nVérification : Vérifier le côté.").check, ["Vérifier le côté."]);
    [
      ["No follow-up advised.", "No follow-up MRI advised."],
      ["Pas de suivi.", "No follow-up biopsy."],
      ["No follow-up CT needed.", "No follow-up needed."],
      ["CT in 3 and 6 months.", "CT at 6 and 6 months."],
      ["Pas de suivi à 3 mois. À 6 mois TDM recommandée.", "No follow-up at 6 months. CT in 6 months."],
      ["Genou droit et épaule gauche.", "Right shoulder."],
      ["Masse rénale gauche. Kyste rénal droit.", "Right renal mass."],
      ["Densité ACR B.", "Density ACR C."],
      ["Lung nodule.", "PET-CT."],
      ["Cyst.", "No further MRI or CT required."],
      ["CT advised in 6 months.", "CT advised in 6 weeks."],
      ["Urgent surgical consultation recommended.", "Routine surgical consultation recommended."]
    ].forEach(([said, written]) => check("no silent change " + written, imp(written, said).length > 0));
    [
      ["Normal.", "MRI was not performed."], ["Normal.", "Prior surgical consultation."],
      ["Normal.", "No recommendations."], ["Normal.", "No prior follow-up available."],
      ["32-year-old.", "CT in a 32-year-old."],
      ["Aucun suivi.", "No dedicated follow-up is necessary."], ["Aucun suivi.", "No specific imaging follow-up is required."],
      ["CT chest nodule spiculated recommend PET-CT.", "PET-CT recommended."],
      ["Biopsie à 3 heures.", "Biopsy at 3 o'clock."],
      ["Genou droit et épaule gauche.", "Left shoulder and right knee."],
      ["Polype. Suivi non nécessaire.", "Polyp. No follow-up is required."]
    ].forEach(([said, written]) => same("scope of plan " + written, imp(written, said), []));
    [
      ["Kyste rénal complexe, une IRM serait souhaitable.", "Complex renal cyst. Further evaluation with MRI is recommended."],
      ["Masse suspecte, biopsie échoguidée recommandée.", "Suspicious mass. Ultrasound-guided biopsy is recommended."],
      ["Masse suspecte, biopsie sous scan recommandée.", "Suspicious mass. CT-guided biopsy is recommended."],
      ["Kyste simple sans besoin de suivi.", "Simple cyst. No follow-up is required."],
      ["Nodule, échographie de contrôle dans 1 an.", "Nodule. Follow-up ultrasound in 12 months is recommended."],
      ["Nodule, scan de contrôle dans 24 mois.", "Nodule. Follow-up CT in 2 years is recommended."]
    ].forEach(([said, written]) => same("same plan in other words " + written, imp(written, said), []));
    check("another biopsy guidance is flagged", imp("CT-guided biopsy is recommended.", "Biopsie échoguidée recommandée.").length > 0);
    check("one year is not one month", imp("Follow-up CT in 1 month is recommended.", "Scan de contrôle dans 1 an.").length > 0);
    ["Pneumocéphalie et comblement des cellules mastoïdiennes.", "Pneumocephalus with opacified mastoid air cells."]
      .forEach((s) => check("retrieve pneumocephalus " + s, matches(s).includes("pneumocephalus")));
    same("clock position is not a timed biopsy", imp("Mass at 3 o'clock.", "Ultrasound-guided biopsy of mass at 3 o'clock."), []);
    same("a rule age may still be used as a condition", R.audit(withAdvice("If over 50 years old, repeat radiography in 6 weeks.", "pneumonia"), "Pneumonia.", rules), []);
    same("French legacy labels without template ids", R.labels("fr", {}).impression, "CONCLUSION");
    check("a typographic dash can become a space between words", !!R.impressionParts(told(["Obtain PET CT."], [{ id: "practice", text: "Obtain PET-CT." }]))[0][0].added);
    check("a negative referral cannot become a positive one", imp("Surgery advised.", "No surgery necessary.").length > 0);
    check("no radiograph is different from obtaining one", imp("Radiograph advised.", "No radiograph required.").length > 0);
    check("annual scan in a finding is checked", R.audit(rep("Annual MRI."), "One year.", rules).length > 0);
    same("an imaging history is not a plan", imp("No imaging for comparison.", "No prior studies."), []);
    same("negative referral in translation", imp("No surgical consultation required.", "Consultation chirurgicale non nécessaire."), []);
    check("an invented exam cannot follow a negative one", imp("CT and MRI advised.", "No MRI needed. CT advised.").length > 0);
    check("an explicit referral must be kept", imp("Acute appendicitis.", "Appendicite. Avis chirurgical urgent.").length > 0);
    check("a new exam in a declared CT is flagged", R.audit(withAdvice("Obtain MRI and CT.", "gallbladder-polyp"), "Gallbladder polyp.", rules).length > 0);
    check("a changed side in an added exam is caught even with two sides", R.audit(withAdvice("Obtain MRI of the left hip."), "Épaule gauche et hanche droite.", rules).length > 0);
    ["No surgical clips.", "No surgical hardware.", "No biopsy clip.", "No surgical changes.", "No mammographic evidence of malignancy."]
      .forEach((s) => same("negated observation " + s, imp(s, "Normal."), []));
    same("a dictated density remains a density in translation", imp("Breast density ACR B.", "Densité mammaire B."), []);
    check("a changed density is flagged without ACR", imp("Breast density B.", "Densité mammaire C.").length > 0);
    check("a citation next to the density is flagged", imp("Breast density ACR B. According to ACR.", "Densité mammaire B." ).some((s) => /reference/.test(s)));
    const old = rep("Normal."); delete old.added;
    same("older reports still work", R.audit(old, "Normal.", rules), []);
    /* side window: naming the program */
    const S = root.RRWSide, open = [{ name: "Medifilm", process: "Medifilm" }, { name: "Google Chrome", process: "chrome" }, { name: "Remote Desktop Connection", process: "mstsc" }, { name: "Microsoft Word", process: "WINWORD" }];
    const named = (s) => S.matchApps(s, open).map((a) => a.process);
    [["MediFilm", "Medifilm"], ["medi film", "Medifilm"], ["Médifilm.", "Medifilm"], ["média film", "Medifilm"], ["chrome", "chrome"], ["Remote desktop", "mstsc"], ["word", "WINWORD"], ["j'utilise Medifilm", "Medifilm"]]
      .forEach(([s, want]) => same("names the program " + s, named(s)[0], want));
    same("no words lists every program", named("").length, 4);
    same("an unknown name finds nothing", named("PowerScribe"), []);

    /* side window: identifiers */
    const hide = (s) => S.hideIdentifiers(s);
    ["TREM 1234 5678", "TREM 6104 1212", "trem61541212", "514-555-0199", "(514) 555-0199", "DDN : 1961-04-12", "Né le 12 avril 1961", "née le 03/05/1970", "Date of birth: April 12, 1961",
      "Dossier : 123456", "No de dossier 445566", "MRN 00123456", "a.b@example.com", "Nom : Tremblay, Anne", "1234-567-890"].forEach((s) => {
      const h = hide("IRM du genou.\n" + s + "\nDéchirure de 9 mm.");
      check("hides " + s, h.hidden >= 1 && h.text.replace(/\s+/g, " ") === "IRM du genou. Déchirure de 9 mm.", JSON.stringify(h));
    });
    ["Comparé au scan du 12 mars 2025.", "Nodule de 1,8 x 2,3 cm, UH 45.", "L4-L5, T12-L1. Grade 3.", "Patient de 55 ans, fumeur 40 paquets-année.", "PSA 6.2 ng/mL le 03/05/2024.", "BI-RADS 4. ACR 2017.",
      "Implants 2019 2020 2021.", "Comparé aux IRM de mars 2024-2025.", "Comparé au dossier 2023.", "Scan de juin 2019 2020.", "Aorte 5000 mm2, 120-140 bpm.", "Dossier antérieur non disponible.", "Name of the exam unclear."].forEach((s) => same("keeps " + s, hide(s), { text: s, hidden: 0 }));

    /* side window: when to ask */
    ["ABCD 6104 1212", "abcd‑6154‑1212", "MARS61041212", "RAMQ : ABCD 61 04 12 12", "NAM: ABCD61041212",
      "1234567890AB", "1234567890", "1234 567 890 ab", "OHIP # 1234-567-890-AB", "4165550199", "+1 (613) 555-0199", "1-514-555-0199",
      "D.O.B.: 19700403", "DOB 03-MAR-70", "DDN 1er août 1970", "D.D.N. : 03 / 04 / 1970", "Date de naissance : 1970‑04‑03",
      "N° de dossier : AB-123456", "Dossier # 12 34 56", "MRN: A123456B", "Chart no. 034-567", "Accession #: 2025-123456"].forEach((s) => {
      const h = hide("CT chest.\n" + s + "\nNo mass.");
      check("removes " + s, h.hidden && h.text.replace(/\s+/g, " ") === "CT chest. No mass.", JSON.stringify(h));
    });
    same("a name label must not take the findings with it", hide("Nom : XYZ ; IRM normale.").text, "IRM normale.");
    same("a card must not take the next exam with it", hide("1234 567 890 CT chest.").text, "CT chest.");
    same("a record number before a measurement", hide("MRN 123456 9 mm nodule.").text, "9 mm nodule.");
    same("a record number before a comparison date", hide("Dossier 123456 2025-03-12.").text, "2025-03-12.");
    ["DOB 1980-JAN-02", "DN: 1970-03-05", "Date of birth: March 1st, 1960", "MRN: 2024", "OHIP 1234‑567‑890 AB", "1 (514) 555‑0199", "Né le 2 févr. 1960"].forEach((s) =>
      same("removes the complete identifier " + s, hide(s).text, ""));
    ["Comparé au dossier du 2019-09-30.", "Au dossier 2025-03-12.", "CT abdomen, dossier de 2024.", "Dossier clinique 2024."].forEach((s) =>
      same("keeps the comparison " + s, hide(s).text, s));
    ["SCAN 2023 2024.", "Comparison with June 2001 2021.", "Suivi au dossier 2020-2024.", "SCAN 2024-2025.",
      "Size 123 x 145 x 160 mm.", "ADC 1200 900 850.", "CT DI 123.456.7890 mGy.", "IRM du 12 mars 2024, 12 mm.",
      "Dossier clinique. Comparaison 2025-03-02.", "TDM 2024 123 456 mm.", "CT 123-145-160 mm.", "Lésion 10 x 12 x 14 mm."].forEach((s) =>
      same("preserves " + s, hide(s), { text: s, hidden: 0 }));
    const box = (text, key = "w1", state = "ok") => ({ state, key, text });
    const follow = (...steps) => { const k = S.createTracker(); steps.forEach(([at, seen]) => { if (typeof seen === "function") seen(k); else if (seen) k.see(seen, at); else k.tick(at); }); return k; };
    const words = "IRM du genou gauche. Déchirure.";
    same("an empty box is quiet", follow([0, box("")], [9000]).phase, "waiting");
    same("still dictating before the pause", follow([0, box("")], [1000, box(words)], [3000]).phase, "dictating");
    same("asks after the pause", follow([0, box("")], [1000, box(words)], [5000]).phase, "ready");
    same("a change restarts the pause", follow([0, box("")], [1000, box(words)], [4000, box(words + " Suite.")], [6000]).phase, "dictating");
    same("more words after asking wait again", follow([0, box("")], [1000, box(words)], [5000], [6000, box(words + " Suite.")]).phase, "dictating");
    same("a stray word is not a dictation", follow([0, box("")], [1000, box("Test")], [9000]).phase, "dictating");
    same("an old report that is only opened is not a dictation", follow([0, box(words)], [9000]).phase, "found");
    same("text added to an opened report is", follow([0, box(words)], [1000, box(words + " Addendum.")], [6000]).phase, "ready");
    same("another exam starts over", follow([0, box("")], [1000, box(words)], [5000], [5500, box("Autre rapport déjà signé.", "w2")], [9900]).phase, "found");
    same("a box that closes and opens starts over", follow([0, box("")], [1000, box(words)], [2000, box("", "w1", "disabled")], [3000, box(words)], [9000]).phase, "found");
    same("a program that stalls does not turn a dictation into an old report", follow([0, box("")], [1000, box(words)], [2000, box("", "w1", "hung")], [6000, box(words)], [10500]).phase, "ready");
    same("words added during a stall are dictation", follow([0, box("")], [1000, box("", "w1", "hung")], [6000, box(words)], [10500]).phase, "ready");
    same("another box after a stall starts over", follow([0, box("")], [1000, box("", "w1", "hung")], [6000, box(words, "w2")], [10500]).phase, "found");
    same("a closed box holds no text", follow([0, box(words)], [1000, box("", "", "missing")]).text, "");
    same("quiet after Not now", follow([0, box("")], [1000, box(words)], [5000], [5100, (k) => k.hush()], [9900]).phase, "waiting");
    same("deleting everything is quiet", follow([0, box("")], [1000, box(words)], [5000], [6000, box("")], [11000]).phase, "waiting");
    const report = "MRI\n\nFINDINGS:\n\nMeniscus: Tear.\n\nIMPRESSION:\n\nMeniscus tear.";
    same("the inserted report is not a dictation", follow([0, box("")], [1000, box(words)], [5000], [6000, (k) => k.put(report)], [6100, box(report)], [12000]).phase, "waiting");
    same("neither is a small correction to it", follow([0, box("")], [1000, box(words)], [6000, (k) => k.put(report)], [7000, box(report.replace("Meniscus tear.", "Meniscus tear, small."))], [12000]).phase, "waiting");
    same("a new dictation in the same box is", follow([0, box("")], [1000, box(words)], [6000, (k) => k.put(report)], [7000, box("")], [8000, box("Scan du thorax normal, sans nodule.")], [13000]).phase, "ready");
    same("copied text is ready at once", follow([0, box(words, "copy5")]).phase, "ready");
    same("the next copy is another dictation", follow([0, box(words, "copy5")], [10, (k) => k.hush()], [900, box("Scan du thorax normal.", "copy6")]).phase, "ready");
    same("an identical new dictation after clearing the box", follow([0, box(words)], [1, k => k.hush()], [2, box("")], [3, box(words)], [5000]).phase, "ready");
    same("clearing forgets even an identical inserted report", follow([0, box(words)], [1, k => k.put(report)], [2, box("")], [3, box(report)], [5000]).phase, "ready");
    same("a stall cannot finish a pause", follow([0, box("")], [1, box(words)], [2, box("", "w1", "hung")], [5000]).phase, "dictating");
    same("a correction belongs to the same dictation", S.related("IRM du genou gauche. Déchirure.", "IRM du genou droit. Déchirure complexe."), true);
    same("another exam does not", S.related("IRM du genou gauche. Déchirure.", "CT abdomen. No collections."), false);
    same("an emptied box does not", S.related("IRM du genou gauche.", ""), false);
    same("a corrected one-line report stays quiet", follow([0, box(words)], [1, k => k.put(words)], [2, box(words + "s")], [5000]).phase, "waiting");
    same("a shared heading cannot hide a new dictation", follow([0, box(words)], [1, k => k.put("CT\nNo acute findings.")], [2, box("CT\nNew opacity in the lung.")], [5000]).phase, "ready");
    same("a short complete dictation is enough", follow([0, box("")], [1, box("CXR normal.")], [5000]).phase, "ready");
    return { total, fails };
  }
  root.runTests = runTests;
  if (typeof module !== "undefined") module.exports = runTests;
})(typeof window !== "undefined" ? window : globalThis);
