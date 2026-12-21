/* The page as an installed Windows side window: choose the dictation program, follow it, ask, and put the approved report back. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const S = window.RRWSide, A = window.RRWApp;
  const KEY = "rrw-side-v1", SHORTCUT = "CmdOrCtrl+Shift+F9";
  const OPTIONS = { alwaysOnTop: true, width: 440, height: 820, minWidth: 340, minHeight: 420 };

  /* No report or dictation in these settings. */
  let prefs = { apps: {}, current: "", language: "en", recommendations: true, placed: false };
  try { prefs = Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* storage can be off */ }
  if (!prefs.apps || typeof prefs.apps !== "object") prefs.apps = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* storage can be off */ } };

  let desktop = null, child = null, stage = "", apps = [], candidate = null, app = null, track = S.createTracker(), problem = "";
  /* The dictation the report came from: which box, what it holds now, and the text to give back on Undo.
     gone: the box was closed, locked or emptied since. The same words afterwards can belong to another patient. */
  let place = null, placing = false, checking = null;
  const now = () => Date.now();

  /* ---------- the Windows helper ---------- */
  let number = 0, subscription = 0, waiting = Object.create(null), rest = "", crashes = [], started = null;
  const ascii = (s) => s.replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  function tell(message) {
    if (!child) return Promise.resolve({ ok: false, reason: "stopped" });
    const id = ++number;
    if (["stop", "watch", "pick"].includes(message.cmd)) subscription = id;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { delete waiting[id]; resolve({ ok: false, reason: "timeout" }); }, 20000);
      waiting[id] = (m) => { clearTimeout(timer); delete waiting[id]; resolve(m); };
      const stopped = () => { if (waiting[id]) waiting[id]({ ok: false, reason: "stopped" }); };
      try { Promise.resolve(child.stdin.write(ascii(JSON.stringify(Object.assign({ id }, message))) + "\n")).catch(stopped); }
      catch (e) { stopped(); }
    });
  }
  function hear(chunk) {
    const lines = (rest + chunk).split(/\r?\n/); rest = lines.pop();
    lines.forEach((line) => {
      let m; try { m = JSON.parse(line); } catch (e) { return; }
      if (!m || typeof m !== "object") return;
      if (m.event === "ready") { if (started) started(); }
      else if (m.event && m.watch !== subscription) return;
      else if (m.event === "text") seen(m);
      else if (m.event === "candidate") { if (stage === "pick" && app && m.process === app.process) { candidate = m; render(); } }
      else if (waiting[m.id]) waiting[m.id](m);
    });
  }
  async function startHelper() {
    const code = await fetch("data/helper.json").then((r) => { if (!r.ok) throw new Error("helper"); return r.json(); });
    const folder = await desktop.os.homedir() + "\\.radiology-report-assistant", file = folder + "\\helper.ps1";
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
    return mine;
  }
  async function restart() {
    const previous = stage, chosen = app;
    if (place) place.gone = true;
    stage = "starting"; candidate = null; track = S.createTracker(); render();
    crashes = crashes.filter((at) => now() - at < 600000).concat(now());
    if (crashes.length > 3) { fail(); return; }
    try {
      if (await startHelper() !== child) return;
      if (previous === "pick") pick();
      else if (chosen && previous !== "choose") use(chosen, true);
      else choose();
    } catch (e) { fail(); }
  }
  function fail() {
    A.voice = null; stage = "failed"; render();
    if (child) { const c = child; child = null; try { Promise.resolve(c.kill()).catch(() => {}); } catch (e) { /* already stopped */ } }
  }

  /* ---------- choosing the program and its box ---------- */
  let listing = 0, choosing = false;
  async function choose() {
    if (placing) return;
    stage = "choose"; candidate = null; app = null; place = null; note(""); $("side-name").value = ""; render();
    tell({ cmd: "stop" });
    await list();
  }
  async function list() {
    const mine = ++listing;
    const r = await tell({ cmd: "apps" });
    if (stage !== "choose" || mine !== listing) return;
    if (r.ok) apps = r.apps;
    problem = r.ok ? "" : "The list of open apps didn't load. Press Refresh the list.";
    render();
  }
  async function select(chosen) {
    if (stage !== "choose" || choosing) return;
    choosing = true;
    const mine = child;
    try {
      if (A.recording() && !await A.endDictation()) { problem = "Stop the microphone before choosing an app."; render(); return; }
      if (mine === child && stage === "choose") use(chosen);
    } finally { choosing = false; }
  }
  async function use(chosen, same, selection) {
    const mine = app = { process: chosen.process, name: chosen.name };
    const saved = prefs.apps[app.process], box = selection ? selection.box : saved && saved.box;
    track = S.createTracker(); early = []; if (!same) { place = null; note(""); } stage = "opening"; render();
    const r = await tell({ cmd: "watch", process: app.process, box, pickKey: selection && selection.key, remembered: !selection && !!box });
    if (app !== mine || stage !== "opening") return;
    if (r.ok) {
      app.level = r.level; prefs.current = app.process; prefs.apps[app.process] = { name: app.name, box: box || null }; save();
      stage = "live"; early.forEach(seen); early = []; render();
    } else if (r.reason === "pick") pick();
    else fail();
  }
  async function pick() {
    if (!app || placing) return;
    stage = "pick"; candidate = null; render();
    const reply = tell({ cmd: "pick", process: app.process }), mine = subscription;
    if (!(await reply).ok && stage === "pick" && subscription === mine) fail();
  }
  function accept(selection) { if (stage === "pick" && selection) use(app, false, selection); }
  function resume() {
    const saved = prefs.apps[prefs.current];
    return saved ? use({ process: prefs.current, name: saved.name }) : choose();
  }

  /* ---------- following the dictation ---------- */
  // The first content can come in the same breath as the answer to "watch".
  let early = [], during = [];
  function seen(m) {
    if (stage === "opening") { early.push(m); return; }
    if (stage !== "live" || !Number.isInteger(m.version) || m.version < track.version) return;
    if (placing) { during.push(m); return; }
    track.see(m, now());
    if (place && !place.gone && !place.copying && m.state !== "hung") {
      if (m.key !== place.key || m.state !== "ok") place.gone = true;
      else if (place.late && m.state === "ok" && m.text === place.late.text) {
        settled(m.text, place.late.report, m.version);
        note(place.put ? "The report is in {app}. Read it there before you sign." : "Your dictation is back in {app}.");
      } else if (m.state === "ok" && (m.version !== place.version || m.text !== place.now)) place.gone = true;
    }
    render();
  }
  setInterval(() => { const before = track.phase; if (stage === "live" && track.tick(now()).phase !== before) render(); }, 400);
  const canMake = () => stage === "live" && !A.busy() && !A.recording() && !placing && !track.stalled && ["ready", "found"].includes(track.phase);
  async function make() {
    if (!canMake() || checking) return;
    const from = track, version = track.version, safe = S.hideIdentifiers(track.text);
    if (!safe.text) { $("side-line").hidden = false; $("side-line").textContent = "Only identifiers were found. Add the findings first."; return; }
    if (app.level !== "clipboard") {
      const request = checking = tell({ cmd: "check", key: track.key, version, expect: track.text });
      render();
      const r = await request;
      if (checking !== request) return;
      checking = null; render();
      if (!canMake() || from !== track || track.version !== version) return;
      if (!r.ok) { $("side-line").textContent = "The box changed or couldn't be checked. Nothing was sent. Try again."; return; }
    }
    place = { source: safe.text, process: app.process, key: track.key, version: track.version, now: track.text, original: track.text, put: "", copying: app.level === "clipboard" };
    const mine = place;
    track.hush();
    A.load(safe.text, { language: prefs.language, recommendations: prefs.recommendations });
    note(safe.hidden ? safe.hidden + (safe.hidden === 1 ? " possible identifier was" : " possible identifiers were") + " taken out. Check the findings." : "");
    await A.write();
    // Stopped or failed: offer it again.
    if (place === mine && !mine.gone && !A.answered() && track === from && track.key === mine.key && track.text === mine.now) track.phase = "ready";
    render();
  }

  /* ---------- putting the report back ---------- */
  const WHY = {
    changed: "The box changed or the request expired, so nothing was written. Check the exam and make the report again, or use Copy report.",
    missing: "The text box in {app} is closed, so nothing was written.",
    disabled: "The text box in {app} is locked, so nothing was written.", readonly: "The text box in {app} is locked, so nothing was written.",
    hung: "{app} isn't responding, so nothing was written.", toolong: "The report is too long for the text box in {app}. Nothing was written.",
    characters: "{app} can't hold a character in this report. Nothing was written. Use Copy report.",
    look: "The text in {app} differs in capitals or spacing from what was sent. Read it there, or press Undo.",
    mismatch: "The text in {app} isn't the report that was sent. Check it there before you continue. Undo here is off."
  };
  let noted = { text: "", err: false };
  function note(text, err) { noted = { text: text.replace(/\{app\}/g, app ? app.name : "the app"), err: !!err }; }
  /* The box now holds this text, put there from here. No report means that the dictation was given back. */
  function settled(text, report, version) {
    track.version = place.version = version; place.now = text; place.put = report; place.late = null;
    if (report) track.put(text); else track.undone(text);
  }
  const here = () => stage === "live" && !!place && !place.copying && !place.gone && !place.late && !track.stalled && !!app && place.process === app.process && track.state === "ok" && track.key === place.key && track.version === place.version && track.text === place.now;
  const sameSource = () => place && S.related(place.source, $("findings").value);
  async function put(text, undo) {
    if (!here() || (!undo && !sameSource()) || !text || placing || A.busy()) return;
    const mine = place; placing = true; note(""); render();
    const r = await tell({ cmd: "insert", key: mine.key, version: mine.version, deadline: now() + 12000, expect: mine.now, text });
    placing = false;
    if (place === mine) {
      if (!mine.gone && typeof r.after === "string" && r.version > mine.version) {
        settled(r.after, undo ? "" : text, r.version);
        if (!r.ok) note(WHY.look, true);
        else note(undo ? "Your dictation is back in {app}." : "The report is in {app}. Read it there before you sign.");
      } else {
        if (r.reason === "unsure") mine.late = { text: r.text, report: undo ? "" : text };
        else if (!["toolong", "characters", "hung"].includes(r.reason)) mine.gone = true;
        if (r.reason === "changed" && !mine.put && track.state === "ok") track.phase = "found";
        note(WHY[r.reason] || "I couldn't confirm the change in {app}. It may arrive late. Check there before continuing.", true);
      }
    }
    during.forEach(seen); during = [];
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
    if (checking) return "Checking the dictation in " + name + "…";
    if (placing) return "Writing in " + name + ". Wait a moment before editing or switching exams.";
    if (app.level === "clipboard") return "Copy your dictation in " + name + " (Ctrl+C). I'll pick it up. After review, press Copy report and paste it there.";
    if (track.stalled) return name + " isn't responding.";
    return { missing: "I don't see the text box in " + name + ". Open the report window there.", disabled: "The text box in " + name + " is locked. Open an exam to dictate.",
      readonly: "The text box in " + name + " is locked. Open an exam to dictate.", hung: name + " isn't responding.",
      ambiguous: "More than one box may match. Press Show me the text box again.",
      toolong: "There is too much text to read. Use copy and paste.",
      blocked: "I can't read this box. Press Show me the text box again, then use copy and paste.",
      secret: "That is a password box. Choose another one." }[track.state] || (track.phase === "dictating" ? "Dictating in " + name + "…" : "Listening to " + name + ".");
  }
  function renderApps() {
    const typed = $("side-name").value, fits = S.matchApps(typed, apps);
    $("side-apps").replaceChildren(...fits.map((a) => {
      const b = el("button"); b.type = "button";
      if (/^[A-Za-z0-9+/=]+$/.test(a.icon || "")) { const i = el("img"); i.alt = ""; i.src = "data:image/png;base64," + a.icon; b.append(i); }
      b.append(el("span", a.name)); b.addEventListener("click", () => select(a)); return b;
    }));
    if (!fits.length) $("side-apps").append(el("p", apps.length ? "No open app has that name. Open it, then press Refresh the list." : "Looking for open apps…"));
  }
  function render() {
    if (!stage) return;
    const live = stage === "live", busy = A.busy();
    document.body.classList.toggle("no-report", A.empty());
    $("side-line").textContent = line(); $("side-line").hidden = !$("side-line").textContent;
    $("side-allow").hidden = stage !== "allow"; $("side-choose").hidden = stage !== "choose"; $("side-pick").hidden = stage !== "pick";
    $("side-change").hidden = placing || (!live && stage !== "pick");
    if (stage === "choose") renderApps();
    if (stage === "pick") {
      const c = candidate && candidate.box.level;
      $("side-found").textContent = !c ? "Go to " + app.name + " and click in the box where your dictation appears." :
        c === "clipboard" ? "I can't read that part of " + app.name + ". You can click another box, or use copy and paste." :
        "Is the outlined box in " + app.name + " the right one? If not, click the right one.";
      $("side-yes").hidden = !c || c === "clipboard";
    }
    $("side-again").hidden = !live || placing;
    const ask = canMake() && !checking;
    $("side-card").hidden = !ask;
    if (ask) {
      $("side-ask").textContent = track.phase === "found" ? "There is already text in " + app.name + ". Make a report from it?" : place && !A.empty() ? "New dictation. Make a new report?" : "Dictation ready. Make the report?";
      if (!A.empty() || $("reply").value) $("side-ask").textContent += " This replaces the draft and feedback here.";
      const t = track.text.trim().replace(/\s+/g, " "); $("side-text").textContent = t.length > 140 ? t.slice(0, 90) + " … " + t.slice(-40) : t;
    }
    $("side-stop").hidden = !busy && !checking;
    $("clear").disabled = $("example").disabled = placing;
    const text = place && !place.copying ? A.report() : "", insert = $("side-insert"), done = !!text && text === place.put;
    insert.hidden = !place || place.copying || A.empty();
    insert.textContent = done && here() && sameSource() ? "In " + (app ? app.name : "") : "Put in " + (app ? app.name : "the app");
    insert.disabled = !text || done || placing || !here() || !sameSource();
    $("side-undo").hidden = !(place && place.now !== place.original && here()); $("side-undo").disabled = placing || busy;
    let say = noted;
    // What was said about one exam must not stay on screen for the next.
    if (!say.err && text && !here() && !busy) say = { text: "The box changed or can't be checked. Put in and Undo are off. Make the report again, or use Copy report.", err: false };
    if (!say.err && text && here() && !sameSource()) say = { text: "The findings here changed. Use Copy report or make a new report from the app." };
    const recover = place && !place.copying && (place.gone || place.late) && (place.put || say.err);
    $("side-original").hidden = !recover;
    if (!recover) $("side-original").open = false;
    $("side-recovery").textContent = recover ? place.original : "";
    $("side-note").textContent = say.text; $("side-note").className = "side-note" + (say.err ? " err" : ""); $("side-note").hidden = !say.text || (A.empty() && !say.err);
  }

  $("side-allow-go").addEventListener("click", () => run(true));
  $("side-change").addEventListener("click", choose);
  $("side-refresh").addEventListener("click", list);
  $("side-name").addEventListener("input", renderApps);
  $("side-name").addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const f = S.matchApps($("side-name").value, apps); if ($("side-name").value.trim() && f.length) select(f[0]); });
  $("side-yes").addEventListener("click", () => { if (candidate) accept(candidate); });
  $("side-copying").addEventListener("click", () => accept({ box: { level: "clipboard", window: "", class: "", id: "", index: 0 } }));
  $("side-show").addEventListener("click", pick);
  $("side-make").addEventListener("click", make);
  $("side-later").addEventListener("click", () => { track.hush(); render(); });
  $("side-stop").addEventListener("click", () => { checking = null; A.stop(); render(); });
  document.body.addEventListener("input", () => { if (checking) { checking = null; render(); } });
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
        if (asked) {
          if (has["full-access"] === "denied") await desktop.permissions.manage();
          else await desktop.permissions.request();
          has = await desktop.permissions.state();
        }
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
    try { if (await startHelper() !== child) return; } catch (e) { fail(); return; }
    try { Promise.resolve(desktop.globalShortcut.register(SHORTCUT, make)).catch(() => {}); } catch (e) { /* the button does the same */ }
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
    A.begin(); A.onChange = render;
    A.onReset = () => { checking = null; place = null; note(""); if (track.state === "ok" && track.text.trim()) track.phase = "found"; };
    A.onHeard = (field) => { if (field === $("side-name")) { field.value = field.value.trim(); renderApps(); } };
    try { Promise.resolve(d.app.dock.setIcon(icon())).catch(() => {}); } catch (e) { /* the default icon */ }
    await run(false);
  }).catch(() => {});
})();
