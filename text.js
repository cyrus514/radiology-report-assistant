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
    text = text.replace(/\b(?:pour cent|per cent|percent|pourcent)\b/g, "%")
      .replace(/\b(hundred) and (?=[a-z])/g, "$1 ")
      .replace(/\b(virgule|point|comma) ((?:(?:zero|one|two|three|four|five|six|seven|eight|nine|un|une|deux|trois|quatre|cinq|sept|huit|neuf)\b[ -]?){2,})/g,
        (_, point, digits) => point + " " + digits.trim().split(/[ -]/).filter(Boolean).map((w) => UNITS[w]).join("") + (digits.endsWith(" ") ? " " : ""));
    // Roman numerals and their subdivisions are meaningful after a scale
    // or level label. In "IV contrast", IV is not a number.
    const parts = text.replace(/\b(grade|stade|stage|type|category|categorie|classe|class|segment|zone|groupe|group|score|niveau|level|scale|bosniak|figo|acr|pirads|rads)s? (?:[ivx]+[a-f]?\b)(?: ?(?:-|\/|a|to|et|and|ou|or) ?[ivx]+[a-f]?\b)*/g,
      (m) => m.replace(/\b([ivx]+)([a-f]?)\b/g, (word, numeral, suffix) => ROMAN[numeral] ? ROMAN[numeral] + suffix : word)).split(/([a-z]+)/);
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
      if (joined && sum % 100 === 4 && /^vingts?$/.test(w)) { sum += 76; room = 19; continue; }
      if (w === "mille" || w === "thousand") { sum = (sum || 1) * 1000; room = 999; continue; }
      if (Object.hasOwn(HUNDRED, w)) { if (joined && sum % 1000 < 10) sum += (sum % 1000 || 1) * 100 - sum % 1000; else { flush(); if (joined) out.push(gap); sum = 100; } room = 99; continue; }
      const v = Object.hasOwn(UNITS, w) ? UNITS[w] : Object.hasOwn(TENS, w) ? TENS[w] : undefined;
      if (v !== undefined) {
        if (joined && v > 0 && v <= room) { sum += v; room = TENS[w] ? (v === 60 ? 19 : 9) : v === 10 ? 9 : 0; } // dix-sept
        else { if (joined) { flush(); out.push(gap); } sum = v; room = TENS[w] ? (v === 60 ? 19 : 9) : v === 10 ? 9 : 0; }
        continue;
      }
      if (joined) { flush(); out.push(gap); }
      out.push(Object.hasOwn(ORDINALS, w) ? String(ORDINALS[w]) : w);
    }
    flush();
    return out.join("").replace(/\b(?:moins|minus|negative) (?=\d)/g, "-").replace(/(\d) (?:virgule|point|comma) (\d)/g, "$1.$2")
      .replace(/\b(\d+) (cm|mm|centimet[a-z]*|millimet[a-z]*) et demie?\b/g, "$1.5 $2").replace(/\b(\d+) and a half (cm|mm|centimet|millimet)/g, "$1.5 $2");
  }

  const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre",
    "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  function dates(t) {
    const date = (d, m, y) => "date" + (y.length === 2 ? "20" + y : y) + m.padStart(2, "0") + d.padStart(2, "0");
    const month = (w) => String(MONTHS.indexOf(w) % 12 + 1);
    return t.replace(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/g, (_, d, m, y) => date(d, m, y))
      .replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (_, y, m, d) => date(d, m, y))
      .replace(/\b(\d{1,2})(?:er|st|nd|rd|th)? ([a-z]+),? (\d{4})\b/g, (s, d, w, y) => MONTHS.includes(w) ? date(d, month(w), y) : s)
      .replace(/\b([a-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/g, (s, w, d, y) => MONTHS.includes(w) ? date(d, month(w), y) : s);
  }

  /* Keep the unit with the value. In a chain such as 2 × 3 cm the trailing unit
     belongs to each dimension. Never carry units across report fields. */
  const UNIT = /^(?:(?: *[x×✕*–-] *|, +| +(?:by|par|sur|fois|to|a|et|and) +)-?\d+(?:[.,]\d+)?)* *-?(?:((?:cm|mm|m|ml|mg|ng|ug|g) *\/ *(?:s|h|min|ml|l|kg|dl)\b|(?:cm|mm)(?:\^?[23]|[²³]| (?:cubes?|carres?|cubed|squared))?|cc|ml|dl|l|kg|mg|g|ug|mcg|μg|µg|hu|uh|gy|mgy|sv|msv|mbq|bq|mci|kpa|mmhg|bpm|hz|mhz|ms|cmh2o|weeks?|semaines?|months?|mois|ans?|annees?|years?|jours?|days?|h|heures?|hours?|min|minutes?|secondes?|seconds?|degrees?|degres?|millilit(?:er|re)s?|milligram(?:me)?s?|(?:centi|milli)met(?:er|re)s?(?: (?:cubes?|carres?|cubed|squared))?)(?![a-z0-9²³])|([%°]))/;
  // Base unit and decimal shift. Shift the decimal before converting to
  // Number, so that equivalent values agree without rounding small changes.
  const BASE = {
    cm: ["mm", 1], cm2: ["mm2", 2], mm3: ["ml", -3], l: ["ml", 3], dl: ["ml", 2],
    kg: ["mg", 6], g: ["mg", 3], ug: ["mg", -3], gy: ["mgy", 3], sv: ["msv", 3],
    "m/s": ["mm/s", 3], "cm/s": ["mm/s", 1]
  };
  function unitName(unit) {
    return unit.replace(/centimet(?:re|er)s?/, "cm").replace(/millimet(?:re|er)s?/, "mm")
      .replace(/(?:\^?3|³| cubes?| cubed)$/, "3").replace(/(?:\^?2|²| carres?| squared)$/, "2")
      .replace(/^(?:cc|cm3|millilit(?:er|re)s?)$/, "ml").replace(/^milligram(?:me)?s?$/, "mg")
      .replace(/^(?:mcg|µg|μg)$/, "ug").replace(/^uh$/, "hu").replace(/^degre(?:e)?s?$/, "°")
      .replace(/^(?:weeks?|semaines?)$/, "week").replace(/^(?:months?|mois)$/, "month")
      .replace(/^(?:years?|ans?|annees?)$/, "year").replace(/^(?:jours?|days?)$/, "day")
      .replace(/^(?:hours?|heures?|h)$/, "hour").replace(/^seconde?s?$/, "second").replace(/^min(?:utes?)?$/, "minute").replace(/ /g, "");
  }
  function quantities(text, spoken) {
    // A separate upper-case category suffix is distinct from French "à".
    let t = fold(String(text).replace(/\b(\d+|quatre|four|deux|two|trois|three) ([A-FX])\b/g, (_, num, suffix) => (UNITS[num] || num) + suffix)).replace(/[−‑‐—]/g, "-").replace(/[ \t\u00a0\u202f]+/g, " ");
    t = t.replace(/\bscore[ -]([tz])\b/g, "$1score").replace(/\b([tz])[ -]score\b/g, "$1score")
      .replace(/\b(grade|stade|type|segment|stage|level|niveau|[tz]?score|(?:[a-z]+[- ]?)?rads) *: */g, "$1 ")
      .replace(/\b((?:bi|pi|ti|li|o|lung|cad)[- ]?rads) (?:category|categorie|score) /g, "$1 ")
      .replace(/\b(?:ti[- ]?rads )?tr *(?=[1-5]\b)/g, "tirads ");
    /* "Kellgren 3", "grade 3 de Kellgren" and "Kellgren-Lawrence grade 3" all mean the same: a value on a scale. */
    t = t.replace(/\b(?:kellgren(?:[ -](?:et |and |& ?)?lawrence)?|outerbridge|goutallier|schatzker|meyerding|pfirrmann|modic|graf|fazekas|salter[ -]harris|garden|neer|weber|hawkins|ficat|lichtman|stoller|hohl|rockwood|mayo|stanford|icrs|patte|risser)(?: (?:grade|type|stade|stage|class|classe|score))? (?=(?:[ivx]+|\d|un|one|deux|two|trois|three|quatre|four|cinq|five)\b)/g, "scale ")
      .replace(/\blr[- ]?(?=[1-5]\b)/g, "lirads ").replace(/\bfev ?1\b/g, "fev") // the 1 in FEV1 is part of its name
      .replace(/(?<!\b(?:grade|stade|stage|type|category|categorie|classe?|scale|rads) )\b(\d+)(?:ere?|i?eme|e|nde?|st|rd|th)\b/g, "$1"); // 5e, 5th
    if (spoken) {
      // "une masse" and "one nodule" are articles. Retain un/une in measures, compound numbers and grades.
      t = t.replace(/\b(?:une?|one)\b/g, (word, i, s) => {
        const before = s.slice(0, i), after = s.slice(i + word.length);
        return /(?:grade|level|niveau|stade|stage|type|segment|score|scale|classe?|categor(?:ie|y)|rads|moins|minus|negative|virgule|point|and|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|by|(?:vingts?|trente|quarante|cinquante|soixante)(?:[ -]et)?|cent|par|zero)[ -]$/.test(before)
          || /^[ -](?:virgule|point|cent|hundred|thousand|per ?cent|pour cent|demi|half|and a half|week|month|year|day|hour|minute|second\b|centi|[mc]m\b|ml\b|[mk]?g\b|milli|jour|semaine|mois|an\b|annee|heure|minute|seconde|seul|par |x |a \d)/.test(after)
          || !after.trim() ? word : "article";
      }).replace(/\b(\d+|one|une?) seconde?\b/g, "$1 seconds");
      t = wordsToDigits(t).replace(/\b(?:a|an) (day|week|month|year|hour)\b/g, "1 $1");
    }
    t = dates(t).replace(/\b([1-9]\d*)[ ,](\d{3})(?= *(?:ml|cc|mg|g|gy|mbq|hu|uh)\b)/g, "$1$2")
      .replace(/\b(cubic|square) ((?:centi|milli)met(?:re|er)s?|[cm]m)\b/g, (_, shape, unit) => unit + (shape === "cubic" ? " cubed" : " squared"))
      .replace(/\b(?:beats per minute|battements par minute)\b/g, "bpm")
      .replace(/\b(ml|mg|cm|mm|ng|ug|g|m) (?:per|par) (ml|l|kg|dl|s|h|min)\b/g, "$1/$2")
      .replace(/\b(\d{1,2})(?: *h *|:)([0-5]\d)\b(?! *(?:[mc]m|millimet|centimet))/g, (_, hour, minute) => hour + " hours" + (minute === "00" ? "" : " " + minute + " minutes"))
      .replace(/(^|[ (=:])([.,])(?=\d)/g, "$10$2")
      .replace(/\b([cdtls]) (?=\d)/g, "$1")
      .replace(/\b([cdtls])(\d+)[-/–](\d+)\b/g, "$1$2-$1$3")
      .replace(/(\d) o['’]clock\b/g, "$1 hours");
    const re = /(\b(?:date|[cdtls])|(?<![a-z0-9])(?<!\d *)-)?(\d+(?:[.,]\d+)?)/g;
    const out = []; let m;
    while ((m = re.exec(t))) {
      const prefix = m[1] || "", raw = (prefix === "-" ? "-" : "") + m[2].replace(",", ".");
      const n = Number(raw), level = prefix && prefix !== "-";
      const tail = t.slice(re.lastIndex), before = t.slice(0, m.index);
      const label = /\b(grade|scale|segment|(?:bi|pi|ti|li|o|lung|cad)[- ]?rads|rads|stage|stade|level|niveau|type|[tz]?score|zone|categorie|category|bosniak)s? $/.exec(before);
      const labelled = label && label[1].replace(/[- ]/g, "").replace(/^stade$/, "stage").replace(/^niveau$/, "level").replace(/^categorie$/, "category").replace(/^(?:grade|type|stage|category)$/, "scale");
      const index = /^, /.test(tail) && /(?:#|\b(?:nodule|lesion|mass|masse) *)$/.test(before);
      const u = !level && !labelled && !index && UNIT.exec(tail);
      // If only the first dimension has a unit, inherit it only for
      // the remaining unlabelled dimensions. An explicit unit wins.
      const leading = !u && !level && !labelled && /\d *(cm|mm|(?:centi|milli)met(?:er|re)s?)(?: *(?:x|×|by|par) *\d+(?:[.,]\d+)?)* *(?:x|×|by|par) *$/.exec(before);
      const unit = u ? unitName(u[1] || u[2]) : leading ? unitName(leading[1]) : "";
      const mm = unit === "cm" ? Number(raw + "e1") : unit === "mm" ? n : null;
      const suffix = !unit && /^[a-fx]\b/.test(tail) ? tail[0] : "";
      const [base, shift] = BASE[unit] || [unit, 0];
      const key = (level ? (prefix === "d" ? "t" : prefix) : labelled || base) + ":" + Number(raw + "e" + shift) + suffix;
      out.push({ n, mm, key, as: prefix + m[2] + suffix + (unit ? " " + unit : "") });
      // The exponent is part of the unit, not a second dictated number.
      if (u && /[23]$/.test(u[1] || "") && !/\d/.test(u[0].slice(0, -1))) re.lastIndex += u[0].length;
    }
    return out;
  }

  root.RRWText = { fold, quantities, wordsToDigits };
})(typeof window !== "undefined" ? window : globalThis);
