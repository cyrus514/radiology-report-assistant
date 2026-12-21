(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const M = window.RRWMatcher, R = window.RRWReport;
  const TEXT = ["exam", "indication", "comparison", "technique", "findings", "impression"];
  const F = {}; TEXT.concat("style", "normals", "language", "template", "spoken", "recommendations").forEach((k) => { F[k] = $(k); });
  const statusEl = $("status"), chip = $("chip"), basisEl = $("basis"), flagsEl = $("flags"), reportEl = $("report"), basicNote = $("basic-note"), questionsEl = $("questions");
  const MODALITY = { XR: "X-ray", CT: "CT", MR: "MRI", US: "Ultrasound", MG: "Mammography", FL: "Fluoroscopy", NM: "Nuclear medicine and PET", IR: "Procedures", DX: "Bone density", OT: "General" };
  const LEVEL = { 1: "RSNA", 2: "Published standard", 3: "Own checklist" };

  let templates = [], byId = {}, sources = {}, rules = [], matcher = null, libraryReady = null;
  /* What is on the right-hand side. Kept as plain data so it can be restored after an update. */
  let view = { mode: "empty", reports: [], questions: [], language: "en", flags: [], from: "" };

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function link(source) { const a = el("a", null, source.label); a.href = source.url; a.target = "_blank"; a.rel = "noopener"; return a; }
  let statusHome = statusEl.parentNode, side = false;
  function setStatus(t, err, mic) {
    if (mic && mic.field === $("reply") && questionsEl.hidden) mic = null;
    const home = mic ? mic.field.parentNode : statusHome;
    if (statusEl.parentNode !== home) home.append(statusEl);
    statusEl.textContent = t || ""; statusEl.className = "status" + (err ? " err" : "");
  }

  const EXAMPLE_INPUT = {
    findings: "Scan thoracique avec contraste. Comparé au scan de mars 2025. Fumeur, toux depuis 6 semaines. Nodule spiculé du lobe supérieur droit de 1,8 cm, nouveau. Emphysème centrolobulaire léger des lobes supérieurs. Petit épanchement pleural droit. Pas d'adénopathie. Coeur de taille normale, pas d'épanchement péricardique. Ancienne fracture-tassement de T7 inchangée. Conclusion, nodule suspect du lobe supérieur droit, TEP scan recommandé.",
    style: "standard", language: "en", normals: false
  };
  const EXAMPLE_REPORT = {
    title: "CT of the chest with contrast", indication: "Smoker with a cough for 6 weeks.", comparison: "CT of the chest, March 2025.", technique: "",
    findings: [
      { heading: "Lungs and airways", text: "There is a new 1.8 cm spiculated nodule in the right upper lobe. Mild centrilobular emphysema is present in the upper lobes." },
      { heading: "Pleura", text: "Small right pleural effusion." },
      { heading: "Heart and pericardium", text: "The heart is normal in size. No pericardial effusion." },
      { heading: "Mediastinum and hila", text: "No lymphadenopathy." },
      { heading: "Bones", text: "Old compression fracture of T7, unchanged." }
    ],
    impression: ["New 1.8 cm spiculated right upper lobe nodule, suspicious. PET-CT is recommended."],
    check: [], uses: ["ct-chest"], fit: "match", why: "Contrast-enhanced chest CT."
  };

  /* ---------- report panel ---------- */
  function impressionItem(tag, parts) {
    const node = el(tag);
    parts.forEach((s, i) => {
      if (i) node.append(document.createTextNode(" "));
      node.append(s.added ? el("span", "added", s.text) : document.createTextNode(s.text));
    });
    return node;
  }
  function renderReport(r) {
    const lang = R.languageOf(r, view.language), L = R.labels(lang, r), colon = lang === "fr" ? " :" : ":";
    const box = el("div", "one"); box.lang = lang;
    if (r.title) box.append(el("h3", null, r.title.toUpperCase()));
    ["indication", "comparison", "technique"].forEach((k) => {
      if (!r[k]) return;
      const p = el("p", "kv"); p.append(el("span", "sec-title", L[k] + colon), document.createTextNode(r[k])); box.append(p);
    });
    if (r.findings.length) {
      const b = el("div", "block"); b.append(el("span", "sec-title", L.findings + colon));
      r.findings.forEach((f) => { const p = el("p", "finding"); if (f.heading) p.append(el("b", null, f.heading + colon + " ")); p.append(document.createTextNode(f.text)); b.append(p); });
      box.append(b);
    }
    if (r.impression.length) {
      const b = el("div", "block"); b.append(el("span", "sec-title", L.impression + colon));
      const items = R.impressionParts(r);
      if (items.length === 1) b.append(impressionItem("p", items[0]));
      else { const ul = el("ul"); items.forEach((i) => ul.append(impressionItem("li", i))); b.append(ul); }
      box.append(b);
    }
    return box;
  }

  function ruleLinks(rule) {
    const row = el("div", "links");
    const basis = { G: "from the full guideline", S: "from a summary of the guideline or publication", P: "usual practice" };
    row.append(el("span", "hint", rule ? basis[rule.b] : "Unknown rule"));
    if (rule && rule.ref) rule.ref.forEach((k) => { if (sources[k]) row.append(link(sources[k])); });
    return row;
  }
  function reportFlags(reports, said, other = [], off = false, talk = []) {
    const flags = other.slice();
    if (off && reports.some((r) => r.added && r.added.length)) flags.push("Recommendations were turned off. Review the added sentences.");
    flags.push(...R.audit(reports, said, rules, talk.map((t) => t.reply).join("\n")));
    reports.forEach((r) => flags.push(...(r.check || [])));
    return [...new Set(flags)];
  }
  function removeAddition(r, a) {
    if (ctl || view.mode !== "claude") return;
    r.impression = R.impressionParts(r).map((line) => line.filter((s) => s.added !== a).map((s) => s.text).join(" ")).filter(Boolean);
    r.added = r.added.filter((item) => item !== a);
    if (view.said != null) view.flags = reportFlags(view.reports, view.said, view.other, view.off, view.talk);
    show(view);
  }
  function renderBasis() {
    basisEl.replaceChildren();
    const list = $("added-list");
    list.replaceChildren(); $("added").hidden = true;
    if (view.mode !== "claude" && view.mode !== "example") return;
    view.reports.forEach((r) => {
      const parts = R.impressionParts(r).flat();
      (r.added || []).forEach((a) => {
        const row = ruleLinks(a.id === "practice" ? { b: "P" } : rules.find((g) => g.k === a.id));
        const remove = el("button", null, "Remove"); remove.type = "button";
        remove.disabled = !parts.some((s) => s.added === a);
        remove.addEventListener("click", () => removeAddition(r, a));
        row.append(remove);
        list.append(el("p", null, a.text), row);
      });
      const used = (r.uses || []).map((id) => byId[id]).filter(Boolean);
      if (!used.length && !r.why) return;
      const p = el("p", "basis");
      if (used.length) p.append(document.createTextNode(r.fit === "blend" && used.length > 1 ? "Blended from " : r.fit === "blend" ? "Adapted from " : "Template: "), el("b", null, used.map((t) => t.en).join(" + ")), document.createTextNode(". "));
      if (r.why) p.append(document.createTextNode(/[.!?]$/.test(r.why) ? r.why : r.why + "."));
      basisEl.append(p);
    });
    $("added").hidden = !list.children.length;
    if ($("added").hidden && view.reports.length) basisEl.append(el("p", "basis", "No recommendations marked as added."));
  }

  function renderView() {
    const body = view.reports.map(renderReport);
    if (!body.length && !view.questions.length) body.push(el("p", "empty", view.mode === "writing" ? "Writing…" : "Your report appears here after you press Write report."));
    reportEl.replaceChildren(...body);
    reportEl.hidden = !body.length;
    renderBasis();
    $("flag-list").replaceChildren(...view.flags.map((f) => el("li", null, f)));
    flagsEl.hidden = !view.flags.length;
    questionsEl.hidden = !(view.mode === "claude" && view.reports.length && !view.incomplete) && !view.questions.length && !view.updating;
    $("q-list").replaceChildren(...view.questions.map((q) => el("li", null, q)));
    $("q-box").hidden = !view.questions.length;
    $("answer").textContent = view.reports.length || view.updating ? "Update report" : "Write report";
    const names = { example: "Example", basic: "Basic format", claude: view.reports.some((r) => r.fit === "blend") ? "Blended" : "From your dictation" };
    chip.hidden = !names[view.mode] || !view.reports.length;
    chip.textContent = names[view.mode] || ""; chip.className = "chip" + (view.mode === "example" ? " example" : "");
    basicNote.hidden = view.mode !== "basic"; basicNote.textContent = view.note || "";
    renderStale();
  }
  let copyAttempt = 0;
  function show(next) {
    copyAttempt++;
    delete $("copy").dataset.busy;
    view = Object.assign({ mode: "empty", reports: [], questions: [], language: F.language.value, flags: [], note: "", from: "" }, next);
    // Views saved by an earlier version kept an answer with each question.
    view.questions = view.questions.map((q) => (q && q.q) || q).filter((q) => typeof q === "string");
    renderView();
  }
  /* Every report remembers the text it was written from. Once that text changes, it must not pass for the current one. */
  // Keep the old signature for the default so older saved views still match.
  const textOf = (n) => JSON.stringify(TEXT.map((k) => n[k]).concat(n.language, n.style, n.normals, n.template, n.recommendations === false ? [false] : []));
  let requestFrom = "";
  const isStale = () => !!(view.from || view.reports.length || view.questions.length) && view.from !== textOf(readForm());
  function renderStale() {
    const old = isStale(), box = $("stale");
    $("copy").disabled = old || !!ctl || !view.reports.length ||
      view.reports.some((r) => (!r.findings.length && !r.impression.length) || (r.added || []).length > 2) ||
      view.mode === "writing" || !!view.incomplete || dictState !== "idle";
    $("answer").disabled = !!ctl || old;
    box.hidden = !old;
    box.textContent = !old ? "" : view.mode === "questions" ? "The input changed after these questions were asked. Press Write report to start again." : "This report was written from different input. Press Write report to update it.";
    if (!$("copy").dataset.busy) $("copy").textContent = "Copy report";
    if (window.RRWApp && window.RRWApp.onChange) window.RRWApp.onChange();
  }

  /* ---------- form and draft ---------- */
  const KEY = "rrw-draft-v1";
  function readForm() {
    const n = {}; TEXT.forEach((k) => { n[k] = F[k].value.trim(); });
    return Object.assign(n, { style: F.style.value, normals: F.normals.checked, language: F.language.value, spoken: F.spoken.value,
      recommendations: F.recommendations.checked, template: matcher ? F.template.value : F.template.dataset.want || "" });
  }
  function fillForm(v) {
    TEXT.forEach((k) => { F[k].value = typeof v[k] === "string" ? v[k] : ""; });
    F.style.value = ["concise", "detailed"].includes(v.style) ? v.style : "standard"; F.normals.checked = !!v.normals; F.language.value = v.language === "fr" ? "fr" : "en";
    F.spoken.value = v.spoken === "en" ? "en" : "fr"; F.recommendations.checked = v.recommendations !== false;
    F.template.dataset.want = v.template || ""; F.template.value = byId[v.template] ? v.template : "";
    $("more").open = ["exam", "indication", "comparison", "technique", "impression"].some((k) => v[k]);
    showClosest();
  }
  // The side window reads another program's text, so nothing of it may stay on the computer.
  function saveDraft() { if (side) return; try { localStorage.setItem(KEY, JSON.stringify(readForm())); } catch (e) { /* storage can be off */ } }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  let saveTimer;
  function changed() {
    if (ctl && requestFrom && requestFrom !== textOf(readForm())) ctl.abort();
    renderStale();
    clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = null; saveDraft(); showClosest(); }, 350);
  }
  $("f").addEventListener("input", changed);
  addEventListener("pagehide", () => { if (saveTimer) saveDraft(); });

  /* ---------- feedback ---------- */
  const LEARNED = "rrw-learned-v1";
  let learned = [];
  function loadLearned() { try { learned = JSON.parse(localStorage.getItem(LEARNED) || "[]").filter((s) => typeof s === "string"); } catch (e) { learned = []; } renderLearned(); }
  function saveLearned() { try { localStorage.setItem(LEARNED, JSON.stringify(learned)); } catch (e) { /* storage can be off */ } renderLearned(); }
  function renderLearned() {
    $("learned").hidden = !learned.length;
    $("learned-title").textContent = "Learned from your feedback (" + learned.length + ")";
    $("learned-list").replaceChildren(...learned.map((s) => {
      const li = el("li"), b = el("button", null, "Remove"); b.type = "button";
      b.setAttribute("aria-label", "Remove: " + s);
      b.addEventListener("click", () => { learned = learned.filter((x) => x !== s); saveLearned(); });
      li.append(el("span", null, s), b); return li;
    }));
  }
  /* Only general lessons. A size, a side or an identifier belongs to one patient and must never reach the next report.
     sent: the numbered list Claude saw. Returns what to tell the radiologist, or "". */
  function learn(list, sent) {
    const same = window.RRWText.fold, added = [];
    let forgot = false, refused = false;
    list.slice(0, 3).forEach((line) => {
      const change = /^(?:replaces?\s+(?:saved )?(?:lesson )?#?(\d+)\s*[|:]\s*(.+)|forget\s+(?:saved )?(?:lesson )?#?(\d+)\.?)$/i.exec(line);
      const old = change && sent[(change[1] || change[3]) - 1], s = change ? change[2] : line;
      if (change && !s) { if (learned.includes(old)) { learned = learned.filter((x) => x !== old); forgot = true; } return; }
      if (s.length > 300 || !R.isGeneral(s) || window.RRWSide.hideIdentifiers(s).hidden) { refused = true; return; }
      const rest = learned.filter((x) => x !== old);
      if (rest.some((x) => same(x) === same(s))) { if (rest.length < learned.length) { learned = rest; forgot = true; } return; }
      learned = rest.concat(s); added.push(s);
    });
    learned = learned.slice(-40);
    if (added.length || forgot) saveLearned();
    return added.length ? "Learned for the next reports: " + added.map((s) => "“" + s + "”").join(" ") : forgot ? "The old lesson is no longer used." : refused ? "A lesson wasn't saved because it looked tied to this patient." : "";
  }
  loadLearned();
  // The installed window and a browser tab can be open together.
  addEventListener("storage", (e) => { if (e.key === LEARNED) loadLearned(); });
  $("reply").addEventListener("input", () => { if (ctl) ctl.abort(); });

  /* ---------- matching ---------- */
  const dictated = (n) => [n.exam, n.findings, n.impression, n.technique].filter(Boolean).join("\n");
  function findTemplates(n) {
    const m = matcher ? matcher.match(dictated(n), { exam: n.exam }) : { hits: [], sure: false };
    const list = m.hits.map((h) => h.template), locked = byId[n.template];
    return { list: locked ? [locked].concat(list.filter((t) => t !== locked)).slice(0, 6) : list, locked: !!locked, sure: m.sure };
  }
  function showClosest() {
    const box = $("closest"); box.replaceChildren();
    if (!matcher) return;
    const n = readForm();
    if (byId[n.template]) {
      // A template picked for the last report would otherwise stay on unnoticed.
      const best = matcher.match(dictated(n), { exam: n.exam }), fits = !best.sure || best.hits.some((h) => h.template.id === n.template);
      if (fits) box.textContent = "This template sets the order. Other templates are used only for findings it has no place for.";
      else {
        const b = el("button", null, "Choose for me"); b.type = "button"; b.addEventListener("click", () => { F.template.value = ""; changed(); saveDraft(); showClosest(); });
        box.append(document.createTextNode("You picked " + byId[n.template].en + ", but this dictation looks like "), el("b", null, best.hits[0].template.en), document.createTextNode(". "), b);
      }
      return;
    }
    if (!dictated(n)) { box.textContent = "Templates are matched to your words. Claude can combine them if needed."; return; }
    const { list, sure } = findTemplates(n);
    if (!list.length) { box.textContent = "No match yet. Name the exam, for example “IRM du genou” or “CT chest”."; return; }
    box.append(document.createTextNode("Closest: "), el("b", null, list[0].en));
    if (list.length > 1) box.append(document.createTextNode((sure ? ". Also considered: " : ". No exact fit, so it may be combined with: ") + list.slice(1, 3).map((t) => t.en).join(", ")));
    box.append(document.createTextNode("."));
  }
  F.template.addEventListener("change", showClosest);

  /* ---------- basic formatting (when Claude isn't available) ---------- */
  const ABBR = [
    [/\bRUL\b/g, "right upper lobe"], [/\bRML\b/g, "right middle lobe"], [/\bRLL\b/g, "right lower lobe"], [/\bLUL\b/g, "left upper lobe"], [/\bLLL\b/g, "left lower lobe"],
    [/\bLNs\b/g, "lymph nodes"], [/\bLN\b/g, "lymph node"], [/\bPTX\b/gi, "pneumothorax"], [/\bGGO\b/g, "ground-glass opacity"], [/\bSBO\b/g, "small bowel obstruction"],
    [/\bCBD\b/g, "common bile duct"], [/\bGB\b/g, "gallbladder"], [/\bDVT\b/g, "deep venous thrombosis"], [/\bAAA\b/g, "abdominal aortic aneurysm"], [/\bIVC\b/g, "inferior vena cava"],
    [/\bPE\b/g, "pulmonary embolism"], [/\bCHF\b/g, "congestive heart failure"],
    [/\bw\/o\b/gi, "without"], [/\bw\//gi, "with "], [/\bb\/l\b/gi, "bilateral"], [/\bbilat\b/gi, "bilateral"], [/\bs\/p\b/gi, "status post"], [/\bc\/w\b/gi, "consistent with"], [/\br\/o\b/gi, "rule out"],
    [/\bhx\b/gi, "history"], [/\bddx\b/gi, "differential diagnosis"], [/\bfxs\b/gi, "fractures"], [/\bfx\b/gi, "fracture"], [/\beff\b/gi, "effusion"], [/\bnml\b/gi, "normal"],
    [/\bunchg\b/gi, "unchanged"], [/\bprev\b/gi, "previous"], [/\bapprox\b/gi, "approximately"], [/\brec\b/gi, "recommend"], [/\bmod\b/gi, "moderate"], [/\bsm\b/gi, "small"], [/\blg\b/gi, "large"],
    [/\bsig\b/gi, "significant"], [/\babd\b/gi, "abdomen"],
    [/\bR\b(?![-'’/]|\s*\d)/g, "right"], [/(?<!\d\s*)\bL\b(?![-'’/]|\s*\d)/g, "left"] // not « L'épaule », "L-spine" or "L 4"
  ];
  function sentence(s) {
    let t = s;
    ABBR.forEach(([re, rep]) => { t = t.replace(re, rep); });
    t = t.replace(/\s{2,}/g, " ").trim(); if (!t) return "";
    t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?]$/.test(t) ? t : t + ".";
  }
  const lines = (s) => s.split(/\n|;/).map((x) => x.trim().replace(/^(?:-\s+|[*•]\s*)/, "")).filter(Boolean).map(sentence);
  function useBasic(n, why) {
    const r = Object.assign(R.emptyReport(), { title: n.exam, indication: n.indication && sentence(n.indication), comparison: n.comparison && sentence(n.comparison), technique: n.technique && sentence(n.technique), findings: lines(n.findings).map((text) => ({ heading: "", text })), impression: lines(n.impression) });
    show({ mode: "basic", from: requestFrom, reports: [r], flags: r.impression.length ? [] : ["No conclusion was written separately. Check that the report has one before signing."], note: why + " Basic formatting expands some abbreviations. Check them before copying. There is no translation, template or recommendation check." });
  }

  /* ---------- Claude ---------- */
  let sample = null, sampleChecked = false;
  function getSample() {
    if (sampleChecked) return Promise.resolve(sample);
    if (!window.claude || typeof window.claude.use !== "function") { sampleChecked = true; return Promise.resolve(null); }
    return Promise.resolve().then(() => window.claude.use("sample")).then((s) => { sample = s; sampleChecked = true; return s; }).catch(() => { sampleChecked = true; return null; });
  }
  const ERR = {
    rate_limited: "Too many requests right now. Wait a moment and press Write report again.",
    session_expired: "Your Claude session expired. Sign in again, then press Write report.",
    refused: "Claude couldn't write this one. Rephrase the dictation and try again.",
    bad_shape: "The answer came back in the wrong shape. Press Write report to try again.",
    empty_completion: "Nothing came back. Check the dictation and try again.",
    prompt_too_large: "The dictation is too long. Split it and try again.",
    upstream_error: "The connection dropped. Press Write report to try again."
  };
  const UNAVAILABLE = ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"];
  let ctl = null;
  /* Stop ends any wait, not only the request to Claude. */
  const orStop = (promise, signal) => Promise.race([promise, new Promise((_, no) => { const end = () => no({ code: "cancelled" }); if (signal.aborted) end(); else signal.addEventListener("abort", end, { once: true }); })]);

  /* reply: apply the feedback box to the current report instead of starting again. */
  async function write(reply, fromSide) {
    if (ctl || resetting) return;
    let filtered;
    const mine = ctl = new AbortController(), before = view, at = reply ? microphones[2] : null;
    $("go").disabled = $("answer").disabled = $("copy").disabled = true; $("stop").hidden = false; setStatus(reply ? "Reading your feedback…" : "Reading the dictation…", false, at);
    try {
      if (recording && !await orStop(endDictation(), mine.signal)) {
        if (ctl === mine && !statusEl.classList.contains("err")) setStatus("Dictation hasn't finished. Check the last words before writing.", true, at);
        return;
      }
      if (mine.signal.aborted) throw { code: "cancelled" };
      const n = readForm();
      requestFrom = textOf(n);
      if (reply && (!["claude", "questions"].includes(before.mode) || before.from !== requestFrom)) { renderStale(); setStatus("The input changed. Press Write report again.", true); return; }
      let text = reply ? $("reply").value.trim() : "";
      const current = reply ? before.reports : [];
      // Manual edits, separate fields and replies go through the same filter as a watched box.
      // Keep the signature of the actual form for staleness checks.
      if (side) {
        const clean = (s) => window.RRWSide.hideIdentifiers(s).text;
        TEXT.forEach((k) => { n[k] = clean(n[k]); });
        text = clean(text); filtered = n;
      }
      if (reply && !text && current.length) { setStatus("Nothing to change. The report stays as it is.", false, at); return; }
      const talk = reply ? (before.talk || []).concat({ asked: before.questions, reply: text }) : [];
      if (!n.findings) { setStatus("Add your dictation first.", true); F.findings.focus(); return; }
      clearTimeout(saveTimer); saveTimer = null; saveDraft(); showClosest();
      const s = await orStop(getSample(), mine.signal);
      if (!s) { useBasic(n, "Claude isn't available in this view."); setStatus(""); return; }
      await orStop(libraryReady, mine.signal);
      let { list, locked } = findTemplates(n);
      if (!list.length) list = current.flatMap((r) => r.uses || []).map((id) => byId[id]).filter(Boolean).slice(0, 4);
      if (!list.length && templates.length && !current.length) {
        setStatus("Looking for the closest templates…");
        try { const pick = await orStop(s(R.buildPickPrompt(n, templates), { modelTier: "quick", signal: mine.signal }), mine.signal); list = pick.text.split(/[,\s]+/).map((id) => byId[id]).filter(Boolean).slice(0, 4); }
        catch (e) { if (e && e.code === "cancelled") throw e; }
      }
      show({ mode: "writing", language: n.language, from: requestFrom, updating: !!reply, reports: current });
      setStatus(current.length ? "Updating the report…" : list.length ? "Writing the report…" : "Writing without a template…", false, at);
      let due = false, latest = "";
      const draw = () => { due = false; if (ctl !== mine || mine.signal.aborted || view.mode !== "writing" || isStale()) return; const p = R.parse(latest); if (p.reports.length) { view.reports = p.reports; renderView(); } };
      const sent = learned.slice();
      const prompt = R.buildPrompt(rules.length ? n : Object.assign({}, n, { recommendations: false }), list, { locked, rules, talk, current, learned: sent });
      const res = await orStop(s(prompt, { signal: mine.signal, onText: ({ text }) => { latest = text; if (!due) { due = true; requestAnimationFrame(draw); } } }), mine.signal);
      if (mine.signal.aborted || isStale()) throw { code: "cancelled" };
      const said = [n.exam, n.indication, n.comparison, n.technique, n.findings, n.impression].join("\n");
      const out = R.parse(res.text, [said].concat(talk.map((t) => t.reply)).join("\n"));
      if (out.reports.length) {
        const other = [];
        if (n.recommendations && !rules.length) other.push("Follow-up guidance didn't load. Check recommendations yourself.");
        const incomplete = res.truncated || out.incomplete || out.reports.some((r) => !r.findings.length && !r.impression.length) ||
          (!out.done && !out.reports[out.reports.length - 1].impression.length);
        if (incomplete) other.unshift("The report was cut off before the end. Press Write report again.");
        const off = !n.recommendations || !rules.length;
        show({ mode: "claude", incomplete, from: requestFrom, reports: out.reports, questions: incomplete ? [] : out.questions.slice(0, 2), talk, language: n.language, said, other, off, flags: reportFlags(out.reports, said, other, off, talk) });
        $("reply").value = "";
        const lesson = !incomplete && reply ? learn(out.remember, sent) : "";
        setStatus(incomplete ? "Incomplete report." : !reply ? "Done. Read it through before you sign." : lesson ? "Updated. " + lesson : "Updated. Read it through before you sign.", incomplete, at);
      } else if (out.questions.length) {
        // After a reply, the report it was about stays on screen.
        show(current.length ? Object.assign({}, before, { questions: out.questions.slice(0, 2) }) : { mode: "questions", from: requestFrom, language: n.language, talk, questions: out.questions.slice(0, 2) });
        if (!reply) $("reply").value = "";
        setStatus(current.length ? "The report wasn't changed. Answer the question, then press Update report." : "Claude couldn't write a report from this alone. Answer, then press Write report.", false, microphones[2]);
      } else throw { code: res.text.trim() ? "bad_shape" : "empty_completion" };
    } catch (err) {
      if (ctl !== mine) return;
      const code = err && err.code;
      if (UNAVAILABLE.includes(code) && !reply) { sample = null; useBasic(filtered || readForm(), "Claude wasn't allowed for this page."); setStatus(""); }
      else { show(before); setStatus(code === "cancelled" ? "Stopped." : (ERR[code] || ERR.upstream_error).replace("Write report", reply ? $("answer").textContent : fromSide ? "Make report" : "Write report"), code !== "cancelled", at); }
    } finally {
      if (ctl === mine) { ctl = null; requestFrom = ""; $("go").disabled = false; $("stop").hidden = true; renderStale(); }
    }
  }
  $("f").addEventListener("submit", (e) => { e.preventDefault(); write(false); });
  questionsEl.addEventListener("submit", (e) => { e.preventDefault(); write(true); });
  [F.findings, $("reply")].forEach((box) => box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (box === F.findings) write(false); else if (!$("answer").disabled) write(true); }
  }));
  $("stop").addEventListener("click", () => { if (ctl) ctl.abort(); });
  let resetting = false;
  async function reset(example) {
    if (resetting || (ctl && example)) return;
    if (side) { window.RRWApp.onReset(); }
    if (ctl) { ctl.abort(); ctl = null; requestFrom = ""; $("stop").hidden = true; }
    resetting = true;
    $("go").disabled = true;
    const stopped = endDictation();
    clearedAttempt = startAttempt;
    recording = null;
    microphones.forEach((m) => { m.partial.textContent = ""; });
    const n = Object.assign({ spoken: F.spoken.value, recommendations: F.recommendations.checked },
      example ? EXAMPLE_INPUT : { style: F.style.value, normals: F.normals.checked, language: F.language.value });
    fillForm(n); saveDraft(); $("reply").value = "";
    show(example ? { mode: "example", from: textOf(readForm()), reports: [EXAMPLE_REPORT], language: "en" } : {});
    setStatus("");
    if (!example) F.findings.focus();
    if (!await stopped) setStatus("The microphone may still be on. Stop it before dictating again.", true);
    resetting = false;
    $("go").disabled = false;
    if (side) renderStale();
  }
  $("example").addEventListener("click", () => reset(true));
  $("clear").addEventListener("click", () => reset(false));

  $("copy").addEventListener("click", async () => {
    const b = $("copy"), source = view;
    if (b.disabled || isStale() || !view.reports.length || b.dataset.busy) return;
    const attempt = ++copyAttempt;
    b.dataset.busy = "1";
    const release = () => { if (attempt === copyAttempt) { delete b.dataset.busy; renderStale(); } };
    // The clipboard permission prompt may be left unanswered.
    setTimeout(release, 5000);
    try { await navigator.clipboard.writeText(R.toPlain(view.reports, view.language)); if (attempt === copyAttempt && source === view && !isStale() && !b.disabled) b.textContent = "Copied"; }
    catch (e) {
      if (attempt !== copyAttempt || source !== view || isStale() || b.disabled) { release(); return; }
      const range = document.createRange(); range.selectNodeContents(reportEl);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); b.textContent = "Selected, press Ctrl+C";
    }
    setTimeout(release, 2200);
  });

  /* ---------- dictation ---------- */
  const microphones = [
    { button: $("mic"), label: $("mic-label"), field: F.findings, partial: $("partial") },
    { button: $("mic-impression"), label: $("mic-impression-label"), field: F.impression, partial: $("partial-impression") },
    { button: $("mic-reply"), label: $("mic-reply-label"), field: $("reply"), partial: $("partial-reply") },
    { button: $("mic-app"), label: $("mic-app-label"), field: $("side-name"), partial: $("partial-app") }
  ];
  /* Every other box gets the same button. */
  document.querySelectorAll("input[type=text], input[type=search], textarea").forEach((field) => {
    if (microphones.some((m) => m.field === field)) return;
    const title = document.querySelector('label[for="' + field.id + '"]'), head = el("div", "field-head"), button = $("mic").cloneNode(true), partial = el("div", "partial");
    button.id = "mic-" + field.id; button.setAttribute("aria-controls", field.id);
    const label = button.querySelector("span"); label.id = button.id + "-label";
    partial.setAttribute("aria-live", "polite");
    title.replaceWith(head); head.append(title, button); field.after(partial);
    microphones.push({ button, label, field, partial });
  });
  const MIC_ERRORS = {
    not_granted: "Allow microphone access in this page's Permissions menu, then press Dictate again.",
    dismissed: "The microphone request was dismissed. Press Dictate to try again.",
    unavailable: "Dictation is unavailable. Try another spoken language or Windows+H.",
    rate_limited: "Too many dictation requests. Wait a moment and try again.",
    upstream_error: "The dictation connection dropped. Check the last words and try again.",
    time_limit: "Dictation reached its time limit. Press Dictate to continue.",
    hidden: "Dictation stopped when the page was hidden. Press Dictate to continue.",
    no_gesture: "Press Dictate again to start the microphone.",
    stopped: "Press Dictate again to start the microphone."
  };
  let dict = null, dictState = "idle", recording = null, stopping = null, finish = null, startAttempt = 0, clearedAttempt = 0;
  let stopWhenReady = null, startResolved = false;
  let queued = null; // the box whose button was pressed while another one was listening
  let loading = !!window.claude && typeof window.claude.use === "function";
  function micState({ state, reason }) {
    const starting = dictState === "starting";
    dictState = state;
    microphones.forEach((m) => {
      const active = state !== "idle" && recording === m;
      m.button.setAttribute("aria-pressed", String(active));
      m.label.textContent = queued === m && state !== "idle" ? "Starting…" : !active ? "Dictate" : state === "starting" ? "Starting…" : state === "finishing" ? "Finishing…" : "Stop";
    });
    if (state === "idle") {
      stopWhenReady = null;
      const mic = queued || recording, next = queued;
      queued = null;
      if (next && (!reason || reason === "stopped" || reason === "viewer_stopped")) {
        // The last words are in. The session for the next box starts now.
        recording.partial.textContent = ""; recording = next; micState({ state: "starting" });
        // In case the start was answered before the stop took effect: nothing would listen, and the button must not hang.
        setTimeout(() => { if (dictState === "starting" && recording === next && startResolved) micState({ state: "idle", reason: "no_gesture" }); }, 2500);
        return;
      }
      if (recording) recording.partial.textContent = "";
      recording = null;
      const normal = !reason || reason === "stopped" || reason === "viewer_stopped";
      if (finish) finish(normal && (!starting || !!reason || !mic));
      if (!normal && mic) setStatus(MIC_ERRORS[reason] || "Dictation stopped. Check the last words and try again.", true, mic);
    }
    if (state === "listening" && stopWhenReady) stopWhenReady();
    renderStale();
  }
  /* Stops the microphone and waits for the last words, at most 5 seconds. */
  function endDictation() {
    if (!dict || dictState === "idle") return Promise.resolve(true);
    if (!stopping) {
      // stop() can resolve before the last final. Wait for idle and share
      // this wait with a simultaneous Write or Clear.
      stopping = new Promise((resolve) => {
        const timer = setTimeout(() => finish(false), 5000);
        finish = (ok) => { clearTimeout(timer); resolve(ok); finish = null; };
      }).finally(() => { stopping = null; if (side) renderStale(); });
      // Some microphones ignore stop() until start has succeeded. A late
      // rejection belongs only to this wait, never the next recording.
      const done = finish, attempt = startAttempt;
      const stop = () => {
        // If start resolved early, retry on listening unless stop already took effect.
        stopWhenReady = dictState === "starting" ? stop : null;
        Promise.resolve().then(() => { if (attempt === startAttempt && dictState !== "idle") return dict.stop(); }).catch(() => { if (finish === done) done(false); });
      };
      if (dictState === "starting" && !startResolved) stopWhenReady = stop;
      else stop();
    }
    return stopping;
  }
  if (loading) {
    Promise.resolve().then(() => window.claude.use("dictation")).then((d) => {
      if (!d) return;
      d.onPartial(({ text }) => { if (recording) recording.partial.textContent = text; });
      d.onFinal(({ text }) => {
        if (!recording) return;
        const field = recording.field;
        const space = field.value && !/\s$/.test(field.value) && !/^[\s.,;:!?]/.test(text);
        field.value += field.value ? (space ? " " : "") + text : text.trimStart();
        recording.partial.textContent = ""; changed();
        if (field === $("lib-q")) { shown = PAGE; renderLibrary(); }
        if (window.RRWApp.onHeard) window.RRWApp.onHeard(field);
      });
      d.onState(micState);
      dict = d;
    }).catch(() => {}).finally(() => {
      loading = false;
      if (asked) setStatus(dict ? "Ready. Press Dictate." : NO_DICTATION, false, asked);
      asked = null;
    });
  }
  const NO_DICTATION = "Dictate doesn't work in this window. Open the page in Chrome, Edge or the main Claude window. Or press Windows+H now: the cursor is already in the box.";
  let asked = null; // pressed before the microphone had loaded

  /* The installed side window has no microphone of Claude's. There the helper opens Windows voice typing, which types where the cursor is
     and stops when the cursor leaves the box. */
  let talking = null, left = { mic: null, at: 0 };
  function talk(m) {
    talking = m;
    microphones.forEach((x) => { x.button.setAttribute("aria-pressed", String(x === m)); x.label.textContent = x === m ? "Stop" : "Dictate"; });
  }
  microphones.forEach((m) => m.field.addEventListener("blur", () => { if (talking === m) { left = { mic: m, at: Date.now() }; talk(null); } }));
  async function systemVoice(m) {
    // Pressing Stop has just taken the cursor out of the box.
    if (left.mic === m && Date.now() - left.at < 700) { left.mic = null; setStatus(""); return; }
    m.field.focus(); talk(m);
    const r = await window.RRWApp.voice();
    if (talking !== m) return;
    const names = { fr: "French", en: "English" }, want = F.spoken.value, more = (r.languages || []).includes(want);
    if (!r.ok) { talk(null); setStatus("Press Windows+H to dictate. The cursor is already in the box.", true, m); }
    else setStatus(r.language === want ? "Windows is listening." : "Windows is listening in " + (names[r.language] || "another language") + ". " +
      (more ? "Press Windows+Space to change it." : "For " + names[want] + ", first add that language in Windows Settings, Time & language."), r.language !== want && !more, m);
  }
  function listen(m) {
    const attempt = ++startAttempt;
    startResolved = false;
    return new Promise((ok) => ok(dict.start({ language: F.spoken.value }))).then(() => {
      if (attempt !== startAttempt) return;
      startResolved = true;
      if (stopWhenReady) stopWhenReady();
    }, (e) => {
      if (attempt !== startAttempt) return;
      const reason = e && (e.code || e.reason) || "unavailable";
      // A refusal can come after Clear, or after an idle state without a reason. Neither may leave the button stuck or silent.
      if (dictState !== "idle") micState({ state: "idle", reason: recording === m ? reason : "stopped" });
      else if (attempt !== clearedAttempt && !resetting && ((!ctl && !statusEl.textContent) || (ctl && !requestFrom) || /hasn't finished/.test(statusEl.textContent))) {
        setStatus(MIC_ERRORS[reason] || "Dictation could not start. Try again.", true, m);
      }
    });
  }
  microphones.forEach((m) => m.button.addEventListener("click", async () => {
    if (resetting) { setStatus("The last dictation is still stopping. Try again in a moment.", false, m); return; }
    if (ctl && (dictState === "idle" || recording !== m)) { setStatus("The report is being written. Dictate again when it's done, or press Stop.", false, m); return; }
    if (dictState === "listening" && recording && recording !== m) {
      // One press moves on to the next box. Both calls belong to this press: the new session waits for the last words of the old one.
      queued = m; m.field.focus(); setStatus("");
      try { Promise.resolve(dict.stop()).catch(() => {}); } catch (e) { /* start reports it */ }
      listen(m);
      return;
    }
    if (dictState !== "idle") {
      if (!await endDictation() && !resetting && !ctl && dictState !== "idle") setStatus("The microphone may still be on. Press Dictate to stop it again.", true, recording);
      return;
    }
    if (!dict && window.RRWApp.voice) { systemVoice(m); return; }
    m.field.focus();
    if (!dict) { asked = loading ? m : null; setStatus(loading ? "The microphone is still loading…" : NO_DICTATION, false, m); return; }
    setStatus(""); recording = m; micState({ state: "starting" });
    listen(m);
  }));

  /* ---------- library ---------- */
  const PAGE = 25; let shown = PAGE, found = [];
  const fold = window.RRWText.fold;
  function tplNode(t) {
    const d = el("details", "tpl"), sum = el("summary");
    sum.append(el("b", null, t.en), el("i", null, t.fr), el("span", "lv", LEVEL[t.lv]));
    d.append(sum);
    d.addEventListener("toggle", () => {
      if (!d.open || d.children.length > 1) return;
      const body = el("div", "tpl-body"), dl = el("dl");
      t.s.forEach(([h, items]) => dl.append(el("dt", null, h), el("dd", null, items)));
      body.append(dl);
      if (t.scale) body.append(el("p", null, t.scale + "."));
      if (t.ref.length) { const l = el("div", "links"); t.ref.forEach((k) => { if (sources[k]) l.append(link(sources[k])); }); body.append(el("p", "hint", t.lv === 3 ? "No ready-made template was found for this exam, so this is a standard checklist. Related reading:" : "Sources:"), l); }
      else body.append(el("p", "hint", "No ready-made template was found for this exam, so this is a standard checklist."));
      const use = el("button", null, "Use for this report"); use.type = "button";
      use.addEventListener("click", () => { F.template.value = t.id; changed(); saveDraft(); showClosest(); F.findings.focus(); });
      const act = el("div"); act.append(use); body.append(act);
      d.append(body);
    });
    return d;
  }
  function renderLibrary() {
    const words = fold($("lib-q").value).split(/\s+/).map((w) => w.replace(/[.,;:!?]+$/, "")).filter(Boolean), m = $("lib-m").value;
    found = templates.filter((t) => (!m || t.m === m) && words.every((w) => t.find.includes(w)));
    const list = $("lib-list");
    list.replaceChildren(...found.slice(0, shown).map(tplNode));
    if (!found.length) list.append(el("p", "empty", "No template has those words. Try the body part or the exam type."));
    $("lib-count").textContent = found.length === templates.length ? templates.length + " templates" : found.length + " of " + templates.length;
    $("lib-more").hidden = found.length <= shown;
  }
  $("lib-q").addEventListener("input", () => { shown = PAGE; renderLibrary(); });
  $("lib-m").addEventListener("change", () => { shown = PAGE; renderLibrary(); });
  $("lib-more").addEventListener("click", () => { shown += PAGE; renderLibrary(); });
  addEventListener("claude:export", (e) => {
    if (e.detail && e.detail.setRows) e.detail.setRows("#lib-list", found.map((t) => ({ Template: t.en, French: t.fr, Type: MODALITY[t.m], Basis: LEVEL[t.lv], Sections: t.s.map((s) => s[0]).join("; ") })));
  });

  function loadLibrary() {
    const get = (f) => fetch("data/" + f).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
    return Promise.all([get("templates.json"), get("concepts.json"), get("sources.json"), get("recommendations.json").catch(() => [])]).then(([t, c, s, g]) => {
      templates = t; s.forEach((x) => { sources[x.k] = x; });
      rules = g;
      $("rule-list").replaceChildren(...rules.map((rule) => {
        const item = el("div", "tpl tpl-body");
        item.append(el("b", null, rule.t), el("p", null, rule.r), ruleLinks(rule));
        return item;
      }));
      if (!rules.length) $("rule-list").textContent = "Follow-up guidance didn't load. Reload the page to try again.";
      t.forEach((x) => { byId[x.id] = x; x.find = fold([x.en, x.fr, MODALITY[x.m], x.scale, x.s.map((y) => y[0]).join(" ")].join(" ")); });
      matcher = M.createMatcher(t, c);
      Object.keys(MODALITY).forEach((m) => {
        const inside = t.filter((x) => x.m === m); if (!inside.length) return;
        const o = el("option", null, MODALITY[m] + " (" + inside.length + ")"); o.value = m; $("lib-m").append(o);
        const g = el("optgroup"); g.label = MODALITY[m];
        inside.slice().sort((a, b) => a.en.localeCompare(b.en)).forEach((x) => { const i = el("option", null, x.en); i.value = x.id; g.append(i); });
        F.template.append(g);
      });
      if (byId[F.template.dataset.want]) F.template.value = F.template.dataset.want;
      const n = (lv) => t.filter((x) => x.lv === lv).length;
      $("lib-intro").textContent = n(1) + " are adapted from RSNA templates and " + n(2) + " were written with a published reporting standard as the guide. For the other " + n(3) + " no ready-made template was found, so they are standard checklists written for this tool.";
      renderLibrary(); showClosest();
      if (view.mode === "claude" && view.said != null) {
        view.flags = reportFlags(view.reports, view.said, view.other, view.off, view.talk);
        renderView();
      } else { renderBasis(); renderStale(); }
    }).catch(() => {
      $("lib-intro").textContent = "The templates didn't load. Claude can still write without them. Reload the page to try again.";
      if (!rules.length) $("rule-list").textContent = "Follow-up guidance didn't load. Reload the page to try again.";
    });
  }

  /* ---------- for desktop.js, when the page is installed as a side window ---------- */
  window.RRWApp = {
    onChange: null, onHeard: null, voice: null,
    begin() {
      if (ctl) { ctl.abort(); ctl = null; requestFrom = ""; $("stop").hidden = true; $("go").disabled = false; }
      side = true; clearTimeout(saveTimer); saveTimer = null;
      statusHome = $("side-status");
      fillForm({ style: F.style.value, normals: F.normals.checked, language: F.language.value, spoken: F.spoken.value, recommendations: F.recommendations.checked });
      $("reply").value = ""; show({}); setStatus("");
    },
    load(text, { language, recommendations }) {
      fillForm({ findings: text, style: F.style.value, normals: F.normals.checked, spoken: F.spoken.value, language, recommendations });
      $("reply").value = ""; show({});
    },
    write: () => write(false, true),
    endDictation,
    recording: () => dictState !== "idle" || !!stopping,
    stop: () => { if (ctl) ctl.abort(); },
    busy: () => !!ctl || resetting,
    empty: () => !view.reports.length && !view.questions.length && view.mode !== "writing",
    answered: () => ["claude", "questions", "basic"].includes(view.mode),
    /* The report as text, or nothing while Copy report is not allowed. */
    report: () => $("copy").disabled || isStale() || !view.reports.length ? "" : R.toPlain(view.reports, view.language)
  };

  /* ---------- first view ---------- */
  function start(saved) {
    libraryReady = loadLibrary();
    getSample();
    if (side) return; // nothing saved belongs in the side window
    const draft = loadDraft();
    if (draft) { fillForm(draft); show({}); }
    else { fillForm(EXAMPLE_INPUT); show({ mode: "example", from: textOf(readForm()), reports: [EXAMPLE_REPORT], language: "en" }); }
    if (saved && saved.form && saved.view) { fillForm(saved.form); show(saved.view.mode === "writing" ? {} : saved.view); $("reply").value = saved.reply || ""; }
  }
  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === "function") hot.snapshot(() => side ? {} : { form: readForm(), view, reply: $("reply").value });
  if (hot && typeof hot.ready === "function") hot.ready(start); else start(hot && hot.data);
})();
