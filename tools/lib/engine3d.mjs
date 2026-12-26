// `reel` side of the 3D engine: collects the film's data, renders it in resumable parts, and checks it by measuring real frames.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import YAML from "yaml";
import { ROOT, exists, getPath } from "./util.mjs";
import { Brand } from "./brand.mjs";
import { FORMATS } from "./formats.mjs";
import { files } from "./voice.mjs";
import { captionGroups } from "./timing.mjs";
import { loadType, SPEECH } from "./story.mjs";
import { join, sheet as contactSheet } from "./picture.mjs";
import * as R from "../../engines/3d/render.mjs";

/** Everything the page needs. film.yaml (optional): {duration, captions: {max, chars, hot: [words], y, size, upper}, camera: {fov}} */
export function filmData(dir, brief) {
  const brand = new Brand(brief.brand), F = FORMATS[getPath(brief, "format.preset", "reel_9x16")], cf = path.join(dir, "film.yaml"), conf = exists(cf) ? YAML.parse(fs.readFileSync(cf, "utf8")) ?? {} : {}, tf = files(dir).timing, timing = exists(tf) ? JSON.parse(fs.readFileSync(tf, "utf8")) : null;
  const fps = 30, C = conf.captions ?? {}, k = F.w / 1080, hot = Object.fromEntries((C.hot ?? []).map((w) => [String(w).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, ""), true]));
  const captions = timing && getPath(brief, "captions") !== "no" ? captionGroups(timing, { max: C.max ?? 3, chars: C.chars ?? 15, upper: C.upper ?? true, keep: hot }) : [];
  for (const g of captions) for (const w of g.words) w.w = w.w.replace(/[,;:]$/, "").replace(/([^.…])\.$/, "$1"); // commas and full stops add nothing at this size
  let env = null; const nv = path.join(dir, "audio/narration.wav"); if (exists(nv)) { const r = spawnSync("ffmpeg", ["-v", "error", "-i", nv, "-ac", "1", "-ar", "12000", "-f", "s16le", "-"], { maxBuffer: 1 << 28 }), a = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 1), n = 12000 / fps; env = Array.from({ length: Math.ceil(a.length / n) }, (_, i) => { let s = 0, c = 0; for (let j = Math.floor(i * n); j < Math.min(a.length, (i + 1) * n); j++) { s += a[j] * a[j]; c++; } return +(Math.sqrt(s / (c || 1)) / 32768).toFixed(4); }); }
  const film = { w: F.w, h: F.h, fps, dur: conf.duration ?? timing?.total ?? Number(brief.duration), safe: F.safe, camera: conf.camera, style: { size: (C.size ?? 104) * k, y: C.y ?? 0.7, margin: Math.max(F.safe.side, 60), hot: C.colour ?? brand.get("palette")?.caption }, timing, captions, env, brand: { colors: brand.get("colors"), palette: brand.get("palette") ?? {}, characters: brand.get("characters") ?? {}, name: brand.name } };
  film.dur = Math.round(film.dur * fps) / fps; return { film, fonts: { head: brand.resolve(conf.captions?.font ?? brand.get("fonts", "heading")), body: brand.resolve(brand.get("fonts", "body")), brand: path.join(ROOT, "brands", brief.brand) }, F, conf };
}
const run = (dir, brief, work, scale) => { const { film, fonts, F } = filmData(dir, brief); if (!exists(path.join(dir, "film.js"))) throw new Error("No film.js yet: run `reel scaffold` first."); return R.open(dir, film, fonts, (p) => work(p, film, F), { scale }); };

export const stills = (dir, brief, times, out, { cols = 6, w = 320, scale = 0.5 } = {}) => run(dir, brief, async (p, film) => { const im = []; for (const t of times) im.push({ label: t.toFixed(2), input: await R.shot(p, Math.min(t, film.dur - 1 / film.fps), 90) }); return contactSheet(im, out, { cols, w, ratio: film.h / film.w }); }, scale);
export const still = (dir, brief, t, out) => run(dir, brief, async (p) => { fs.writeFileSync(out, await R.shot(p, t, 100, "png")); return out; }, 1);

