// The example film: every ready-made move, place and costume must draw, and the picture must keep moving.  node tools/test/example.mjs [folder for a contact sheet]
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { ROOT } from "../lib/util.mjs"; import { filmData, judge, movement } from "../lib/engine3d.mjs"; import { sheet } from "../lib/picture.mjs"; import * as R from "../../engines/3d/render.mjs";
const out = process.argv[2], tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-example-")); let ok = false;
try {
  fs.copyFileSync(path.join(ROOT, "engines/3d/example.film.js"), path.join(tmp, "film.js")); const { film, fonts } = filmData(tmp, { brand: "tidy-otter", format: { preset: "reel_9x16" }, duration: 24 });
  await R.open(tmp, film, fonts, async (p) => {
    const rows = await p.evaluate(() => { const o = []; for (let k = 0; k < 240; k++) o.push(window.audit(k * 0.1)); return o; }), m = movement(rows).film, bad = judge(rows, { w: film.w, h: film.h, safe: film.safe }).filter((x) => /slide|jerks/.test(x.msg)), used = new Set(rows.map((r) => r.name)).size;
    ok = m >= 4 && !bad.length && used === 10; console.log(`${ok ? "PASS" : "FAIL"} example film: ${used} shots, movement ${m.toFixed(1)}${bad.length ? ", " + bad.map((x) => x.msg).join(" | ") : ""}`);
    if (out) { const im = []; for (let i = 0; i < 24; i++) im.push({ label: (i + 0.3).toFixed(1), input: await R.shot(p, i + 0.3) }); await sheet(im, path.join(out, "example.jpg"), { cols: 8, w: 230 }); }
  }, { scale: out ? 0.4 : 0.2 });
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(ok ? 0 : 1);
