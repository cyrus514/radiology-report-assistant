/* Finds the templates that best fit a dictation. Runs in the page; nothing is sent anywhere.
   Every template lists the concepts it needs (body part, disease, technique). Concepts are found in
   English or French words, then templates are scored on concepts present, concepts missing and modality. */
(function (root) {
  "use strict";

  const stripAccents = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const squash = (s) => " " + stripAccents(String(s).toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim() + " ";

  /* Phrases that would otherwise be mistaken for something else. Order matters. */
  const MERGE = [
    [/ gall bladder/g, " gallbladder"],
    [/ vesicule(s?) biliaire/g, " gallbladder"],
    [/ moelle osseuse/g, " marrow"],
    [/ au sein d(e|u|es) /g, " within "],
    [/ herni(e|es|ation|ations) (discales?|foraminales?|extra foraminales?|paracentrales?|medianes?|paramedianes?|disks?|discs?)/g, " disc discherniation"],
    [/ (disc|disk) herniations?/g, " disc discherniation"],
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
    [/ (spin|gradient|turbo|fast) echos?/g, " mrsequence"],
    [/ echos? (de )?(spin|gradient|planar)/g, " mrsequence"],
    [/ (bone|thyroid|gallium|hida|renal|gastric emptying|parathyroid|meckel|octreotide|mibg|muga|v q|vq|lung|white cell|wbc|hepatobiliary|brain death|dat|gi bleeding) scan /g, " $1 scan scintigraphy "]
  ];

  function normalize(text) {
    let t = String(text || "").normalize("NFC").toLowerCase();
    // « côté » is a side, « côte » is a rib: tell them apart before the accents go.
    t = t.replace(/côtés?(?!\p{L})/gu, " side ").replace(/côtes?(?!\p{L})/gu, " ribword ");
    t = squash(t);
    MERGE.forEach(([re, rep]) => { t = t.replace(re, rep); });
    return t.replace(/ {2,}/g, " ");
  }

  /* ---------- modality ---------- */
  const STRONG = {
    MR: / (irm|irms|mri|mra|mrcp|mre|mrv|cprm|resonance magnetique|magnetic resonance|entero irm|enteroirm|cholangio irm|arthro irm|uro irm|angio irm|bili irm|mr (angio|arthro|venogra|entero|elasto|spectro|uro|defeco|neurogra)[a-z]*) /g,
    CT: / (ct|cta|ctv|cbct|tdm|tdms|scan|scanner|angioscan|tomodensitometrie|tomodensitometry|tacodensitometrie|coroscanner|computed tomography|uroscan) /g,
    US: / (echographie|echographies|echo|ultrasound|ultrason|ultrasons|ultrasonography|sonography|sonogram|us|doppler|duplex) /g,
    XR: / (radiographie|radiographies|radiograph|radiographs|radiography|rayon x|rayons x|x ray|x rays|xray|xrays|rx|xr|cxr|kub|plain films?|panorex) /g,
    MG: / (mammographie|mammographies|mammogram|mammograms|mammography|mammo|tomosynthese|tomosynthesis|galactographie|ductogram|angiomammographie|cesm) /g,
    NM: / (scintigraphie|scintigraphies|scintigraphy|pet|petct|tep|spect|datscan|muga|renogram|rénogramme|lymphoscintigraphy|sestamibi|dotatate|psma|hida|mibg) /g,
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

  /* Where the exam is named: the exam field, the opening words, and around any later exam name. */
  function readContext(text, exam) {
    const t = normalize(text), e = normalize(exam);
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
    /* Words such as "biopsie" or "infiltration" mean a procedure only when they name the exam, not once
       another exam has been named: "IRM de la prostate. Biopsie antérieure négative" is an MRI. */
    const name = e.trim() ? e : open;
    const act = / (biops|drainage|ponction|cytoponction|fine needle|aspiration of|embolis|emboliz|infiltration|barbotage|angioplast|insertion|placement|mise en place|removal|retrait|thoracent|paracent|nephrostom|gastrostom|vertebropl|kyphopl|thrombectom|thrombolys|sclerother|cholecystostom|ablation|localization|reperage|injection|picc)/.exec(name);
    const firstExam = Math.min(...Object.keys(STRONG).map((m) => { const i = matchesAll(STRONG[m], name)[0]; return i === undefined ? Infinity : i; }));
    const guided = / (guided|guidee?s?|sous (echo|echographie|scan|tdm|irm|fluoroscopie))/.test(name);
    const procedure = (!!act && (act.index < firstExam || guided))
      || / (consent|consentement|lidocaine|xylocaine|local anesthe|anesthesie locale|moderate sedation|sous anesthesie|time out)/.test(e + t);
    return { t: e + t, zone, mods, guessed, procedure };
  }

  /* ---------- engine ---------- */
  function createMatcher(templates, concepts) {
    const dict = {};
    concepts.forEach((c) => {
      dict[c.n] = c.a.map((raw) => { const whole = raw.endsWith("!"); const w = squash(whole ? raw.slice(0, -1) : raw).trimEnd(); return whole ? w + " " : w; });
    });
    const missing = new Set();
    const list = templates.map((t) => {
      const need = t.need.split("/").map((alt) => alt.trim().split(/\s+/).filter(Boolean)).filter((a) => a.length);
      const hint = t.hint.split(/\s+/).filter(Boolean);
      need.flat().concat(hint).forEach((c) => { if (!dict[c]) missing.add(c); });
      return { t, need, hint };
    });
    const uses = {};
    list.forEach(({ need }) => new Set(need.flat()).forEach((c) => { uses[c] = (uses[c] || 0) + 1; }));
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
      const scored = [];
      list.forEach(({ t, need, hint }, order) => {
        let best = null;
        need.forEach((alt) => {
          let s = 0, hit = 0, named = 0;
          alt.forEach((c) => { const f = find(c); if (f === 2) { s += weight(c) + 6; hit++; named++; } else if (f === 1) { s += weight(c) * 0.6; hit++; } else s -= 12; });
          if (hit && (!best || s > best.s)) best = { s, full: hit === alt.length, named };
        });
        if (!best) return;
        let s = best.s + Math.min(8, hint.reduce((n, c) => n + (find(c) === 2 ? 2 : find(c) === 1 ? 1.5 : 0), 0));
        let sameMod = null;
        if (t.m === "IR") { sameMod = ctx.procedure; s += ctx.procedure ? 17 : -45; }
        else if (t.m === "OT") sameMod = null;
        else if (ctx.mods.size) { sameMod = ctx.mods.has(t.m); s += sameMod ? 15 : ctx.guessed ? -6 : -13; }
        scored.push({ template: t, score: Math.round(s * 10) / 10, full: best.full, named: best.named > 0, sameMod, order });
      });
      scored.sort((a, b) => b.score - a.score || a.order - b.order);
      const top = scored[0];
      const limit = opt.limit || 6;
      const floor = top ? Math.max(4, top.score * 0.5) : 0;
      const hits = scored.filter((s) => s.score >= floor).slice(0, limit);
      const sure = !!(hits.length && hits[0].full && hits[0].sameMod !== false && hits[0].score >= 12);
      return { hits, sure, modalities: [...ctx.mods] };
    }
    return { match, missing: [...missing] };
  }

  root.RRWMatcher = { createMatcher, normalize };
})(typeof window !== "undefined" ? window : globalThis);
