(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const M = window.RRWMatcher, R = window.RRWReport;
  const TEXT = ["exam", "indication", "comparison", "technique", "findings", "impression"];
  const F = {}; TEXT.concat("style", "normals", "language", "template").forEach((k) => { F[k] = $(k); });
  const statusEl = $("status"), chip = $("chip"), basisEl = $("basis"), flagsEl = $("flags"), reportEl = $("report"), basicNote = $("basic-note"), questionsEl = $("questions");
  const MODALITY = { XR: "X-ray", CT: "CT", MR: "MRI", US: "Ultrasound", MG: "Mammography", FL: "Fluoroscopy", NM: "Nuclear medicine and PET", IR: "Procedures", DX: "Bone density", OT: "General" };
  const LEVEL = { 1: "RSNA", 2: "Published standard", 3: "Own checklist" };

  let templates = [], byId = {}, sources = {}, matcher = null, libraryReady = null;
  /* What is on the right-hand side. Kept as plain data so it can be restored after an update. */
  let view = { mode: "empty", reports: [], questions: [], language: "en", flags: [], from: "" };

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function link(source) { const a = el("a", null, source.label); a.href = source.url; a.target = "_blank"; a.rel = "noopener"; return a; }
  function setStatus(t, err) { statusEl.textContent = t || ""; statusEl.className = "status" + (err ? " err" : ""); }

  const EXAMPLE_INPUT = {
    findings: "Scan thoracique avec contraste. Comparé au scan de mars 2025. Fumeur, toux depuis 6 semaines. Nodule spiculé du lobe supérieur droit de 1,8 cm, nouveau. Emphysème centrolobulaire léger des lobes supérieurs. Petit épanchement pleural droit. Pas d'adénopathie. Coeur de taille normale, pas d'épanchement péricardique. Ancienne fracture-tassement de T7 inchangée. Conclusion, nodule suspect du lobe supérieur droit, TEP scan recommandé.",
    style: "standard", language: "en", normals: false
  };
  const EXAMPLE_REPORT = {
    title: "CT of the chest with intravenous contrast", indication: "Smoker with a cough for 6 weeks.", comparison: "CT of the chest, March 2025.", technique: "",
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
      if (r.impression.length === 1) b.append(el("p", null, r.impression[0]));
      else { const ol = el("ol"); r.impression.forEach((i) => ol.append(el("li", null, i))); b.append(ol); }
      box.append(b);
    }
    return box;
  }

  function renderBasis() {
    basisEl.replaceChildren();
    if (view.mode !== "claude" && view.mode !== "example") return;
    view.reports.forEach((r) => {
      const used = r.uses.map((id) => byId[id]).filter(Boolean);
      if (!used.length && !r.why) return;
      const p = el("p", "basis");
      if (used.length) p.append(document.createTextNode(r.fit === "blend" && used.length > 1 ? "Blended from " : r.fit === "blend" ? "Adapted from " : "Template: "), el("b", null, used.map((t) => t.en).join(" + ")), document.createTextNode(". "));
      if (r.why) p.append(document.createTextNode(/[.!?]$/.test(r.why) ? r.why : r.why + "."));
      basisEl.append(p);
    });
  }

  function renderView() {
    const body = view.reports.map(renderReport);
    if (!body.length && !view.questions.length) body.push(el("p", "empty", view.mode === "writing" ? "Writing…" : "Your report appears here after you press Write report."));
    reportEl.replaceChildren(...body);
    reportEl.hidden = !body.length;
    renderBasis();
    $("flag-list").replaceChildren(...view.flags.map((f) => el("li", null, f)));
    flagsEl.hidden = !view.flags.length;
    questionsEl.hidden = !view.questions.length;
    $("q-list").replaceChildren(...view.questions.map((q, i) => {
      const d = el("div", "q-item"), l = el("label", null, q.q), inp = el("input");
      inp.type = "text"; inp.id = "q" + i; l.htmlFor = inp.id; inp.value = q.a || "";
      inp.addEventListener("input", () => { q.a = inp.value; });
      d.append(l, inp); return d;
    }));
    $("q-list").style.cssText = "display:flex;flex-direction:column;gap:12px";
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
    renderView();
  }
  /* Every report remembers the text it was written from. Once that text changes, it must not pass for the current one. */
  const textOf = (n) => JSON.stringify(TEXT.map((k) => n[k]).concat(n.language, n.style, n.normals, n.template));
  let requestFrom = "";
  const isStale = () => !!view.from && view.from !== textOf(readForm());
  function renderStale() {
    const old = isStale(), box = $("stale");
    $("copy").disabled = old || !!ctl || !view.reports.length || view.mode === "writing" || !!view.incomplete || !!recording;
    $("answer").disabled = !!ctl || old;
    box.hidden = !old;
    box.textContent = !old ? "" : view.mode === "questions" ? "The input changed after these questions were asked. Press Write report to start again." : "This report was written from different input. Press Write report to update it.";
    if (!$("copy").dataset.busy) $("copy").textContent = "Copy report";
  }

  /* ---------- form and draft ---------- */
  const KEY = "rrw-draft-v1";
  function readForm() { const n = {}; TEXT.forEach((k) => { n[k] = F[k].value.trim(); }); return Object.assign(n, { style: F.style.value, normals: F.normals.checked, language: F.language.value, template: matcher ? F.template.value : F.template.dataset.want || "" }); }
  function fillForm(v) {
    TEXT.forEach((k) => { F[k].value = v[k] || ""; });
    F.style.value = v.style || "standard"; F.normals.checked = !!v.normals; F.language.value = v.language || "en";
    F.template.dataset.want = v.template || ""; F.template.value = byId[v.template] ? v.template : "";
    $("more").open = ["exam", "indication", "comparison", "technique", "impression"].some((k) => v[k]);
    showClosest();
  }
  function saveDraft() { try { localStorage.setItem(KEY, JSON.stringify(readForm())); } catch (e) { /* storage can be off */ } }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  let saveTimer;
  function changed() {
    if (ctl && requestFrom && requestFrom !== textOf(readForm())) ctl.abort();
    renderStale();
    clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = null; saveDraft(); showClosest(); }, 350);
  }
  $("f").addEventListener("input", changed);
  addEventListener("pagehide", () => { if (saveTimer) saveDraft(); });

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
    if (!dictated(n)) { box.textContent = "The closest templates are picked from your words. If none fits exactly, their common parts are combined."; return; }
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
    show({ mode: "basic", from: textOf(n), reports: [r], flags: r.impression.length ? [] : ["No conclusion was written separately. Check that the report has one before signing."], note: why + " This is basic formatting only: no templates, translation or rewording." });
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

  async function write(qa) {
    if (ctl || resetting) return;
    const mine = ctl = new AbortController(), before = view;
    $("go").disabled = $("answer").disabled = $("copy").disabled = true; $("stop").hidden = false; setStatus("Reading the dictation…");
    try {
      if (recording && !await orStop(endDictation(), mine.signal)) { setStatus("Dictation hasn't finished. Check the last words before writing.", true); return; } // the last words may still be on their way
      const n = readForm();
      requestFrom = textOf(n);
      if (qa.length && (before.mode !== "questions" || before.from !== requestFrom)) { renderStale(); setStatus("The input changed. Press Write report again.", true); return; }
      if (!n.findings) { setStatus("Add your dictation first.", true); F.findings.focus(); return; }
      clearTimeout(saveTimer); saveTimer = null; saveDraft();
      const s = await orStop(getSample(), mine.signal);
      if (!s) { useBasic(n, "Claude isn't available in this view."); setStatus(""); return; }
      await orStop(libraryReady, mine.signal);
      let { list, locked } = findTemplates(n);
      if (!list.length && templates.length) {
        setStatus("Looking for the closest templates…");
        try { const pick = await orStop(s(R.buildPickPrompt(n, templates), { modelTier: "quick", signal: mine.signal }), mine.signal); list = pick.text.split(/[,\s]+/).map((id) => byId[id]).filter(Boolean).slice(0, 4); }
        catch (e) { if (e && e.code === "cancelled") throw e; }
      }
      show({ mode: "writing", language: n.language, from: requestFrom }); setStatus(list.length ? "Writing the report…" : "Writing without a template…");
      let due = false, latest = "";
      const draw = () => { due = false; if (ctl !== mine || mine.signal.aborted || view.mode !== "writing" || isStale()) return; const p = R.parse(latest); if (p.reports.length) { view.reports = p.reports; renderView(); } };
      const res = await orStop(s(R.buildPrompt(n, list, { locked, qa }), { signal: mine.signal, onText: ({ text }) => { latest = text; if (!due) { due = true; requestAnimationFrame(draw); } } }), mine.signal);
      if (mine.signal.aborted || isStale()) throw { code: "cancelled" };
      const out = R.parse(res.text);
      if (out.reports.length) {
        const said = [n.exam, n.indication, n.comparison, n.technique, n.findings, n.impression].concat((qa || []).map((q) => q.a)).join("\n");
        const flags = []; out.reports.forEach((r) => flags.push(...R.audit(r, said), ...r.check));
        out.questions.forEach((q) => flags.push("Claude asks: " + q));
        const incomplete = res.truncated || out.incomplete || out.reports.some((r) => !r.findings.length && !r.impression.length) ||
          (!out.done && !out.reports[out.reports.length - 1].impression.length);
        if (incomplete) flags.unshift("The report was cut off before the end. Press Write report again.");
        show({ mode: "claude", incomplete, from: textOf(n), reports: out.reports, language: n.language, flags: [...new Set(flags)] });
        setStatus(incomplete ? "Incomplete report." : "Done. Read it through before you sign.", incomplete);
      } else if (out.questions.length) {
        show({ mode: "questions", from: textOf(n), language: n.language, asked: qa || [], questions: out.questions.slice(0, 3).map((q) => ({ q, a: "" })) });
        setStatus("Answer the questions, then finish the report."); $("q0").focus();
      } else throw { code: res.text.trim() ? "bad_shape" : "empty_completion" };
    } catch (err) {
      const code = err && err.code;
      if (UNAVAILABLE.includes(code) && !qa.length) { sample = null; useBasic(readForm(), "Claude wasn't allowed for this page."); setStatus(""); }
      else { show(before); setStatus(code === "cancelled" ? "Stopped." : ERR[code] || ERR.upstream_error, code !== "cancelled"); }
    } finally {
      ctl = null; requestFrom = ""; $("go").disabled = false; $("stop").hidden = true; renderStale();
    }
  }
  $("f").addEventListener("submit", (e) => { e.preventDefault(); write([]); });
  questionsEl.addEventListener("submit", (e) => { e.preventDefault(); write((view.asked || []).concat(view.questions.map((q) => ({ q: q.q, a: q.a || "" })))); });
  F.findings.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); write([]); } });
  $("stop").addEventListener("click", () => { if (ctl) ctl.abort(); });
  let resetting = false;
  async function reset(example) {
    if (ctl || resetting) return;
    resetting = true;
    $("go").disabled = true;
    const stopped = endDictation();
    recording = null;
    partial.textContent = "";
    const n = example ? EXAMPLE_INPUT : { style: F.style.value, normals: F.normals.checked, language: F.language.value };
    fillForm(n); saveDraft();
    show(example ? { mode: "example", from: textOf(readForm()), reports: [EXAMPLE_REPORT], language: "en" } : {});
    setStatus("");
    if (!example) F.findings.focus();
    if (!await stopped) setStatus("The microphone may still be on. Stop it before dictating again.", true);
    resetting = false;
    $("go").disabled = false;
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
  const mic = $("mic"), partial = $("partial");
  let dict = null, dictState = "idle", target = F.findings, recording = null, stopping = null, finish = null;
  TEXT.forEach((k) => F[k].addEventListener("focus", () => { target = F[k]; }));
  /* Stops the microphone and waits for the last words, at most 5 seconds. */
  function endDictation() {
    if (!dict || dictState === "idle") return Promise.resolve(true);
    if (!stopping) {
      // stop() can resolve before the last final. Wait for idle and share
      // this wait with a simultaneous Write or Clear.
      stopping = new Promise((resolve) => {
        const timer = setTimeout(() => finish(false), 5000);
        finish = (ok) => { clearTimeout(timer); resolve(ok); finish = null; };
      }).finally(() => { stopping = null; });
      Promise.resolve().then(() => dict.stop()).catch(() => { if (finish) finish(false); });
    }
    return stopping;
  }
  if (window.claude && typeof window.claude.use === "function") {
    Promise.resolve().then(() => window.claude.use("dictation")).then((d) => {
      if (!d) return;
      dict = d; mic.hidden = false;
      d.onPartial(({ text }) => { if (recording) partial.textContent = text; });
      d.onFinal(({ text }) => {
        if (!recording) return;
        const space = recording.value && !/\s$/.test(recording.value) && !/^[\s.,;:!?]/.test(text);
        recording.value += recording.value ? (space ? " " : "") + text : text.trimStart();
        partial.textContent = ""; changed();
      });
      d.onState(({ state, reason }) => {
        dictState = state;
        mic.setAttribute("aria-pressed", state !== "idle" ? "true" : "false");
        $("mic-label").textContent = state === "listening" ? "Stop" : state === "starting" ? "Starting…" : state === "finishing" ? "Finishing…" : "Dictate";
        if (state === "idle") {
          recording = null;
          if (finish) finish(!reason || reason === "stopped");
          partial.textContent = "";
          if (reason === "not_granted" || reason === "unavailable") mic.hidden = true;
          else if (reason === "rate_limited" || reason === "upstream_error") setStatus("Dictation stopped. Try the mic again in a moment.", true);
        }
        renderStale();
      });
    }).catch(() => {});
  }
  mic.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus on the field being dictated into
  mic.addEventListener("click", async () => {
    if (!dict || resetting) return;
    if (dictState !== "idle") { endDictation(); return; }
    if (ctl) return;
    recording = target; dictState = "starting"; renderStale();
    try { await dict.start(); }
    catch (e) {
      recording = null; dictState = "idle"; renderStale();
      if (e && e.code === "not_granted") mic.hidden = true;
    }
  });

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
    const words = fold($("lib-q").value).split(/\s+/).filter(Boolean), m = $("lib-m").value;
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
    return Promise.all([get("templates.json"), get("concepts.json"), get("sources.json")]).then(([t, c, s]) => {
      templates = t; s.forEach((x) => { sources[x.k] = x; });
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
      renderLibrary(); showClosest(); renderBasis();
    }).catch(() => { $("lib-intro").textContent = "The templates didn't load. Reports can still be written, using the usual order for each exam. Reload the page to try again."; });
  }

  /* ---------- first view ---------- */
  function start(saved) {
    libraryReady = loadLibrary();
    getSample();
    const draft = loadDraft();
    if (draft) { fillForm(draft); show({}); }
    else { fillForm(EXAMPLE_INPUT); show({ mode: "example", from: textOf(readForm()), reports: [EXAMPLE_REPORT], language: "en" }); }
    if (saved && saved.form && saved.view) { fillForm(saved.form); show(saved.view.mode === "writing" ? {} : saved.view); }
  }
  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === "function") hot.snapshot(() => ({ form: readForm(), view }));
  if (hot && typeof hot.ready === "function") hot.ready(start); else start(hot && hot.data);
})();
