/* Demo only. The real app runs in this frame. This file plays the parts that need a real computer:
   Windows, the dictation program's text box, and Claude's answer, which was prepared in advance. */
(function () {
  "use strict";
  const NAME = "Dictation app", PROCESS = "dictation-app";
  const say = (m) => parent.postMessage(Object.assign({ demo: true }, m), "*");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* Every showing starts fresh, with the dictation app already chosen. */
  const kept = { "rrw-side-v1": JSON.stringify({ apps: { [PROCESS]: { name: NAME, box: { level: "direct", window: "", class: "", id: "", index: 0 } } }, current: PROCESS, language: "en", recommendations: true, placed: true }) };
  const memory = { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: (k) => { delete kept[k]; } };
  try { Object.defineProperty(window, "localStorage", { value: memory }); } catch (e) { /* the browser's own storage */ }

  /* The app waits 4 seconds after the last word. Jumping to a later step moves its clock instead of waiting. */
  const clock = Date.now.bind(Date); let ahead = 0, fast = false;
  Date.now = () => clock() + ahead;

  /* ---------- the prepared answers ---------- */
  const report = (impression) => `@@REPORT
@@LANG en
@@USES mr-shoulder
@@FIT match
@@WHY The shoulder MRI template covers all dictated findings.
@@TITLE MRI of the Right Shoulder Without Contrast
@@FINDINGS
Rotator cuff: Complete tear of the supraspinatus tendon with 26 mm of retraction. Severe subscapularis tendinosis with an intrasubstance tear of the superior fibers. Mild infraspinatus tendinosis.
Muscles: Moderate fatty atrophy of the supraspinatus muscle.
Long head of biceps: Normally positioned, with mild tenosynovitis.
Labrum and capsule: Unremarkable labrum.
Acromioclavicular joint and acromion: Moderate acromioclavicular osteoarthritis.
Subacromial-subdeltoid bursa: Mild bursitis.
Bones: No fracture.
@@IMPRESSION
${impression.map((s) => "- " + s).join("\n")}
@@ADDED
@@CHECK
- “Tendon scapulaire” was read as the subscapularis, because the supraspinatus is already completely torn.
@@END`;
  const TWO = ["Complete retracted supraspinatus tendon tear with moderate fatty muscle atrophy.", "Severe subscapularis tendinosis with an intrasubstance tear."];
  const ANSWERS = [
    report(TWO.concat("Moderate acromioclavicular osteoarthritis.")),
    report(TWO) + "\n@@REMEMBER\n- At most two bullets in the conclusion.\n@@END"
  ];
  let asked = 0;
  async function sample(prompt, { signal, onText } = {}) {
    const text = ANSWERS[Math.min(asked++, ANSWERS.length - 1)];
    if (!fast) await wait(700);
    for (let i = 0; i < text.length && !fast; i += 14) {
      if (signal && signal.aborted) throw { code: "cancelled" };
      if (onText) onText({ text: text.slice(0, i) });
      await wait(45);
    }
    return { text };
  }

  /* ---------- Windows and the text box ---------- */
  const box = { text: "", version: 1, watch: 0 };
  let out = () => {};
  const send = (m) => out(JSON.stringify(m) + "\n");
  const emit = () => send({ event: "text", watch: box.watch, version: box.version, state: "ok", key: "exam-1", text: box.text });
  function answer(m) {
    const reply = (o) => send(Object.assign({ id: m.id, ok: true }, o));
    if (m.cmd === "apps") reply({ apps: [{ process: PROCESS, name: NAME }] });
    else if (m.cmd === "watch") { box.watch = m.id; reply({ level: "direct" }); emit(); say({ event: "ready" }); }
    else if (m.cmd === "check") reply({ ok: m.version === box.version && m.expect === box.text });
    else if (m.cmd === "insert") {
      if (m.expect !== box.text) { reply({ ok: false, reason: "changed" }); return; }
      box.text = m.text; say({ event: "box", text: m.text }); reply({ after: m.text, version: ++box.version });
    } else reply({});
  }
  const granted = async () => ({ "full-access": "granted", overlay: "granted", shortcuts: "granted" });
  const desktop = {
    install: { state: async () => "unavailable" },
    os: { platform: async () => "win32", homedir: async () => "C:\\demo" },
    permissions: { state: granted, request: granted, manage: async () => {} },
    window: { setOptions: async () => ({ applied: "now", reloading: false }), place: async () => ({}) },
    app: { dock: { setIcon: async () => ({}) } },
    globalShortcut: { register: async () => true },
    fs: { mkdir: async () => {}, writeFile: async () => {} },
    childProcess: { spawn: () => {
      setTimeout(() => out('{"event":"ready"}\n'), 20);
      return { stdout: { on: (_, f) => { out = f; } }, stdin: { write: async (s) => { const m = JSON.parse(s); setTimeout(() => answer(m), 5); } }, on: () => {}, kill: async () => {} };
    } }
  };
  const claude = { use: async (what) => (what === "sample" ? sample : what === "desktop" ? desktop : null) };
  try { Object.defineProperty(window, "claude", { value: claude, configurable: true }); } catch (e) { try { window.claude.use = claude.use; } catch (e2) { /* nothing to replace */ } }

  /* ---------- orders from the laptop page ---------- */
  const usable = (sel) => { const n = document.querySelector(sel); return n && n.getClientRects().length && !n.disabled ? n : null; };
  const orders = {
    fast: (m) => { fast = m.on; },
    text: (m) => { box.text = m.text; box.version++; emit(); },
    /* Wait until a control can be used, bring it into view and say where it is. */
    find: async (m) => {
      for (let i = 0; i < 400; i++) {
        const n = usable(m.sel);
        if (n) {
          const r = n.getBoundingClientRect(), high = innerHeight;
          if (r.top < 60 || r.bottom > high - 40) { scrollTo({ top: Math.max(0, scrollY + r.top - high * (m.at || 0.4)), behavior: fast ? "auto" : "smooth" }); if (!fast) await wait(650); }
          const p = n.getBoundingClientRect();
          return { x: p.left + p.width / 2, y: p.top + p.height / 2 };
        }
        if (fast && i % 10 === 0) ahead += 1000;
        await wait(50);
      }
      return { failed: true };
    },
    click: (m) => { const n = usable(m.sel); if (n) n.click(); },
    type: (m) => { const n = usable(m.sel); if (n) { n.value = m.text; n.dispatchEvent(new Event("input", { bubbles: true })); } },
    top: () => scrollTo({ top: 0, behavior: fast ? "auto" : "smooth" })
  };
  addEventListener("message", async (e) => {
    if (e.source !== parent || !e.data || !orders[e.data.order]) return;
    const result = await orders[e.data.order](e.data);
    say({ done: e.data.id, result: result || {} });
  });
})();
