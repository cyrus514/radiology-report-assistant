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
  const SEP = "[ \\t./\\u00a0\\u202f\\u2010-\\u2013-]+";
  const DATE = "(?:\\d{6,8}|\\d{1,4}" + SEP + "\\d{1,2}" + SEP + "\\d{1,4}|(?:le )?\\d{1,2}(?:er)?" + SEP + MONTH + ",?" + SEP + "\\d{2,4}|" + "\\d{4}" + SEP + MONTH + SEP + "\\d{1,2}|" + MONTH + SEP + "\\d{1,2}(?:st|nd|rd|th)?,?" + SEP + "\\d{2,4})\\b";
  const IDENTIFIERS = [
    /^[ \t]*(?:nom(?: du patient| de famille)?|pr[eé]nom|patient name|name|nom,? pr[eé]nom)[ \t]*:[^;\r\n]*;?/gim,
    /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g,
    new RegExp("\\b(?:n[eé]e? le|date de naissance|date of birth|born(?: on)?|D\\.?(?:D\\.?)?N\\.?|D\\.?O\\.?B\\.?)\\s*:?\\s*" + DATE, "gi"),
    // Quebec. Allow card numbers starting with a month, but keep pairs of comparison years.
    /\b(?:(?:NAM|RAMQ)\s*[:#]?\s*)?(?![a-z]{4} +(?:19|20)\d\d[ -]+(?:19|20)\d\d\b)[a-z]{4}[ \u00a0\u202f‐‑–-]?\d\d[ \u00a0\u202f‐‑–-]?(?:[05][1-9]|[16][0-2])[ \u00a0\u202f‐‑–-]?(?:0[1-9]|[12]\d|3[01])[ \u00a0\u202f‐‑–-]?\d\d\b/gi,
    /\b(?:(?:NAM|RAMQ)\s*[:#]?\s*)?(?![A-Z]{4} +(?:19|20)\d\d[ -]+(?:19|20)\d\d\b)[A-Z]{4}[ \u00a0\u202f‐‑–-]?\d{4}[ \u00a0\u202f‐‑–-]?\d{4}\b/g,
    // Labelled records can contain spaces, a prefix and a check letter. Don't eat a comparison year.
    /\b(?:(?:num[eé]ro|no\.?|n[°º]|#) (?:de |du )?)?(?!dossier\s+(?:(?:de|du) )?(?:19|20)\d\d(?:-\d\d-\d\d|-(?:19|20)\d\d)?(?![\d-]))(?:dossier|MRN|chart|file|accession|requ[eê]te|NAM|RAMQ)\b\s*(?:number|no\.?|n[°º]|#|num[eé]ro)?\s*:?\s*(?:[A-Z]{1,4}[- ]?)?(?:\d{2,4}(?: (?!\d{4}-|\d+ (?:mm|cm|mL|ans)\b)\d{2,4}){1,3}|\d(?:-?\d){3,})[A-Z]?\b/gi,
    // Ontario, including compact numbers. A following exam or unit isn't a version code.
    /(?<!\bADC[ \t]+)\b(?:(?:OHIP|health card)(?: number)?\s*[:#]?\s*)?\d{4}[ \u00a0\u202f‐‑–-]?\d{3}[ \u00a0\u202f‐‑–-]?\d{3}(?!\s*(?:mm|cm|mg|mGy|HU|UH)\b)(?:[‐‑–-]?[a-z]{2}|[ \u00a0\u202f]+(?!CT\b|MR\b|US\b|XR\b|de\b|du\b|of\b|in\b|to\b|et\b)[a-z]{2})?\b/gi,
    /(?:\+?1[-. ]?)?(?:\(\d{3}\) ?|\b\d{3}[-. ‐‑–])\d{3}[-. ‐‑–]\d{4}\b(?!\s*(?:mm|cm|mg|mGy|HU|UH)\b)/gi,
    /\b1\d{10}\b/g
  ];
  /* Names in running text can't be recognised. The page says so. */
  function hideIdentifiers(text) {
    let hidden = 0, out = String(text || "");
    IDENTIFIERS.forEach((re) => { out = out.replace(re, () => { hidden++; return " "; }); });
    return { text: hidden ? out.replace(/[ \t]{2,}/g, " ").replace(/ +([.,;])/g, "$1").replace(/^ +| +$/gm, "").replace(/\n{3,}/g, "\n\n").trim() : out.trim(), hidden };
  }

  /* ---------- following the dictation ---------- */
  const PAUSE = 4000;
  const enough = (s) => s.trim().length >= 15 || (s.trim().length >= 8 && /\S\s+\S/.test(s));
  const linesOf = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  /* How much of the inserted report is still there. Small corrections to it are not a new dictation. */
  function kept(report, now) {
    const have = new Set(linesOf(now)), lines = linesOf(report);
    const size = lines.reduce((n, l) => n + l.length, 0);
    if (!size) return 0;
    if (lines.length === 1) {
      const a = lines[0], b = now.trim();
      let i = 0, j = 0;
      while (i < a.length && a[i] === b[i]) i++;
      while (i + j < Math.min(a.length, b.length) && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
      return (i + j) / Math.max(a.length, b.length);
    }
    return lines.reduce((n, l) => n + (have.has(l) ? l.length : 0), 0) / size;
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
      else if (!enough(t.text)) t.phase = "dictating";
      else t.phase = now - since >= PAUSE ? "ready" : "dictating";
    };
    t.see = ({ state, key, text, version }, now) => {
      // A program that stalls for a moment has not closed its box. Keep what is known until it answers.
      if (state === "hung" && t.state === "ok") { t.stalled = true; return t; }
      if (t.stalled) since = now;
      t.stalled = false;
      const same = state === "ok" && t.state === "ok" && key === t.key;
      const revised = same && text === t.text && version !== t.version;
      if (same && text === t.text && !revised) return t;
      t.version = version;
      const copied = /^copy/.test(key);
      if (state === "ok" && (!same || revised) && !copied) {
        // The box just opened, or another one did. What it holds is not a new dictation.
        base = text; t.inserted = null;
        t.phase = enough(text) ? "found" : "waiting";
      } else if (state === "ok") { t.phase = "dictating"; if (copied || !text.trim()) { base = null; t.inserted = null; } }
      else t.phase = "waiting";
      t.state = state; t.key = key; t.text = state === "ok" ? text : ""; since = now;
      if (t.phase === "dictating") settle(copied ? now + PAUSE : now);
      return t;
    };
    t.tick = (now) => { if (!t.stalled && t.phase === "dictating") settle(now); return t; };
    /* "Not now", or the report is being written: quiet until the text changes again. */
    t.hush = () => { base = t.text; t.phase = "waiting"; };
    t.put = (text) => { t.text = base = t.inserted = text; t.phase = "waiting"; };
    t.undone = (text) => { t.text = base = text; t.inserted = null; t.phase = "waiting"; };
    return t;
  }

  /* Corrections to a dictation leave most of its words. Another exam doesn't. */
  function related(before, now) {
    const words = (s) => s.toLowerCase().match(/[\p{L}\d]{3,}/gu) || [], have = new Set(words(now)), all = words(before);
    return before.trim() === now.trim() || (all.length > 0 && all.filter((w) => have.has(w)).length / all.length >= 0.5);
  }

  root.RRWSide = { matchApps, hideIdentifiers, createTracker, related, PAUSE };
})(typeof window !== "undefined" ? window : globalThis);