/** Renders in parts of 5 s. A part is kept if nothing it depends on changed, so a stopped render carries on where it was. */
export async function render3d(dir, brief, out, { draft = false, workers = 2, from, to, log = console.log } = {}) {
  const { film, F } = filmData(dir, brief), n = Math.round(film.dur * film.fps), pdir = path.join(dir, "renders", "parts"); fs.mkdirSync(pdir, { recursive: true });
  const eng = path.join(ROOT, "engines/3d"), bs = path.join(ROOT, "brands", brief.brand, "sets"), src = [...(exists(bs) ? fs.readdirSync(bs).filter((f) => f.endsWith(".js")).map((f) => path.join(bs, f)) : []), ...fs.readdirSync(eng).filter((f) => /\.(js|html)$/.test(f)).map((f) => path.join(eng, f)), ...fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => path.join(dir, f))], key = crypto.createHash("sha256").update(JSON.stringify(film)).update(src.map((f) => fs.readFileSync(f)).join("\n")).update(String(draft)).digest("hex").slice(0, 10);
  const f0 = Math.round((from ?? 0) * film.fps), f1 = Math.min(n, Math.round((to ?? film.dur) * film.fps)), size = 5 * film.fps, todo = []; for (let a = f0; a < f1; a += size) todo.push([a, Math.min(f1, a + size)]);
  for (const f of fs.readdirSync(pdir)) if (/^p\d+-\d+-[0-9a-f]{10}\.mp4$/.test(f) && !f.includes(key)) fs.rmSync(path.join(pdir, f)); // parts of an older version of this film
  const name = ([a, b]) => path.join(pdir, `p${String(a).padStart(6, "0")}-${String(b).padStart(6, "0")}-${key}.mp4`), left = todo.filter((x) => !exists(name(x))); let k = 0; if (left.length < todo.length) log(`  ${todo.length - left.length} of ${todo.length} parts are already done`);
  const W = draft ? Math.round(F.w / 4) * 2 : F.w, H = draft ? Math.round(F.h / 4) * 2 : F.h;
  await Promise.all(Array.from({ length: Math.min(workers, left.length) }, () => run(dir, brief, async (p) => { while (left.length) { const x = left.shift(), tmp = name(x).replace(".mp4", ".tmp.mp4"); await R.clip(p, film, x[0], x[1], tmp, { crf: draft ? 24 : 16, W, H }); fs.renameSync(tmp, name(x)); log(`  part ${++k} done (${(x[0] / film.fps).toFixed(0)}-${(x[1] / film.fps).toFixed(0)} s)`); } }, draft ? 0.5 : 1)));
  const mix = path.join(dir, "audio/mix.wav"); return join(todo.map(name), exists(mix) && !f0 && f1 === n ? mix : null, out, f1 - f0);
}

