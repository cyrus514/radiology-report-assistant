/* One way to clean text and read numbers, shared by the matcher, the report check and the library search. */
(function (root) {
  "use strict";

  /* Lowercase, no accents, joined letters split: "Œsophage fœtal" becomes "oesophage foetal". */
  const fold = (s) => String(s == null ? "" : s).replace(/[œŒ]/g, "oe").replace(/[æÆ]/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  /* ---------- numbers ---------- */
  const UNITS = { zero: 0, un: 1, une: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6, sept: 7, seven: 7, huit: 8, eight: 8, neuf: 9, nine: 9, dix: 10, ten: 10, onze: 11, eleven: 11, douze: 12, twelve: 12, treize: 13, thirteen: 13, quatorze: 14, fourteen: 14, quinze: 15, fifteen: 15, seize: 16, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { vingt: 20, vingts: 20, twenty: 20, trente: 30, thirty: 30, quarante: 40, forty: 40, cinquante: 50, fifty: 50, soixante: 60, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const HUNDRED = { cent: 100, cents: 100, hundred: 100 };
  const ORDINALS = { premier: 1, premiere: 1, first: 1, deuxieme: 2, seconde: 2, second: 2, troisieme: 3, third: 3, quatrieme: 4, fourth: 4, cinquieme: 5, fifth: 5, sixieme: 6, sixth: 6, septieme: 7, seventh: 7, huitieme: 8, eighth: 8, neuvieme: 9, ninth: 9, dixieme: 10, tenth: 10, onzieme: 11, eleventh: 11, douzieme: 12, twelfth: 12 };
  const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

  /* "vingt-cinq" becomes 25, "un virgule huit" 1.8, "grade III" grade 3. Expects folded text. */
  function wordsToDigits(text) {
    const parts = text.replace(/\b(grade|stade|stage|type|category|categorie|classe|class|segment|zone|groupe|group|score)s? (?:i{1,3}|iv|vi{0,3}|ix|x)\b(?: ?(?:-|\/|a|to|et|and|ou|or) ?(?:i{1,3}|iv|vi{0,3}|ix|x)\b)*/g, (m, label) => label + m.slice(m.indexOf(" ")).replace(/\b[ivx]+\b/g, (r) => ROMAN[r])).split(/([a-z]+)/);
    const out = [];
    let sum = null, room = 0; // room: the largest number that can still be added to what was said so far
    const flush = () => { if (sum !== null) out.push(String(sum)); sum = null; room = 0; };
    let gap = "";
    for (let i = 0; i < parts.length; i++) {
      const w = parts[i];
      if (i % 2 === 0) { // what stands between two words
        if (sum !== null && /^[ -]$/.test(w)) gap = w; else { flush(); out.push(w); gap = ""; }
        continue;
      }
      const joined = sum !== null;
      if (joined && w === "et" && sum >= 20 && /^[ -]$/.test(parts[i + 1] || "") && /^(un|une|onze)$/.test(parts[i + 2] || "")) { i++; continue; }
      if (joined && sum === 4 && /^vingts?$/.test(w)) { sum = 80; room = 19; continue; }
      if (w in HUNDRED) { if (joined && sum < 10) sum *= 100; else { flush(); if (joined) out.push(gap); sum = 100; } room = 99; continue; }
      const v = UNITS[w] !== undefined ? UNITS[w] : TENS[w];
      if (v !== undefined) {
        if (joined && v <= room) { sum += v; room = TENS[w] ? (v === 60 ? 19 : 9) : v === 10 ? 9 : 0; } // dix-sept
        else { if (joined) { flush(); out.push(gap); } sum = v; room = TENS[w] ? (v === 60 ? 19 : 9) : v === 10 ? 9 : 0; }
        continue;
      }
      if (joined) { flush(); out.push(gap); }
      out.push(ORDINALS[w] !== undefined ? String(ORDINALS[w]) : w);
    }
    flush();
    return out.join("").replace(/(\d) (?:virgule|point|comma) (\d)/g, "$1.$2")
      .replace(/\b(\d+) (cm|mm|centimet[a-z]*|millimet[a-z]*) et demie?\b/g, "$1.5 $2").replace(/\b(\d+) and a half (cm|mm|centimet|millimet)/g, "$1.5 $2");
  }

  /* Every number in a text: {n, mm, as}. mm is the size in millimetres when it was given in mm or cm.
     In "2 x 3 cm" and "2 à 3 mm" the unit belongs to both numbers. In "L4" the number is never a size. */
  function quantities(text, spoken) {
    let t = fold(text);
    if (spoken) t = wordsToDigits(t);
    t = t.replace(/(\d)[ ,.\u00a0\u202f](\d{3})(?=\s*(?:ml|cc|mg|g|gy|mbq|hu|uh)\b)/g, "$1$2"); // 1,200 mL
    const re = /(\b[cdtls])?(\d+(?:[.,]\d+)?)(?:(?=(?:\s*(?:x|by|par|sur|fois|to|a|-|–)\s*\d+(?:[.,]\d+)?)*\s*-?(cm|mm|centim[a-z]*|millim[a-z]*)(?![a-z0-9²³]|\s*(?:cube|cubic|carre|square)))|)/g;
    const out = []; let m;
    while ((m = re.exec(t))) {
      const n = parseFloat(m[2].replace(",", ".")), cm = m[3] && m[3][0] === "c", size = m[3] && !m[1];
      out.push({ n, mm: size ? Math.round(n * (cm ? 10 : 1) * 100) / 100 : null, as: m[2] + (size ? (cm ? " cm" : " mm") : "") });
    }
    return out;
  }

  root.RRWText = { fold, quantities, wordsToDigits };
})(typeof window !== "undefined" ? window : globalThis);
