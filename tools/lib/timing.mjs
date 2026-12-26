// Put narration clips on a timeline: designed pauses between spoken words, frame-exact chapters, every script word timed.
import { align, expandHeard, norm } from "./words.mjs";
const r3 = (x) => Math.round(x * 1000) / 1000;
export const PAUSE = { none: 0.08, short: 0.28, normal: 0.5, long: 0.85, beat: 1.2 };
export const pauseOf = (p, dflt) => (typeof p === "string" ? PAUSE[p] ?? dflt : p ?? dflt);

/**
 * lines: [{id, ch, text, spoken?, counts?, pause (seconds after the line), file, duration, words:[{text,start,end}]}]
 * opts:  lead (time of the first spoken word), pauseScale, minPause, chapterPauseScale, gapBefore {lineIndex: seconds}, heard,
 *        settle (after the last word), hold (quiet time at the end), chapters [{n,id,title,label}], fps
 * A pause is measured from the last spoken word to the next first word, so silence inside a clip never changes the rhythm.
 */
export function place(lines, opts = {}) {
  const { fps = 30, lead = 0.1, pauseScale = 1, minPause = 0, chapterPauseScale = pauseScale, gapBefore = {}, heard = {}, settle = 0.25, hold = 0.6 } = opts;
  const fr = (t) => Math.round(t * fps) / fps, out = [];
  let speechEnd = 0;
  lines.forEach((ln, i) => {
    const spoken = ln.spoken ?? ln.text, raw = ln.words?.length ? ln.words : [{ text: spoken, start: 0.05, end: ln.duration - 0.08 }], w = expandHeard(raw, heard);
    const first = w[0].start, last = w.at(-1).end;
    let gap = lead;
    if (i > 0) { const p = lines[i - 1].pause ?? 0.35, chg = lines[i - 1].ch !== ln.ch; gap = gapBefore[i] ?? (chg ? p * chapterPauseScale : Math.max(minPause, p * pauseScale)); }
    const clipStart = Math.max(0, (i ? speechEnd : 0) + gap - first), toks = spoken.split(/\s+/).filter(Boolean), al = align(toks, w);
    const words = toks.map((t, k) => ({ w: t, s: r3(clipStart + al.out[k][0]), e: r3(clipStart + al.out[k][1]) }));
    let k = 0;
    const cap = ln.text.split(/\s+/).filter(Boolean).map((t, ti) => {
      const n = ln.counts?.[ti] ?? (ln.spoken ? Math.max(1, t.replace(/(\w)-(?=\w)/g, "$1 ").split(/\s+/).length) : 1), a = words[Math.min(k, words.length - 1)], b = words[Math.min(k + n - 1, words.length - 1)];
      k += n; return { w: t, s: a.s, e: b.e };
    });
    out.push({ id: ln.id ?? i + 1, ch: ln.ch ?? 1, text: ln.text, s: r3(clipStart + first), e: r3(clipStart + last), clip: { file: String(ln.file).replace(/\\/g, "/"), start: r3(clipStart), dur: ln.duration }, words, cap, cost: al.cost });
    speechEnd = clipStart + last;
  });
  const holdAt = Math.ceil((speechEnd + settle) * fps - 1e-6) / fps, total = +(Math.round((holdAt + hold) * fps) / fps).toFixed(6);
  const defs = opts.chapters?.length ? opts.chapters : [{ n: 1, id: "ch01", title: "" }];
  const chapters = defs.map((c, i) => {
    const ls = out.filter((l) => l.ch === c.n), prev = out.filter((l) => l.ch === defs[i - 1]?.n);
    return { n: c.n, id: c.id, title: c.title, label: c.label ?? c.title, a: i === 0 ? 0 : fr((prev.at(-1).e + ls[0].s) / 2), s: ls[0].s, e: ls.at(-1).e, lines: [ls[0].id, ls.at(-1).id] };
  });
  chapters.forEach((c, i) => (c.b = i < chapters.length - 1 ? chapters[i + 1].a : total));
  return { fps, total, hold: holdAt, chapters, lines: out };
}