const median = (a) => { a = [...a].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
/** How much the picture moves between neighbouring moments of a shot (0 = frozen), for the whole film and for each shot. Cuts do not count. */
export function movement(rows) {
  const by = new Map(), all = []; rows.forEach((r, i) => { const p = rows[i - 1]; if (!p?.small || p.shot !== r.shot || !r.small) return; let d = 0; for (let k = 0; k < r.small.length; k++) d += Math.abs(r.small[k] - p.small[k]); d = (d / r.small.length) * (1 / 15 / (r.t - p.t)); all.push(d); if (!by.has(r.shot)) by.set(r.shot, { name: r.name, from: p.t, v: [] }); by.get(r.shot).v.push(d); });
  return { film: median(all), shots: [...by.values()].map((s) => ({ name: s.name, from: s.from, seconds: s.v.length * 0.1, value: median(s.v) })) };
}
/** Measures a film every `step` seconds and reports what a viewer would notice. Pure on its input, so it can be tested on broken scenes. */
export function judge(rows, { w, h, safe, pace = {}, fps = 30 }) {
  const out = [], add = (level, msg) => out.push({ level, msg }), seen = new Set(), once = (k, l, m) => { if (!seen.has(k)) { seen.add(k); add(l, m); } }, s = (t) => t.toFixed(1) + " s";
  const hit = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; let cut = {}, lastFaces = "", changed = 0;
  rows.forEach((r, i) => {
    const p = rows[i - 1], same = p && p.shot === r.shot && r.t - p.t < 0.3;
    for (const a of r.people.filter((x) => x.key && x.front)) {
      const [x, y, q] = a.face, box = [x - q * 0.8, y - q * 0.75, x + q * 0.8, y + q * 0.75], on = x > -q * 0.5 && x < w + q * 0.5 && y > -q * 0.5 && y < h + q * 0.5;
      const id = r.shot + a.name; cut[id] = on && q > w * 0.03 && (box[0] < 0 || box[2] > w || box[1] < 0) ? (cut[id] ?? 0) + 1 : 0; // passing through the edge is fine, staying there is not
      if (cut[id] >= 6) once(`cut${r.shot}${a.name}`, "warn", `${a.name}'s face is cut off by the edge at ${s(r.t)} (shot '${r.name}').`);
      if (on && hit(r.caption, [x - q * 0.62, y - q * 0.55, x + q * 0.62, y + q * 0.72])) once(`cap${r.shot}${a.name}`, "warn", `The caption "${r.captionText}" covers ${a.name}'s face at ${s(r.t)}.`);
      if (on && hit(r.big, [x - q * 0.62, y - q * 0.55, x + q * 0.62, y + q * 0.72])) once(`big${r.shot}${a.name}`, "warn", `Large text covers ${a.name}'s face at ${s(r.t)}.`);
      const b = same && p.people.find((o) => o.name === a.name); if (b && !a.air && !b.air) a.feet.forEach((f, k) => { const g = b.feet[k]; if (!f.planted || !g.planted) return; const d = Math.hypot(f.at[0] - g.at[0], f.at[2] - g.at[2]) / (r.t - p.t); if (d > 0.35) once(`feet${r.shot}${a.name}`, "warn", `${a.name}'s feet slide at ${s(r.t)} (${d.toFixed(1)} units a second while planted). Move them with walk().`); });
    }
    if (r.blocked > 0.3) once(`near${r.shot}`, "warn", `Something solid is right in front of the camera at ${s(r.t)} (shot '${r.name}').`);
    if (r.caption) { if (r.caption[0] < 8 || r.caption[2] > w - 8) once(`capw${r.captionText}`, "warn", `The caption "${r.captionText}" runs off the side at ${s(r.t)}.`); if (r.caption[3] > h - safe.bottom || r.caption[1] < safe.top) once("caps", "warn", `Captions sit under the app's buttons at ${s(r.t)}: keep them between ${safe.top} and ${h - safe.bottom} px.`); }
    if (same && r.smooth && p.smooth) { const n = rows[i + 1], v = (a, b) => Math.hypot(...a.eye.map((e, k) => e - b.eye[k])) / Math.abs(a.t - b.t), turn = (a, b) => (Math.acos(Math.min(1, a.dir.reduce((m, d, k) => m + d * b.dir[k], 0))) * 57.3) / Math.abs(a.t - b.t); if (n && n.shot === r.shot && n.t - r.t < 0.3) { const a1 = v(r, p), a2 = v(n, r), t1 = turn(r, p), t2 = turn(n, r); if (Math.abs(a2 - a1) > 14 || Math.abs(t2 - t1) > 95) once(`jerk${r.shot}`, "warn", `The camera jerks at ${s(r.t)} (shot '${r.name}'). Ease the move, or cut.`); } }
    const f = r.shot + "|" + r.people.map((a) => a.name + a.expr).join(); if (f !== lastFaces) { if (r.t - changed > (pace.change_every ?? 5)) add("warn", `Nothing changes between ${s(changed)} and ${s(r.t)}: no cut and no new expression.`); lastFaces = f; changed = r.t; }
  });
  if (pace.movement) { const m = movement(rows), slow = m.shots.filter((x) => x.seconds >= 0.8 && x.value < pace.movement * 0.5).sort((a, b) => a.value - b.value).slice(0, 4); if (m.film < pace.movement) add("warn", `The picture is too still: movement ${m.film.toFixed(1)}, this type wants ${pace.movement} or more. Let the camera travel (travel, orbit) instead of cutting between fixed views.${slow.length ? ` Stillest: ${slow.map((x) => `'${x.name}' at ${s(x.from)} (${x.value.toFixed(1)})`).join(", ")}.` : ""}`); }
  const end = rows.at(-1)?.t ?? 0; if (end - changed > (pace.change_every ?? 5)) add("warn", `Nothing changes between ${s(changed)} and ${s(end)}: no cut and no new expression.`); return out;
}
export async function measure(dir, brief, step = 0.1) { // two browsers, one half of the film each
  const part = (h) => run(dir, brief, async (p, film) => { const rows = [], n = Math.floor(film.dur / step), a0 = h ? n >> 1 : 0, b0 = h ? n : n >> 1; for (let i = a0; i < b0; i += 40) rows.push(...(await p.evaluate((a, b, st) => { const o = []; for (let k = a; k < b; k++) o.push(window.audit(k * st)); return o; }, i, Math.min(b0, i + 40), step))); return rows; }, 0.2);
  return (await Promise.all([part(0), part(1)])).flat();
}

export async function check3d(dir, brief, add) {
  if (!exists(path.join(dir, "film.js"))) { add("ERROR", "No film.js: run `reel scaffold`, then build the film."); return; }
  let rows, d; try { d = filmData(dir, brief); rows = await measure(dir, brief); } catch (e) { add("ERROR", e.message); return; }
  const t = brief.type ? loadType(brief.type) : null, src = fs.readFileSync(path.join(dir, "film.js"), "utf8"); for (const x of judge(rows, { w: d.film.w, h: d.film.h, safe: d.film.safe, pace: t?.pacing })) add(x.level, x.msg);
  if (/Math\.random|Date\.now|setTimeout|setInterval|performance\.now/.test(src)) add("ERROR", "film.js uses random numbers or a clock, so frames can differ between renders. Use seeded(n) and t.");
  if (/TODO/.test(src)) add("ERROR", "film.js still contains TODO.");
  if (t && (d.film.dur < t.length.min || d.film.dur > t.length.max)) add("warn", `${d.film.dur.toFixed(0)} s is outside the ${t.length.min}-${t.length.max} s range for a ${brief.type}.`);
  const cuts = new Set(rows.map((r) => r.shot)).size; add("info", `${cuts} shots in ${d.film.dur.toFixed(1)} s, ${rows.length} moments measured, movement ${movement(rows).film.toFixed(1)}.`);
  if (d.film.timing) { const c = d.film.captions.filter((x) => x.end < d.film.dur), short = c.filter((x) => x.end - x.s < 0.16); if (short.length) add("warn", `${short.length} captions show for less than 0.16 s ("${short[0].words.map((x) => x.w).join(" ")}").`); const L = d.film.timing.lines, wpm = (L.reduce((n, l) => n + l.words.length, 0) / (L.at(-1).e - L[0].s)) * 60, [a, b] = SPEECH; if (wpm < a || wpm > b) add("warn", `The narration ${wpm < a ? "is very slow" : "is so fast that words may blur"} (${wpm.toFixed(0)} words a minute). Listen to it again.`); }
  const mix = path.join(dir, "audio/mix.wav"); if (!exists(mix)) add("warn", "No audio/mix.wav yet: run `reel mix`.");
}
