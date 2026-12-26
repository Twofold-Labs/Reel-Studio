// Matching a script to what the recogniser heard: numerals to words, word alignment, and real differences only.
export const norm = (x) => String(x).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const DECS = ["", "", "twenties", "thirties", "forties", "fifties", "sixties", "seventies", "eighties", "nineties"];
const ORD = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""));
const ordinal = (n) => { const w = two(n).split(" "), l = w.pop(); w.push(ORD[l] ?? (l.endsWith("y") ? l.slice(0, -1) + "ieth" : l + "th")); return w.join(" "); };

/** "1989" -> "nineteen eighty nine", "1950s" -> "nineteen fifties", "9th" -> "ninth", "200000" -> "two hundred thousand". null if not a number. */
export function numberWords(x) {
  let m = x.match(/^(\d\d)(\d\d)s$/); if (m) return `${two(+m[1])} ${+m[2] ? DECS[Math.floor(+m[2] / 10)] : "hundreds"}`;
  m = x.match(/^(\d{1,2})(st|nd|rd|th)$/); if (m) return ordinal(+m[1]);
  if (!/^\d+$/.test(x)) return null;
  const y = +x;
  if (y === 0) return "zero";
  if (y < 100) return two(y);
  if (y < 1000) return `${ONES[Math.floor(y / 100)]} hundred${y % 100 ? " and " + two(y % 100) : ""}`;
  if (y >= 2000 && y < 2010) return "two thousand" + (y % 10 ? " " + ONES[y % 10] : "");
  if (y >= 1100 && y < 2100) return `${two(Math.floor(y / 100))} ${y % 100 === 0 ? "hundred" : y % 100 < 10 ? "oh " + ONES[y % 100] : two(y % 100)}`;
  if (y < 1e6) return `${numberWords(String(Math.floor(y / 1000)))} thousand${y % 1000 ? " " + numberWords(String(y % 1000)) : ""}`;
  if (y < 1e9) return `${numberWords(String(Math.floor(y / 1e6)))} million${y % 1e6 ? " " + numberWords(String(y % 1e6)) : ""}`;
  return null;
}

/** Split one heard word into spoken words ("1989" -> 3, "longterm" -> 2 via the project's `heard` map), sharing its time evenly. */
export function expandHeard(words, heard = {}) {
  return words.flatMap((x) => {
    const k = norm(x.text), own = heard[k], parts = own ? (Array.isArray(own) ? own : String(own).split(" ")) : numberWords(k)?.split(" ");
    if (!parts || parts.length < 1) return [x];
    const d = (x.end - x.start) / parts.length;
    return parts.map((t, i) => ({ text: t, start: x.start + d * i, end: x.start + d * (i + 1) }));
  });
}

function table(A, B) {
  const n = A.length, m = B.length, D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1), D[i - 1][j] + 1, D[i][j - 1] + 1);
  return D;
}

/** Give every script token a [start, end] from the heard words. Tokens the recogniser missed are placed between their neighbours. */
export function align(tokens, words) {
  const A = tokens.map(norm), B = words.map((w) => norm(w.text)), n = A.length, m = B.length;
  if (!m) return null;
  const D = table(A, B), al = new Array(n).fill(-1);
  for (let i = n, j = m; i > 0 && j > 0;) {
    if (D[i][j] === D[i - 1][j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1)) { al[i - 1] = j - 1; i--; j--; }
    else if (D[i][j] === D[i - 1][j] + 1) i--; else j--;
  }
  const out = tokens.map((_, i) => (al[i] >= 0 ? [words[al[i]].start, words[al[i]].end] : null));
  for (let i = 0; i < n; i++) if (!out[i]) {
    let a = i - 1; while (a >= 0 && !out[a]) a--; let b = i + 1; while (b < n && !out[b]) b++;
    const s = a >= 0 ? out[a][1] : words[0].start, e = b < n ? out[b][0] : words[m - 1].end, k = b - a;
    out[i] = [s + ((e - s) * (i - a - 1 + 0.1)) / Math.max(1, k - 1 + 0.2), s + ((e - s) * (i - a)) / Math.max(1, k)];
  }
  return { out, cost: D[n][m] };
}

/** Words the script has and the voice does not (or the reverse), ignoring how numbers and joined words are spelt. */
export function differences(scriptText, words, heard = {}) {
  const flat = (list) => expandHeard(list.map((t) => ({ text: t, start: 0, end: 1 })), heard).flatMap((w) => String(w.text).split(/[\s-]+/)).map(norm).filter((x) => x && x !== "and");
  const A = flat(scriptText.replace(/[—–-]/g, " ").split(/\s+/)), B = flat(words.map((w) => w.text).join(" ").replace(/[—–-]/g, " ").split(/\s+/));
  const D = table(A, B), runs = []; let i = A.length, j = B.length, a = [], b = [];
  const flush = () => { if ((a.length || b.length) && a.join("") !== b.join("")) runs.unshift({ script: a.join(" "), heard: b.join(" ") }); a = []; b = []; };
  while (i > 0 || j > 0) {
    if (i && j && A[i - 1] === B[j - 1] && D[i][j] === D[i - 1][j - 1]) { flush(); i--; j--; }
    else if (i && j && D[i][j] === D[i - 1][j - 1] + 1) { a.unshift(A[--i]); b.unshift(B[--j]); }
    else if (i && D[i][j] === D[i - 1][j] + 1) a.unshift(A[--i]); else b.unshift(B[--j]);
  }
  flush();
  return runs;
}
