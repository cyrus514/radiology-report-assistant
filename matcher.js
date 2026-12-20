/* Finds the templates that best fit a dictation. Runs in the page; nothing is sent anywhere.
   Every template lists the concepts it needs (body part, disease, technique). Concepts are found in
   English or French words, then templates are scored on concepts present, concepts missing and modality. */
(function (root) {
  "use strict";

  const fold = (root.RRWText || (typeof require !== "undefined" && (require("./text.js"), root.RRWText))).fold;
  /* Words separated by single spaces. The end of a sentence stays as " . ", so that a phrase or a
     comparison never runs on into the next sentence. */
  const squash = (s) => (" " + fold(s).replace(/[.!?;]+(?=\s|$)|[\r\n]+/g, " \u0001 ").replace(/[^a-z0-9\u0001]+/g, " ") + " ").replace(/\u0001/g, ".").replace(/(?: \.)+(?= )/g, " .").replace(/ {2,}/g, " ");
  const words = (s) => fold(s).replace(/[^a-z0-9]+/g, " ").trim();
  /* Phrases that would otherwise be mistaken for something else. Order matters. */
  const MERGE = [
    [/ (?:de face|face et (?:de )?profil)(?= |$)/g, " frontalview"],
    [/ gallbladder stones?| (?:calculs?|lithiases?) (?:vesiculaires?|biliaires?)| (?:bile duct|biliary) stones?/g, " gallbladder gallstone"],
    [/ gall bladder/g, " gallbladder"],
    [/ vesicule(s?) biliaire/g, " gallbladder"],
    [/ moelle osseuse/g, " marrow"],
    [/ au sein (de|du|des|d)( un| une)? /g, " within "],
    [/ infiltrations? (graisseuse|adipeuse|lipomateuse|oedemateuse|tumorale|inflammatoire|hemorragique|perineurale|leptomeningee)s?/g, " tissuechange"],
    [/ infiltrations? (de la|du|des|of the|of) (graisse|gras|fat|tissus? (adipeux|graisseux|sous cutanes?)|mesentere|moelle|marrow)/g, " tissuechange"],
    [/ (fatty|fat|edematous|oedematous|tumou?r|tumou?ral|marrow|perineural|leptomeningeal|hemorrhagic) infiltrations?/g, " tissuechange"],
    [/ herni(e|es|ation|ations) (discales?|foraminales?|extra foraminales?|paracentrales?|medianes?|paramedianes?|disks?|discs?)/g, " disc discherniation"],
    [/ (disc|disk) herniations?/g, " disc discherniation"],
    [/ (hiatal|hiatus|paraesophageal) hernias?| hernies? (hiatales?|paraoesophagiennes?)/g, " hiatus"],
    [/ herniated (disc|disk)s?/g, " disc discherniation"],
    [/ (femoral heads?|heads? of the femur) /g, " xheadfem "],
    [/ (humeral|radial|pancreatic|metatarsal|metacarpal|fibular|caudate|medial|lateral|long|short|indirect|reflected|muscle|talar) heads? /g, " $1 xhead "],
    [/ heads? of /g, " xhead of "],
    [/ (femoral|humeral|radial|pedicle|bladder|surgical|talar|scapular|pancreatic|uterine|glenoid|aneurysm|anatomic) necks? /g, " $1 xneck "],
    [/ necks? of /g, " xneck of "],
    [/ neck pain/g, " neckpain cervical spine"],
    [/ (supra|infra|sub|sus|sous) ?(spinatus|scapularis|epineux|scapulaire|scapulaires)/g, " rotatorcuffword"],
    [/ (petit rond|teres minor|rotator cuff|coiffe des rotateurs|coiffe)/g, " rotatorcuffword"],
    [/ (left|right) ventricles? /g, " cardiacventricle "],
    [/ ventricules? (gauche|droit)/g, " cardiacventricle"],
    [/ zones? (de )?transition(nelle)?/g, " transitionzone"],
    [/ transition(al)? zone/g, " transitionzone"],
    [/ muscles jumeaux/g, " gastrocnemius"],
    [/ jumeaux? (interne|externe|medial|lateral)/g, " gastrocnemius"],
    [/ face (post|ant|int|ext|med|lat|sup|inf|prof|art|dors|plant|palm|ventr|burs)/g, " surfaceword $1"],
    [/ (injection|injecte)( de| d| of| with| iv| intraveineuse)* (gadolinium|gado|contrast[a-z]*|produit|iode)/g, " contrastword"],
    [/ (gadolinium|contrast[a-z]*) injection/g, " contrastword"],
    [/ (mesenteric|bowel|intestinal|limb|leg|foot|myocardial|cardiac) ischa?emia/g, " $1 lowflow"],
    [/ ischemie (mesenterique|intestinale|myocardique|cardiaque|critique|aigue? de|des? membres?|du membre)/g, " lowflow $1"],
    [/ (spin|gradient|turbo|fast) echos?/g, " mrsequence"],
    [/ echos? (de )?(spin|gradient|planar)/g, " mrsequence"],
    [/ (bone|thyroid|gallium|hida|renal|gastric emptying|parathyroid|meckel|octreotide|mibg|muga|v q|vq|lung|white cell|wbc|hepatobiliary|brain death|dat|gi bleeding|cortical|salivary gland|perfusion|milk|sentinel node|csf|pyp|liver spleen|blood pool|radioiodine|leu[ck]ocyte|white blood cell) scan /g, " $1 scan scintigraphy "]
  ];

  function normalize(text) {
    let t = String(text || "").normalize("NFC");
    t = t.replace(/\bMr\.? (?=[A-Z][a-z]+\b)/g, "Mister ");
    // « côté » is a side, « côte » is a rib: tell them apart before the accents go.
    t = t.replace(/côtés?(?!\p{L})/giu, " side ").replace(/côtes?(?!\p{L})/giu, " ribword ");
    // ARM is a French MR angiogram and FAST a trauma ultrasound, unless they are an arm or a fast sequence.
    t = t.replace(/\barm(?=\s+(?:c[ée]r[ée]b|cervic|de\b|des\b|du\b|d['’]|r[ée]nal|intracr|carot))/gi, "angio irm").replace(/\bFAST\b(?!\s*(?:spin|field|imag|T1|T2|low))/g, "efast");
    // "US" is ultrasound. "us" in small letters is, too, but only where the exam is named ("us abdomen"), not in "call us".
    t = squash(t.replace(/\bUS\b/g, "ultrasound")).replace(/(^| \.)((?: [a-z0-9]+){0,1}) us(?= )/g, "$1$2 ultrasound").replace(/ us(?= )/g, " ");
    MERGE.forEach(([re, rep]) => { t = t.replace(re, rep); });
    return t.replace(/ {2,}/g, " ");
  }
  /* ---------- modality ---------- */
  const STRONG = {
    MR: / (irm|irms|mri|mr|mra|mrcp|mre|mrv|cprm|resonance magnetique|magnetic resonance|entero irm|enteroirm|cholangio irm|arthro irm|uro irm|angio irm|bili irm|mr (angio|arthro|venogra|entero|elasto|spectro|uro|defeco|neurogra)[a-z]*) /g,
    CT: / (ct|cta|ctpa|ctv|angioscanner|angiotdm|cbct|tdm|tdms|scan|scanner|angioscan|tomodensitometrie|tomodensitometry|tacodensitometrie|coroscanner|computed tomography|uroscan) /g,
    US: / (echographie|echographies|echo|ultrasound|ultrason|ultrasons|ultrasonography|sonography|sonogram|us|doppler|duplex) /g,
    XR: / (radiographie|radiographies|radiograph|radiographs|radiography|rayon x|rayons x|x ray|x rays|xray|xrays|rx|xr|cxr|(?<!ct )kub|plain films?|panorex) /g,
    MG: / (mammographie|mammographies|mammogram|mammograms|mammography|mammo|tomosynthese|tomosynthesis|galactographie|ductogram|angiomammographie|cesm) /g,
    NM: / (radionuclide|radionucleides?|isotopique|scintigraphie|scintigraphies|scintigraphy|pet|petct|tep|spect|datscan|muga|renogramm?e?|lymphoscintigraphy|sestamibi|dotatate|psma|hida|mibg) /g,
    FL: / (fluoroscopy|fluoroscopie|radioscopie|barium|barytee?|lavement|enema|esophagram|esophagogram|oesophagogramme|transit|upper gi|ugi|cystogram|vcug|hysterosalpingogram|hysterosalpingographie|hsg|sniff test|nephrostogram|urethrogram|ercp|cpre|sialogram) /g,
    DX: / (dxa|dexa|osteodensitometrie|bone densitometry|bone density) /g
  };
  const WEAK = {
    MR: [" hypersignal", " hyposignal", " t1 ", " t2 ", " stir ", " flair ", " signal", " rehauss", " hyperintens", " hypointens", " adc "],
    US: [" hypoechog", " hyperechog", " isoechog", " anechog", " echogen", " echotext", " echostruct", " posterior shadow", " cone d ombre", " compressib"],
    CT: [" hypodens", " hyperdens", " uh ", " hu ", " hounsfield", " attenuation", " verre depoli", " ground glass", " hypoattenuat"],
    XR: [" interligne", " cardiothorac", " silhouette", " culs de sac", " costophren", " lucency", " radioclar", " appuis"],
    NM: [" hyperfixation", " captation", " suv ", " radiotracer", " uptake"],
    MG: [" microcalcif", " bi rads", " birads", " asymmetr", " fibroglandul"]
  };
  const COMPARING = / (compar\w*|prior|previous|precedent\w*|anterieur\w*|correl\w*|recommend\w*|recommand\w*|suggest\w*|suggere\w*|complement\w*) [a-z0-9 ]{0,30}$/;

  function matchesAll(re, t) {
    const out = []; let m; re.lastIndex = 0;
    while ((m = re.exec(t))) { out.push(m.index); re.lastIndex = m.index + m[0].length - 1; }
    return out;
  }

  /* Words that name a procedure when they name the exam. The second list also names findings or
     ordinary exams, so it counts only when no other kind of exam was named. */
  const ACT = / (biops|drainage|ponction|cytoponction|fine needle|aspiration|embolisat|emboliz|chemoemboliz|chimioembol|infiltration|barbotage|angioplast|arteriogra|insertion|placement|mise en place|pose d|removal|retrait|thoracent|thoracocent|paracent|nephrostom|gastrostom|vertebropl|kyphopl|cyphopl|thrombectom|thrombolys|sclerother|cholecystostom|ablation|localization|reperage|injection|picc|nerve block|bloc nerveux|neurolys)[a-z]*/g;
  const ACT_ALONE = / (angiogra|fistulogra|lymphangiogra|cholangiogra|tips |treatment|traitement|creation|revision|chest tube|drain thoracique|intervention|procedure)/;
  const NOT_NOW = / (status post|post|apres|after|avant|before|prior|previous|precedente?|ancienne?|history of|antecedents? de?|atcd|depuis|since|recommand\w*|recommend\w*|suggest\w*|suggere\w*|consider|envisager|proposee?|planned|prevue) (une? |a |an |la |le |de |d |the )?$/;
  const NOT_NOW_AFTER = /^ ?(anterieure?s?|precedente?s?|recommand\w*|recommend\w*|suggere\w*|suggest\w*|negative?s?|positive?s?|proven|prouvee?|proposee?|prevue|planned|a envisager|a prevoir|is recommended|est recommandee?|should)/;
  function namesProcedure(name, firstExam) {
    let m; ACT.lastIndex = 0;
    while ((m = ACT.exec(name))) {
      const before = name.slice(Math.max(0, m.index - 40), m.index + 1), after = name.slice(m.index + m[0].length, m.index + m[0].length + 30);
      if (NOT_NOW.test(before) || NOT_NOW_AFTER.test(after)) continue;
      if (m.index < firstExam) return true;
      // "Échographie de l'épaule avec infiltration", "CT-guided biopsy"
      if (/ (avec|et|with|and|plus|pour|for|guided|guidee?s?|echoguidee?s?|scanoguidee?s?) (une? |a |an |la )?$| guided ([a-z]+ ){0,2}$/.test(before) || /^ (echo|scan|scano|radio)?(guided|guidee?s?) |^ [a-z ]{0,40}(guided|guidee?s?|sous (echo|echographie|scan|tdm|irm|fluoroscopie)) /.test(after + " ")) return true;
    }
    return (firstExam === Infinity && ACT_ALONE.test(name)) || / (guided (procedure|intervention)|(procedure|intervention) (guidee?|sous) )/.test(name);
  }

  // Comparisons and future exams must not supply concepts either (e.g. a
  // mammogram mentioned only as a comparison for a breast ultrasound).
  function currentText(t) {
    const exam = "(?:pet scan|tep scan|pet ct|tep tdm|pet|tep|ct|cta|ctv|ctpa|tdm|irm|mri|mr|mra|mrv|ultrasound|us|echographie|echo|mammogra\\w*|x ray|radiogra\\w*|scan|scanner)";
    const earlier = new RegExp(" (?:compar\\w*|prior|previous|precedent\\w*) (?:[a-z0-9]+ ){0,5}?" + exam + "(?= )[^.]*", "g");
    const later = new RegExp(" (?:" + exam + "|follow up|suivi|controle) (?:du sein |mammaire |complementaire |de controle )?(?:is |est )?(?:anterieure?|precedente?|advised|recommended|recommandee?|suggested|suggeree?)(?= )", "g");
    return t.replace(earlier, " . ").replace(later, " .")
      .replace(/ (?:recommend|recommande|suggest|suggere|recommendation) [^.]+/g, " . ");
  }

  /* Where the exam is named: the exam field, the opening words, and around any later exam name. */
  function readContext(text, exam) {
    const raw = String(text || "");
    // A comma can end a comparison, but keep it within a compound exam
    // title such as "CT chest, abdomen and pelvis".
    const current = (s) => currentText(normalize(s.replace(/(\b(?:compar\w*|prior|previous|pr[ée]c[ée]dent\w*)\b[^.,;\n]*),\s*/gi, "$1. ")));
    const t = current(raw), e = current(exam);
    const spots = [];
    Object.keys(STRONG).forEach((m) => matchesAll(STRONG[m], t).forEach((i) => {
      if (!COMPARING.test(t.slice(Math.max(0, i - 45), i + 1))) spots.push({ m, i });
    }));
    const open = t.slice(0, 95).replace(/\S*$/, " ");
    let zone = e + open;
    spots.forEach(({ i }) => { if (i > 40) zone += t.slice(Math.max(0, i - 25), i + 75).replace(/^\S*/, "").replace(/\S*$/, " "); });
    const mods = new Set();
    Object.keys(STRONG).forEach((m) => { if (matchesAll(STRONG[m], e).length) mods.add(m); });
    if (!mods.size) spots.filter((s) => s.i < 95).forEach((s) => mods.add(s.m));
    if (!mods.size) spots.forEach((s) => mods.add(s.m));
    let guessed = false;
    if (!mods.size) {
      let best = null, n = 0;
      Object.keys(WEAK).forEach((m) => { const c = WEAK[m].filter((w) => t.includes(w)).length; if (c > n) { n = c; best = m; } });
      if (best) { mods.add(best); guessed = true; }
    }
    // PET-CT and ultrasound-guided mammography style names should not count as a plain CT.
    if (mods.has("NM")) mods.delete("CT");
    const name = e.trim() ? e : open;
    const firstExam = Math.min(...Object.keys(STRONG).map((m) => { const i = matchesAll(STRONG[m], name)[0]; return i === undefined ? Infinity : i; }));
    const procedure = namesProcedure(name, firstExam)
      || / (consent|consentement|lidocaine|xylocaine|local anesthe|anesthesie locale|moderate sedation|sous anesthesie|time out)/.test(e + t);    // The sentence that names the exam: the exam field, or the first sentence with an exam word in it.
    const sentences = t.split(" . "), titled = sentences.find((s) => Object.keys(STRONG).some((m) => matchesAll(STRONG[m], s.endsWith(" ") ? " " + s.trimStart() : " " + s.trimStart() + " ").length));
    const title = e.trim() ? e : " " + (titled || sentences[0]).trim() + " ";
    // A negated or normal finding is weak evidence for a dedicated exam.
    const clauses = /,\s/.test(raw) ? currentText(normalize(raw.replace(/,(?=\s)/g, "."))) : t;
    const positive = e + clauses.replace(/ (?:no|negative for|without evidence of|sans signes? d|sans signes? de|pas de|pas d|aucune?|absence de|absence d|normal|chronic|prior|previous) [^.]+/g, " ")
      .replace(/ (?:appendix|appendice) normale? | ischemi\w* chronique\w* /g, " ");
    return { t: e + t, zone, title, positive, mods, guessed, procedure };
  }

  /* ---------- engine ---------- */
  // Incidental anatomy in findings should not displace the named body part.
  // A specific positive diagnosis can still call for a dedicated template.
  const ANATOMY = /^(brain|neck|chest|abdomen|pelvis|femalepelvis|liver|kidney|bladder|orbit|sinus|ear|hip|knee|foot|ankle|elbow|wrist|shoulder|hand|ribs|gallbladder|pancreas|adrenal|heart|coronary|breast|axilla|thyroid|leg|humerus|forearm|femur|cspine|tspine|lspine|spine)$/;
  const FILLER = /^(de|du|des|la|le|les|un|une|et|ou|of|the|and|or|for|with|avec|pour|to|in|en|au|aux|sur|par|not|hors|general|xray|ray|ct|mri|mr|ultrasound|irm|tdm|echographie|radiographie|mammogram|mammographie|scintigraphie|scan|report|rapport|imaging|imagerie|complete)$/;
  function createMatcher(templates, concepts) {
    const dict = {};
    concepts.forEach((c) => {
      dict[c.n] = c.a.map((raw) => { const whole = raw.endsWith("!"); const w = " " + words(whole ? raw.slice(0, -1) : raw); return whole ? w + " " : w; });
    });
    const missing = new Set();
    const list = templates.map((t) => {
      const need = t.need.split("/").map((alt) => alt.trim().split(/\s+/).filter(Boolean)).filter((a) => a.length);
      const hint = t.hint.split(/\s+/).filter(Boolean);
      need.flat().concat(hint).forEach((c) => { if (!dict[c]) missing.add(c); });
      // The template's own names count as a match too, when all their words are there.
      const names = [t.en, t.fr].map((n) => [...new Set(normalize(n.replace(/\([^)]*\)/g, " ")).trim().split(" "))].filter((w) => w.length > 1 && !FILLER.test(w)).map((w) => " " + w.replace(/(?<=\w{3})(s|x|e|es)$/, ""))).filter((n) => n.length > 1);
      return { t, need, hint, names };
    });
    const uses = {};
    list.forEach(({ need }) => new Set(need.flat()).forEach((c) => { uses[c] = (uses[c] || 0) + 1; }));
    const rare = {}; // named by at most two templates, whether needed or only helpful
    list.forEach(({ need, hint }) => new Set(need.flat().concat(hint)).forEach((c) => { rare[c] = (rare[c] || 0) + 1; }));
    const weight = (c) => (uses[c] <= 3 ? 14 : uses[c] <= 9 ? 12 : 10);

    function match(text, options) {
      const opt = options || {}, ctx = readContext(text, opt.exam || "");
      const memo = {};
      const find = (c) => {
        if (memo[c] === undefined) {
          const alts = dict[c] || [];
          memo[c] = alts.some((a) => ctx.zone.includes(a)) ? 2 : alts.some((a) => ctx.t.includes(a)) ? 1 : 0;
        }
        return memo[c];
      };
      const otherExam = (t) => t.m !== "IR" && t.m !== "OT" && ctx.mods.size > 0 && !ctx.mods.has(t.m);
      const inTitle = (c) => (dict[c] || []).some((a) => ctx.title.includes(a) && ctx.positive.includes(a));
      const hasRegion = Object.keys(dict).some((c) => ANATOMY.test(c) && inTitle(c));
      const supported = (c) => (dict[c] || []).some((a) => ctx.positive.includes(a));
      const scored = [];
      list.forEach(({ t, need, hint, names }, order) => {
        let best = null;
        need.forEach((alt) => {
          let s = 0, hit = 0, named = 0;
          alt.forEach((c) => { const f = find(c); if (f === 2) { s += weight(c) + 6; hit++; named++; } else if (f === 1) { s += weight(c) * 0.6; hit++; } else s -= 12; });
          if (hit === alt.length) {
            if (alt.some((c) => c !== "prosthesis" && !supported(c) && !(c === "pe" && inTitle("ctaword")))) s -= 24;
            if (hasRegion && alt.every((c) => (ANATOMY.test(c) || c === "fracture") && !inTitle(c))) s -= 10;
          }
          // A rare concept in the exam name itself settles it: "MIBG scan", "Mammogram with implants".
          if (hit === alt.length && !otherExam(t) && alt.some((c) => rare[c] <= 2 && inTitle(c))) s += 17;
          if (hit && (!best || s > best.s)) best = { s, full: hit === alt.length, named };
        });
        names.forEach((n) => { const s = 8 + 10 * n.length; if ((!best || s > best.s) && n.every((w) => ctx.title.includes(w))) best = { s, full: true, named: n.length }; });
        if (!best) return;
        let s = best.s + Math.min(8, hint.reduce((n, c) => n + (find(c) === 2 ? 2 : find(c) === 1 ? 1.5 : 0), 0));
        let sameMod = null;
        if (t.m === "IR" && (ctx.procedure || ctx.mods.size)) { sameMod = ctx.procedure; s += ctx.procedure ? 17 : ctx.guessed ? -6 : -45; }
        else if (t.m === "OT") sameMod = null;
        else if (ctx.mods.size) { sameMod = ctx.mods.has(t.m); s += sameMod ? 15 : ctx.guessed ? -6 : -13; }
        else if (t.m === "CT" || t.m === "MR") s -= 2; // these are almost always named, so prefer the plain exam
        scored.push({ template: t, score: Math.round(s * 10) / 10, full: best.full, named: best.named > 0, sameMod, order });
      });
      scored.sort((a, b) => b.score - a.score || a.order - b.order);
      const top = scored[0];
      const limit = opt.limit || 6;
      const floor = top ? Math.max(4, top.score * 0.5) : 0;
      // Templates that fit only in part are useful for blending, but not when one fits completely.
      const complete = !!top && top.full && top.sameMod !== false;
      const hits = scored.filter((s) => s.score >= floor && (s.full || !complete)).slice(0, limit);
      const sure = !!(hits.length && hits[0].full && hits[0].sameMod !== false && hits[0].score >= 12);
      return { hits, sure, modalities: [...ctx.mods] };
    }
    return { match, missing: [...missing] };
  }

  root.RRWMatcher = { createMatcher, normalize };
})(typeof window !== "undefined" ? window : globalThis);
