// Proves the 3D engine and its checks.  node tools/test/engine.mjs [folder for a contact sheet]
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url"; import fs from "node:fs";
import { filmData, judge } from "../lib/engine3d.mjs"; import { sheet } from "../lib/picture.mjs"; import * as R from "../../engines/3d/render.mjs";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "film"), brief = { brand: "tidy-otter", format: { preset: "reel_9x16" }, duration: 6 }, { film, fonts } = filmData(dir, brief), out = process.argv[2]; void pathToFileURL;
const cap = [{ s: 0.5, e: 5.5, end: 5.9, words: [{ w: "SAME" }, { w: "SCENE" }] }];
const rows = (extra) => R.open(dir, { ...film, ...extra }, fonts, (p) => p.evaluate(() => { const o = []; for (let k = 0; k < 58; k++) o.push(window.audit(k * 0.1)); return o; }), { scale: 0.2 });
const cases = [["clean", {}, null], ["feet", { broken: "feet" }, /feet slide/], ["jerk", { broken: "jerk" }, /jerks/], ["face", { broken: "face" }, /cut off/], ["caption", { broken: "caption", captions: cap }, /covers/], ["blocked", { broken: "blocked" }, /in front of the camera/], ["stall", { broken: "stall" }, /Nothing changes/], ["edge", { captions: cap, style: { ...film.style, y: 0.95 } }, /under the app/]];
let failed = 0; const all = await Promise.all([0, 1].map(async (w) => { const r = []; for (const c of cases.filter((_, i) => i % 2 === w)) r.push([c, judge(await rows(c[1]), { w: film.w, h: film.h, safe: film.safe, pace: { change_every: 4 } })]); return r; }));
for (const [[name, , want], got] of all.flat()) { const ok = want ? got.some((g) => want.test(g.msg)) : got.length === 0; if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${got.map((g) => g.msg).slice(0, 2).join(" | ") || "nothing reported"}`); }
if (out) await R.open(dir, film, fonts, async (p) => { const im = []; for (const t of [0, 0.7, 1.4, 2.5, 3, 3.8, 4.6, 5.4]) im.push({ label: t, input: await R.shot(p, t) }); await sheet(im, path.join(out, "engine.jpg"), { cols: 4, w: 460 }); }, { scale: 0.6 });
fs.writeSync(1, failed ? `${failed} failed\n` : "engine and checks: all passed\n"); process.exit(failed ? 1 : 0);
