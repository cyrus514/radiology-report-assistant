/* The page as an installed Windows side window: choose the dictation program, follow it, ask, and put the approved report back. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const S = window.RRWSide, A = window.RRWApp;
  const KEY = "rrw-side-v1", SHORTCUT = "CmdOrCtrl+Shift+F9";
  const OPTIONS = { alwaysOnTop: true, width: 440, height: 820, minWidth: 340, minHeight: 420 };

  /* Only the choice of program and box is saved, never any text. */
  let prefs = { apps: {}, current: "", language: "en", recommendations: true, placed: false };
  try { prefs = Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* storage can be off */ }
  if (!prefs.apps || typeof prefs.apps !== "object") prefs.apps = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* storage can be off */ } };

  let desktop = null, child = null, stage = "", apps = [], candidate = null, app = null, track = S.createTracker(), problem = "";
  /* The dictation the report came from: which box, what it holds now, and the text to give back on Undo.
     gone: the box was closed, locked or emptied since. The same words afterwards can belong to another patient. */
  let place = null, placing = false;
  const now = () => Date.now();

  /* ---------- the Windows helper ---------- */
  let number = 0, waiting = {}, rest = "", crashes = [], started = null;
  const ascii = (s) => s.replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  function tell(message) {
    if (!child) return Promise.resolve({ ok: false, reason: "stopped" });
    const id = ++number;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { delete waiting[id]; resolve({ ok: false, reason: "timeout" }); }, 20000);
      waiting[id] = (m) => { clearTimeout(timer); delete waiting[id]; resolve(m); };
      Promise.resolve(child.stdin.write(ascii(JSON.stringify(Object.assign({ id }, message))) + "\n")).catch(() => { if (waiting[id]) waiting[id]({ ok: false, reason: "stopped" }); });
    });
  }
  function hear(chunk) {
    const lines = (rest + chunk).split(/\r?\n/); rest = lines.pop();
    lines.forEach((line) => {
      let m; try { m = JSON.parse(line); } catch (e) { return; }
      if (m.event === "ready") { if (started) started(); }
      else if (m.event === "text") seen(m);
      else if (m.event === "candidate") { if (stage === "pick" && app && m.process === app.process) { candidate = m.box; render(); } }
      else if (waiting[m.id]) waiting[m.id](m);
    });
  }
  async function startHelper() {
    const code = await fetch("data/helper.json").then((r) => { if (!r.ok) throw new Error("helper"); return r.json(); });
    const folder = await desktop.os.homedir() + "\\.radiology-report-writer", file = folder + "\\helper.ps1";
    await desktop.fs.mkdir(folder, { recursive: true });
    await desktop.fs.writeFile(file, code.join("\r\n") + "\r\n", "utf8");
    rest = "";
    const mine = child = desktop.childProcess.spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "RemoteSigned", "-File", file]);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("slow")), 45000);
      let up = false;
      started = () => { up = true; A.voice = () => tell({ cmd: "voice" }); clearTimeout(timer); resolve(); };
      mine.stdout.on("data", (chunk) => { if (child === mine) hear(chunk); });
      const end = () => {
        clearTimeout(timer); reject(new Error("ended"));
        if (child !== mine) return;
        child = null; A.voice = null; Object.values(waiting).forEach((f) => f({ ok: false, reason: "stopped" }));
        if (up) restart();
      };
      mine.on("exit", end); mine.on("error", end);
    });
  }
  async function restart() {
    track.see({ state: "missing", key: "", text: "" }, now());
    crashes = crashes.filter((at) => now() - at < 600000).concat(now());
    if (crashes.length > 3) { fail(); return; }
    try { await startHelper(); await resume(true); } catch (e) { fail(); }
  }
  function fail() { A.voice = null; if (child) { const c = child; child = null; Promise.resolve(c.kill()).catch(() => {}); } stage = "failed"; render(); }

  /* ---------- choosing the program and its box ---------- */
  async function choose() {
    stage = "choose"; candidate = null; app = null; place = null; note(""); $("side-name").value = ""; render();
    tell({ cmd: "stop" });
    await list();
  }
  async function list() {
    const r = await tell({ cmd: "apps" });
    if (r.ok) apps = r.apps;
    problem = r.ok ? "" : "The list of open apps didn't load. Press Refresh the list.";
    render();
  }
  /* same: the helper restarted. The report and what was said about it still count. */
  async function use(chosen, same) {
    app = { process: chosen.process, name: chosen.name }; prefs.current = app.process;
    const saved = prefs.apps[app.process];
    track = S.createTracker(); early = null; if (!same) { place = null; note(""); } stage = "opening";
    const r = await tell(Object.assign({ cmd: "watch", process: app.process }, saved && saved.box ? { box: saved.box } : {}));
    if (r.ok) { app.level = r.level; prefs.apps[app.process] = { name: app.name, box: saved && saved.box || null }; save(); stage = "live"; if (early) seen(early); render(); }
    else if (r.reason === "pick") pick();
    else fail();
  }
  async function pick() { stage = "pick"; candidate = null; render(); await tell({ cmd: "pick", process: app.process }); }
  function accept(box) { prefs.apps[app.process] = { name: app.name, box }; save(); return use(app); }
  /* After a restart: the program used last, or the list. */
  function resume(same) {
    const saved = prefs.apps[prefs.current];
    return saved ? use({ process: prefs.current, name: saved.name }, same) : choose();
  }

  /* ---------- following the dictation ---------- */
  // The first content can come in the same breath as the answer to "watch".
  let early = null;
  function seen(m) {
    if (stage === "opening") early = m;
    if (stage !== "live") return;
    track.see(m, now());
    if (place && !place.copying && m.state !== "hung") {
      if (m.state !== "ok" || m.key !== place.key || !m.text.trim()) place.gone = true;
      // A slow program can take the report after the helper stopped waiting for it.
      else if (!place.gone && place.late && m.text === place.late.text) { settled(m.text, place.late.report); note(place.put ? "The report is in {app}. Read it there before you sign." : "Your dictation is back in {app}."); }
    }
    render();
  }
  setInterval(() => { const before = track.phase; if (stage === "live" && track.tick(now()).phase !== before) render(); }, 400);
  const canMake = () => stage === "live" && !A.busy() && !placing && ["ready", "found"].includes(track.phase);
  async function make() {
    if (!canMake()) return;
    const from = track, safe = S.hideIdentifiers(track.text);
    if (!safe.text) return;
    place = { process: app.process, key: track.key, now: track.text, original: track.text, put: "", copying: app.level === "clipboard" };
    const mine = place;
    track.hush();
    A.load(safe.text, { language: prefs.language, recommendations: prefs.recommendations });
    note(safe.hidden ? safe.hidden + (safe.hidden === 1 ? " identifier was" : " identifiers were") + " taken out and won't be in the report." : "");
    await A.write();
    // Stopped or failed: offer it again.
    if (place === mine && !A.answered() && track === from && track.key === mine.key && track.text === mine.now) track.phase = "ready";
    render();
  }

  /* ---------- putting the report back ---------- */
  const WHY = {
    changed: "The text in {app} is no longer the dictation this report came from, so nothing was written. Make the report again, or use Copy report.",
    missing: "The text box in {app} is closed, so nothing was written.",
    disabled: "The text box in {app} is locked, so nothing was written.", readonly: "The text box in {app} is locked, so nothing was written.",
    hung: "{app} isn't responding, so nothing was written.", toolong: "The report is too long for the text box in {app}. Nothing was written.",
    characters: "{app} can't hold a character in this report. Nothing was written. Use Copy report.",
    mismatch: "{app} didn't keep the text exactly as written. Compare it with the report, or press Undo."
  };
  let noted = { text: "", err: false };
  function note(text, err) { noted = { text: text.replace(/\{app\}/g, app ? app.name : "the app"), err: !!err }; }
  /* The box now holds this text, put there from here. No report means that the dictation was given back. */
  function settled(text, report) { place.now = text; place.put = report; place.late = null; if (report) track.put(text); else track.undone(text); }
  const here = () => stage === "live" && !!place && !place.copying && !place.gone && !track.stalled && !!app && place.process === app.process && track.state === "ok" && track.key === place.key && track.text === place.now;
  async function put(text, undo) {
    if (!here() || !text || placing || A.busy()) return;
    const mine = place; placing = true; note(""); render();
    const r = await tell({ cmd: "insert", key: mine.key, expect: mine.now, text });
    placing = false;
    if (place === mine) {
      if (typeof r.after === "string") settled(r.after, undo ? "" : text);
      else if (r.reason === "unsure") mine.late = { text: r.text, report: undo ? "" : text };
      if (r.ok) note(undo ? "Your dictation is back in {app}." : "The report is in {app}. Read it there before you sign.");
      else note(WHY[r.reason] || "I couldn't confirm that the report reached {app}. Check it there before you continue.", true);
    }
    render();
  }

  /* ---------- what is on screen ---------- */
  const el = (tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; return n; };
  function line() {
    const name = app && app.name;
    if (stage === "starting" || stage === "opening") return "Starting…";
    if (stage === "allow") return refused ? "Windows access wasn't allowed, so I can't follow your dictation. Press Continue to change that, or use All options and Copy report." : "One step before I can follow your dictation.";
    if (stage === "failed") return "The Windows helper stopped or couldn't start. Close this window and open it again. You can still use All options and Copy report.";
    if (stage === "choose") return problem;
    if (stage === "pick") return "";
    if (app.level === "clipboard") return "Copy your dictation in " + name + " (Ctrl+C). I'll pick it up. The report is then copied for you to paste.";
    if (track.stalled) return name + " isn't responding.";
    return { missing: "I don't see the text box in " + name + ". Open the report window there.", disabled: "The text box in " + name + " is locked. Open an exam to dictate.",
      readonly: "The text box in " + name + " is locked. Open an exam to dictate.", hung: name + " isn't responding.",
      blocked: name + " runs as administrator, so I can't read it. Press Show me the text box again, then use copy and paste.",
      secret: "That is a password box. Choose another one." }[track.state] || (track.phase === "dictating" ? "Dictating in " + name + "…" : "Listening to " + name + ".");
  }
  function renderApps() {
    const typed = $("side-name").value, fits = S.matchApps(typed, apps);
    $("side-apps").replaceChildren(...fits.map((a) => {
      const b = el("button"); b.type = "button";
      if (/^[A-Za-z0-9+/=]+$/.test(a.icon || "")) { const i = el("img"); i.alt = ""; i.src = "data:image/png;base64," + a.icon; b.append(i); }
      b.append(el("span", a.name)); b.addEventListener("click", () => use(a)); return b;
    }));
    if (!fits.length) $("side-apps").append(el("p", apps.length ? "No open app has that name. Open it, then press Refresh the list." : "Looking for open apps…"));
  }
  function render() {
    if (!stage) return;
    const live = stage === "live", copying = live && app.level === "clipboard", busy = A.busy();
    document.body.classList.toggle("no-report", A.empty());
    $("side-line").textContent = line(); $("side-line").hidden = !$("side-line").textContent;
    $("side-allow").hidden = stage !== "allow"; $("side-choose").hidden = stage !== "choose"; $("side-pick").hidden = stage !== "pick";
    $("side-change").hidden = !live && stage !== "pick";
    if (stage === "choose") renderApps();
    if (stage === "pick") {
      const c = candidate && candidate.level;
      $("side-found").textContent = !c ? "Go to " + app.name + " and click in the box where your dictation appears." :
        c === "clipboard" ? "I can't read that part of " + app.name + ". You can click another box, or use copy and paste." :
        "Is the outlined box in " + app.name + " the right one? If not, click the right one.";
      $("side-yes").hidden = !c || c === "clipboard";
    }
    $("side-again").hidden = !live || !(copying || ["missing", "blocked", "secret"].includes(track.state));
    const ask = live && !busy && !placing && ["ready", "found"].includes(track.phase);
    $("side-card").hidden = !ask;
    if (ask) {
      $("side-ask").textContent = track.phase === "found" ? "There is already text in " + app.name + ". Make a report from it?" : place && !A.empty() ? "New dictation. Make a new report?" : "Dictation ready. Make the report?";
      const t = track.text.trim().replace(/\s+/g, " "); $("side-text").textContent = t.length > 140 ? t.slice(0, 90) + " … " + t.slice(-40) : t;
    }
    $("side-stop").hidden = !busy;
    const text = place && !place.copying ? A.report() : "", insert = $("side-insert"), done = !!text && text === place.put;
    insert.hidden = !place || place.copying || A.empty();
    insert.textContent = done ? "In " + (app ? app.name : "") : "Put in " + (app ? app.name : "the app");
    insert.disabled = !text || done || placing || !here();
    $("side-undo").hidden = !(place && place.now !== place.original && here()); $("side-undo").disabled = placing || busy;
    let say = noted;
    // What was said about one exam must not stay on screen for the next.
    if (!say.err && text && !here() && !busy) say = done ? { text: "" } : { text: "The text in " + (app ? app.name : "the app") + " changed after this report was made, so it can't be put there. Make the report again, or use Copy report.", err: false };
    $("side-note").textContent = say.text; $("side-note").className = "side-note" + (say.err ? " err" : ""); $("side-note").hidden = !say.text || (A.empty() && !say.err);
  }

  $("side-allow-go").addEventListener("click", () => run(true));
  $("side-change").addEventListener("click", choose);
  $("side-refresh").addEventListener("click", list);
  $("side-name").addEventListener("input", renderApps);
  $("side-name").addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const f = S.matchApps($("side-name").value, apps); if ($("side-name").value.trim() && f.length) use(f[0]); });
  $("side-yes").addEventListener("click", () => { if (candidate) accept(candidate); });
  $("side-copying").addEventListener("click", () => accept({ level: "clipboard", window: "", class: "", id: "", index: 0 }));
  $("side-show").addEventListener("click", pick);
  $("side-make").addEventListener("click", make);
  $("side-later").addEventListener("click", () => { track.hush(); render(); });
  $("side-stop").addEventListener("click", () => A.stop());
  $("side-insert").addEventListener("click", () => put(A.report(), false));
  $("side-undo").addEventListener("click", () => put(place && place.original, true));
  $("side-language").addEventListener("change", (e) => { prefs.language = e.target.value; save(); });
  $("side-advice").addEventListener("change", (e) => { prefs.recommendations = e.target.checked; save(); });
  $("side-all").addEventListener("click", () => { const on = document.body.classList.toggle("show-all"); $("side-all").setAttribute("aria-pressed", String(on)); });

  /* ---------- start ---------- */
  function icon() {
    const c = el("canvas"); c.width = c.height = 256; const x = c.getContext("2d"); if (!x) return "";
    x.fillStyle = "#0a6a7e"; x.beginPath(); x.roundRect(8, 8, 240, 240, 52); x.fill();
    x.fillStyle = "#fff"; x.beginPath(); x.roundRect(70, 48, 116, 160, 14); x.fill();
    x.fillStyle = "#0a6a7e"; [86, 112, 138].forEach((y) => x.fillRect(90, y, 76, 9)); x.fillRect(90, 164, 44, 9);
    return c.toDataURL("image/png");
  }
  let refused = false, running = false;
  async function run(asked) {
    if (running) return;
    running = true;
    try { await begin(asked); } finally { running = false; }
  }
  async function begin(asked) {
    const NEED = ["full-access", "overlay"];
    refused = false;
    try {
      let has = await desktop.permissions.state();
      if (NEED.some((p) => has[p] !== "granted")) {
        if (asked) has = NEED.some((p) => has[p] === "denied") ? await desktop.permissions.manage().then(() => desktop.permissions.state()) : await desktop.permissions.request();
        // Staying on top is a comfort. Without the helper there is nothing to follow.
        if (has["full-access"] !== "granted") { refused = asked; stage = "allow"; render(); return; }
      }
    } catch (e) { refused = asked; stage = "allow"; render(); return; }
    stage = "starting"; render();
    try {
      const w = await desktop.window.setOptions(OPTIONS);
      if (w.reloading) return;
      if (!prefs.placed && w.applied === "now") { await desktop.window.place({ anchor: "top_right", margin: 8 }); prefs.placed = true; save(); }
    } catch (e) { /* an ordinary window works too */ }
    try { await startHelper(); } catch (e) { fail(); return; }
    try { await desktop.globalShortcut.register(SHORTCUT, make); } catch (e) { /* the button does the same */ }
    await resume();
  }
  async function offer() {
    const box = $("install-box"), b = $("install");
    const show = (state) => { const open = state === "installed" && desktop.install.open; if (state === "cancelled" || state === "opened") return; box.hidden = !open && state !== "available"; b.textContent = open ? "Open app" : "Install as app"; b.dataset.open = open ? "1" : ""; };
    b.addEventListener("click", () => desktop.install[b.dataset.open ? "open" : "request"]().then(show, () => {}));
    show(await desktop.install.state());
  }
  Promise.resolve().then(() => window.claude && typeof window.claude.use === "function" ? window.claude.use("desktop") : null).then(async (d) => {
    if (!d) return;
    desktop = d;
    if (!d.childProcess) { if (d.install && /Windows/.test(navigator.userAgent)) await offer(); return; }
    if (await d.os.platform() !== "win32") return;
    document.body.classList.add("is-side", "no-report"); $("side").hidden = false; $("side-privacy").hidden = false; $("page-privacy").hidden = true;
    $("side-language").value = prefs.language === "fr" ? "fr" : "en"; $("side-advice").checked = prefs.recommendations !== false;
    A.begin(); A.onChange = render; A.onHeard = (field) => { if (field === $("side-name")) { field.value = field.value.trim(); renderApps(); } };
    try { Promise.resolve(d.app.dock.setIcon(icon())).catch(() => {}); } catch (e) { /* the default icon */ }
    await run(false);
  }).catch(() => {});
})();
