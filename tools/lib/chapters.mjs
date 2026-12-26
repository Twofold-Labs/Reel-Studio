// Long videos made of chapters: each compositions/chNN.html is a complete composition for its part of the narration.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { exists, hf } from "./util.mjs";
import { files } from "./voice.mjs";
import { join, probe } from "./picture.mjs";
import { captionGroups } from "./timing.mjs";
import { loadBrief, answered } from "./intake.mjs";

const FPS = 30, id = (n) => `ch${String(n).padStart(2, "0")}`;
export const chapterFile = (dir, n) => path.join(dir, "compositions", `${id(n)}.html`);
export const hasChapters = (dir) => exists(path.join(dir, "compositions")) && fs.readdirSync(path.join(dir, "compositions")).some((f) => /^ch\d\d\.html$/.test(f));

/** [{ n, a, b, frames, first, last }] in seconds of the whole video, on exact frames. A chapter changes halfway through the pause between its lines. */
export function chapterTimes(T) {
  const nums = [...new Set(T.lines.map((l) => l.ch ?? 1))], fr = (t) => Math.round(t * FPS) / FPS, start = nums.map((n, i) => { if (!i) return 0; const k = T.lines.findIndex((l) => (l.ch ?? 1) === n); return fr((T.lines[k - 1].e + T.lines[k].s) / 2); });
  return nums.map((n, i) => { const ls = T.lines.filter((l) => (l.ch ?? 1) === n), a = start[i], b = start[i + 1] ?? fr(T.total); return { n, a, b, frames: Math.round((b - a) * FPS), first: ls[0].text, last: ls.at(-1).text }; });
}
export const chapters = (dir) => { const f = files(dir).timing; if (!exists(f)) throw new Error("the chapters come from the voice: run `reel voice` first"); return chapterTimes(JSON.parse(fs.readFileSync(f, "utf8"))); };

const put = (f, s) => { if (!exists(f) || fs.readFileSync(f, "utf8") !== s) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); } };
/** assets/chNN.js: the words and captions of each chapter, in its own time. Rewritten from the voice, so a new take moves everything. */
export function writeTimes(dir) {
  const T = JSON.parse(fs.readFileSync(files(dir).timing, "utf8")), r = (x) => +x.toFixed(3), caps = answered(loadBrief(dir), "captions") === "no" ? [] : captionGroups(T, { max: 9, chars: 46, upper: false });
  return chapters(dir).map((c) => {
    const lines = T.lines.filter((l) => (l.ch ?? 1) === c.n).map((l) => ({ id: l.id, s: r(l.s - c.a), e: r(l.e - c.a), text: l.text, words: l.words.map((w) => ({ w: w.w, s: r(w.s - c.a), e: r(w.e - c.a) })) }));
    const captions = caps.filter((g) => g.s >= c.a - 0.2 && g.s < c.b - 0.05).map((g) => ({ s: r(Math.max(0, g.s - c.a)), e: r(Math.min(c.b, g.end) - c.a), text: g.words.map((w) => w.w).join(" ") }));
    put(path.join(dir, "assets", `${id(c.n)}.js`), `// Generated from the voice. Do not edit.\nwindow.CH = ${JSON.stringify({ n: c.n, dur: r(c.b - c.a), lines, captions })};\n`); return c;
  });
}
const HELPER = `// Shared by every chapter. CH (the words and captions of this chapter) comes from chNN.js.
const same = (s) => s.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
/** When a word is spoken in this chapter: at("king"), at("king", 1) for the second time. */
const at = (word, nth = 0) => { const f = CH.lines.flatMap((l) => l.words).filter((x) => same(x.w) === same(word)); if (!f[nth]) throw new Error('"' + word + '" is not spoken in this chapter'); return f[nth].s; };
/** Captions at the bottom, timed to the voice. Call it last. */
function captions(tl, parent = document.querySelector("[data-composition-id]")) {
  const box = document.createElement("div"); box.style.cssText = "position:absolute;left:12%;right:12%;bottom:64px;height:120px;z-index:90;pointer-events:none"; parent.appendChild(box);
  CH.captions.forEach((c) => { const d = document.createElement("div"), s = document.createElement("span"); s.textContent = c.text; s.style.cssText = "background:rgba(12,14,20,.78);border-radius:14px;padding:6px 24px"; d.appendChild(s); d.style.cssText = "position:absolute;left:0;right:0;bottom:0;text-align:center;font:600 46px/1.4 var(--font-body),sans-serif;color:#fff;opacity:0"; box.appendChild(d); tl.set(d, { opacity: 1 }, c.s).set(d, { opacity: 0 }, c.e); });
}
`;
const PAGE = (c) => `<!doctype html>
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <script src="assets/vendor/gsap.min.js"></script>
    <link rel="stylesheet" href="assets/brand/tokens.css" />
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1920px; height: 1080px; overflow: hidden; }
      #root { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: var(--brand-bg); color: var(--brand-text); font-family: var(--font-body), sans-serif; }
    </style>
  </head>
  <body>
    <!-- starts "${c.first.replace(/--/g, "-")}" -->
    <div id="root" data-composition-id="${id(c.n)}" data-start="0" data-duration="${+(c.b - c.a).toFixed(3)}" data-width="1920" data-height="1080">
      <!-- TODO: the picture of this chapter. Start with something already on screen: no empty first second -->
    </div>
    <script src="assets/${id(c.n)}.js"></script>
    <script src="assets/chapter.js"></script>
    <script>
      const tl = gsap.timeline({ paused: true });
      // time everything to the words: tl.from("#map", { scale: 1.2, duration: 2 }, at("empire"));
      captions(tl);
      window.__timelines = window.__timelines || {}; window.__timelines["${id(c.n)}"] = tl;
    </script>
  </body>
</html>
`;
/** Creates the chapter files that do not exist yet. */
export function makeChapters(dir) {
  const made = [], list = writeTimes(dir); put(path.join(dir, "assets", "chapter.js"), HELPER);
  for (const c of list) { const f = chapterFile(dir, c.n); if (!exists(f)) { put(f, PAGE(c)); made.push(id(c.n)); } } return made;
}

