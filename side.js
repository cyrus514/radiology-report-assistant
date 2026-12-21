/* Decisions for the side window: which program was named, when a dictation is ready, and what must not be sent. No page or Windows code here. */
(function (root) {
  "use strict";
  const { fold } = root.RRWText || (typeof require !== "undefined" && (require("./text.js"), root.RRWText));

  /* ---------- "MediFilm", typed or dictated ---------- */
  const squash = (s) => fold(s).replace(/[^a-z0-9]+/g, "");
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  }
  /* Programs that fit the words, best first. No words: all of them. */
  function matchApps(words, apps) {
    const said = squash(words);
    if (!said) return apps.slice();
    const score = (name) => {
      const n = squash(name);
      if (!n) return 0;
      if (n === said) return 4;
      if (said.length > 1 && n.startsWith(said)) return 3;
      if (said.length > 2 && (n.includes(said) || (n.length > 3 && said.includes(n)))) return 2;
      return said.length > 4 && distance(said, n) <= Math.floor(n.length / 4) ? 1 : 0;
    };
    return apps.map((app, i) => ({ app, i, s: Math.max(score(app.name), score(app.process)) }))
      .filter((x) => x.s).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.app);
  }

  /* ---------- identifiers ---------- */
  const MONTH = "(?:jan|f[eé]v|feb|mar|avr|apr|mai|may|juin|jun|juil|jul|ao[uû]t|aug|sep|oct|nov|d[eé]c)[a-zûéè]*\\.?";
  const DATE = "(?:\\d{1,4}[-/. ]\\d{1,2}[-/. ]\\d{1,4}|(?:le )?\\d{1,2}(?:er)?[- ]" + MONTH + "[- ,]*\\d{4}|" + MONTH + " \\d{1,2},? \\d{4})";
  const IDENTIFIERS = [
    // Quebec health card. In small letters only with a possible birth date, or "mars 2024 2025" would be one.
    /\b(?!MARS|JUIN|AOUT)[A-Z]{4}[ -]?\d{4}[ -]?\d{4}\b/g,
    /\b(?!mars|juin|ao[uû]t)[a-z]{4}[ -]?\d\d(?:[05][1-9]|[16][0-2])[ -]?(?:0[1-9]|[12]\d|3[01])\d\d\b/gi,
    /\b\d{4}[ -]\d{3}[ -]\d{3}(?:[ -]?[A-Z]{2})?\b/g,                                           // Ontario health card
    /(?:\+?1[-. ])?(?:\(\d{3}\) ?|\b\d{3}[-. ])\d{3}[-. ]\d{4}\b/g,                             // telephone
    /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g,
    new RegExp("\\b(?:n[eé]e? le|date de naissance|date of birth|born(?: on)?|DDN|DOB|D\\.D\\.N\\.)\\s*:?\\s*" + DATE, "gi"),
    /\b(?:(?:num[eé]ro|no\.?|n°|#) (?:de |du )?)?(?:dossier|MRN|chart|file|accession|requ[eê]te|NAM|RAMQ)\s*(?:number|no\.?|n°|#|num[eé]ro)?\s*:?\s*(?!(?:19|20)\d\d(?![\d-]))(?=[A-Z-]*\d)[A-Z]{0,4}[- ]?\d[\d-]{3,}\b/gi,
    /^[ \t]*(?:nom(?: du patient| de famille)?|pr[eé]nom|patient name|name|nom,? pr[eé]nom)[ \t]*:[^\n]*$/gim
  ];
  /* Names in running text can't be recognised. The page says so. */
  function hideIdentifiers(text) {
    let hidden = 0, out = String(text || "");
    IDENTIFIERS.forEach((re) => { out = out.replace(re, () => { hidden++; return " "; }); });
    return { text: hidden ? out.replace(/[ \t]{2,}/g, " ").replace(/ +([.,;])/g, "$1").replace(/^ +| +$/gm, "").replace(/\n{3,}/g, "\n\n").trim() : out.trim(), hidden };
  }

  /* ---------- following the dictation ---------- */
  const PAUSE = 4000, SHORT = 15;
  const linesOf = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  /* How much of the inserted report is still there. Small corrections to it are not a new dictation. */
  function kept(report, now) {
    const have = new Set(linesOf(now)), lines = linesOf(report);
    return lines.length ? lines.filter((l) => have.has(l)).length / lines.length : 0;
  }
  /* phase: waiting   nothing to do
            found     there was already text when the box opened. It may be an old report, so only offer
            dictating the text is still changing
            ready     it stopped changing: ask */
  function createTracker() {
    const t = { phase: "waiting", state: "missing", key: "", text: "", inserted: null, stalled: false };
    let base = null, since = 0;
    const settle = (now) => {
      if (t.state !== "ok" || !t.text.trim() || t.text === base) t.phase = t.phase === "found" ? "found" : "waiting";
      else if (t.inserted != null && kept(t.inserted, t.text) >= 0.5) t.phase = "waiting";
      else if (t.text.trim().length < SHORT) t.phase = "dictating";
      else t.phase = now - since >= PAUSE ? "ready" : "dictating";
    };
    t.see = ({ state, key, text }, now) => {
      // A program that stalls for a moment has not closed its box. Keep what is known until it answers.
      if (state === "hung" && t.state === "ok") { t.stalled = true; return t; }
      t.stalled = false;
      const same = state === "ok" && t.state === "ok" && key === t.key;
      if (same && text === t.text) return t;
      const copied = /^copy/.test(key);
      if (state === "ok" && !same && !copied) {
        // The box just opened, or another one did. What it holds is not a new dictation.
        base = text; t.inserted = null;
        t.phase = text.trim().length >= SHORT ? "found" : "waiting";
      } else if (state === "ok") { t.phase = "dictating"; if (copied) { base = null; t.inserted = null; } }
      else t.phase = "waiting";
      t.state = state; t.key = key; t.text = state === "ok" ? text : ""; since = now;
      if (t.phase === "dictating") settle(copied ? now + PAUSE : now);
      if (copied && t.phase === "dictating" && t.text.trim().length >= SHORT) { t.phase = "ready"; since = now - PAUSE; }
      return t;
    };
    t.tick = (now) => { if (t.phase === "dictating") settle(now); return t; };
    /* "Not now", or the report is being written: quiet until the text changes again. */
    t.hush = () => { base = t.text; t.phase = "waiting"; };
    t.put = (text) => { t.text = base = t.inserted = text; t.phase = "waiting"; };
    t.undone = (text) => { t.text = base = text; t.inserted = null; t.phase = "waiting"; };
    return t;
  }

  root.RRWSide = { matchApps, hideIdentifiers, createTracker, PAUSE };
})(typeof window !== "undefined" ? window : globalThis);