/** Short caption groups from the word times. Breaks at punctuation, long pauses, and every `max` words or `chars` letters. */
export function captionGroups(T, { max = 3, chars = 16, upper = false, keep = {} } = {}) {
  const out = [];
  for (const l of T.lines) {
    let cur = [];
    const push = () => { if (cur.length) out.push({ s: cur[0].s, e: cur.at(-1).e, line: l.id, words: cur.map((c) => ({ ...c, w: upper ? c.w.toUpperCase() : c.w })) }); cur = []; };
    l.cap.forEach((c, i) => {
      const len = cur.reduce((n, x) => n + x.w.length + 1, 0) + c.w.length;
      if (cur.length && (cur.length >= max || len > chars || c.s - cur.at(-1).e > 0.32)) push();
      cur.push(c);
      if (/[.,!?;:…]["”']?$/.test(c.w) && !/^(mr|mrs|dr|st)\.$/i.test(c.w)) push();
    });
    push();
  }
  // a caption stays up until the next one starts, or for a short moment after its last word
  out.forEach((g, i) => { const nx = out[i + 1]; g.end = r3(Math.min(nx ? nx.s : T.total, g.e + 0.45)); if (nx && nx.s - g.end < 0.12) g.end = nx.s; });
  for (const g of out) for (const w of g.words) if (keep[norm(w.w)]) w.hot = true;
  return out;
}

/** Subtitle file: whole sentences, at most 2 lines of 42 characters, at least 1 s each, never overlapping. */
export function toSrt(T, { max = 42, replace = [] } = {}) {
  const disp = (s) => replace.reduce((x, [a, b]) => x.replaceAll(a, b), s), text = (toks) => disp(toks.map((x) => x.w).join(" "));
  const wrap = (s) => {
    if (s.length <= max) return [s];
    const w = s.split(" "); let best = null;
    for (let k = 1; k < w.length; k++) { const a = w.slice(0, k).join(" "), b = w.slice(k).join(" "); if (a.length <= max && b.length <= max) { const sc = Math.abs(a.length - b.length) - (/[.?!]$/.test(w[k - 1]) ? 24 : /[,;:]$/.test(w[k - 1]) ? 8 : 0); if (!best || sc < best.sc) best = { sc, l: [a, b] }; } }
    return best ? best.l : null;
  };
  const split = (toks) => {
    if (wrap(text(toks))) return [toks];
    let best = null;
    for (let k = 2; k <= toks.length - 2; k++) { const a = text(toks.slice(0, k)), b = text(toks.slice(k)), sc = Math.abs(a.length - b.length) - (/[,;:]$/.test(toks[k - 1].w) ? 14 : 0); if (!best || sc < best.sc) best = { sc, k }; }
    return best ? [...split(toks.slice(0, best.k)), ...split(toks.slice(best.k))] : [toks];
  };
  const cues = [];
  for (const l of T.lines) {
    const sents = [], groups = []; let cur = [];
    for (const t of l.cap) { cur.push(t); if (/[.?!]["”]?$/.test(t.w)) { sents.push(cur); cur = []; } }
    if (cur.length) sents.push(cur);
    for (const s of sents) { const last = groups.at(-1); if (last && wrap(text([...last, ...s])) && s.at(-1).e - last[0].s < 6) groups[groups.length - 1] = [...last, ...s]; else groups.push(s); }
    for (const gr of groups) for (const part of split(gr)) cues.push({ s: part[0].s, e: part.at(-1).e, lines: wrap(text(part)) || [text(part)] });
  }
  cues.forEach((c) => { c.s = Math.max(0, c.s - 0.05); c.e = Math.max(c.e + 0.25, c.s + 1.0); });
  cues.forEach((c, i) => { const nx = cues[i + 1]; if (nx && c.e > nx.s - 0.04) c.e = Math.max(c.s + 0.5, nx.s - 0.04); });
  const ts = (s) => { const ms = Math.round(s * 1000), p = (x, n = 2) => String(x).padStart(n, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  return { cues, srt: cues.map((c, i) => `${i + 1}\n${ts(c.s)} --> ${ts(c.e)}\n${c.lines.join("\n")}\n`).join("\n") };
}