/** What is wrong before rendering: missing files, wrong lengths, leftovers. */
export function chapterProblems(dir) {
  const out = []; let list; try { list = chapters(dir); } catch (e) { return [e.message]; }
  for (const c of list) {
    const f = chapterFile(dir, c.n); if (!exists(f)) { out.push(`compositions/${id(c.n)}.html is missing (${((c.b - c.a)).toFixed(2)} s, starts at ${c.a.toFixed(2)} s).`); continue; }
    const h = fs.readFileSync(f, "utf8"), d = Number(h.match(/data-duration="([\d.]+)"/)?.[1]);
    if (/TODO/.test(h)) out.push(`compositions/${id(c.n)}.html still contains TODO: build its picture.`); if (!d || Math.abs(d - (c.b - c.a)) > 0.5 / FPS + 1e-3) out.push(`${id(c.n)} lasts ${d || "?"} s but its narration needs ${(c.b - c.a).toFixed(3)} s.`);
  }
  return out;
}

const walk = (d) => (exists(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
/** Renders the chapters that changed, joins all of them and adds audio/mix.wav. only: chapter numbers to redo. */
export function renderChapters(dir, out, { quality = "looks", workers = 2, only, log = console.log } = {}) {
  const list = writeTimes(dir), parts = path.join(dir, "renders", "parts"); fs.mkdirSync(parts, { recursive: true });
  const shared = crypto.createHash("sha1"); for (const f of walk(path.join(dir, "assets")).filter((f) => !/[\\/]ch\d\d\.js$/.test(f)).sort()) shared.update(f + fs.statSync(f).size + Math.round(fs.statSync(f).mtimeMs)); const base = shared.digest("hex");
  const done = list.map((c) => {
    const key = crypto.createHash("sha1").update(base + quality + c.frames + fs.readFileSync(chapterFile(dir, c.n), "utf8") + fs.readFileSync(path.join(dir, "assets", `${id(c.n)}.js`), "utf8")).digest("hex").slice(0, 10), f = path.join(parts, `${id(c.n)}-${key}.mp4`);
    if (exists(f) && !only?.includes(c.n)) { log(`  ${id(c.n)}: unchanged`); return f; }
    for (const old of fs.readdirSync(parts)) if (old.startsWith(id(c.n) + "-")) fs.rmSync(path.join(parts, old));
    const t0 = Date.now(), tmp = f.replace(".mp4", ".tmp.mp4"); let r;
    for (const w of [workers, 1]) { r = hf(["render", "-c", `compositions/${id(c.n)}.html`, "-o", path.relative(dir, tmp), "-f", String(FPS), "-q", quality, "-w", String(w), "--quiet"], { cwd: dir }); if (r.code === 0 && exists(tmp)) break; }
    if (!exists(tmp)) throw new Error(`${id(c.n)} failed:\n${(r.err || r.out).slice(-900)}`);
    const n = probe(tmp).frames; if (n !== c.frames) { fs.rmSync(tmp); throw new Error(`${id(c.n)} came out with ${n} frames instead of ${c.frames}`); }
    fs.renameSync(tmp, f); log(`  ${id(c.n)}: ${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`); return f;
  });
  const mix = path.join(dir, "audio/mix.wav"); return join(done, exists(mix) ? mix : null, out);
}
