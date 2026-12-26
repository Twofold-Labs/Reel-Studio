// `reel score`: audio/score.yaml -> audio/music.wav + audio/sfx.wav. Times can be seconds or words from the finished narration.
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process"; import YAML from "yaml"; import { ROOT } from "./util.mjs"; import { findPython } from "./audio.mjs"; import { files } from "./voice.mjs";
const norm = (x) => String(x).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
/** 3.2 | "pen" | "pen#2" (second time) | "3:pen" (in line 3) | "line 3" | "line 3 end" | "end"; each may add seconds: "pen -0.1". */
export function when(x, T) {
  if (typeof x === "number") return x; const m = String(x).trim().match(/^(.*?)(?:\s+([+-]\s*\d*\.?\d+))?$/), add = m[2] ? Number(m[2].replace(/\s/g, "")) : 0, k = m[1]; if (k === "end") return T.total + add;
  let l = k.match(/^line (\d+)( end)?$/); if (l) { const o = T.lines.find((q) => q.id === +l[1]); if (!o) throw new Error(`score.yaml: there is no line ${l[1]}`); return (l[2] ? o.e : o.s) + add; }
  l = k.match(/^(?:(\d+):)?(.+?)(?:#(\d+))?$/); const w = T.lines.filter((o) => !l[1] || o.id === +l[1]).flatMap((o) => o.words).filter((o) => norm(o.w) === norm(l[2]))[(l[3] ? +l[3] : 1) - 1]; if (!w) throw new Error(`score.yaml: '${x}' is not in the narration`); return w.s + add;
}
export function score(dir) {
  const f = path.join(dir, "audio/score.yaml"), S = YAML.parse(fs.readFileSync(f, "utf8")), tf = files(dir).timing, T = fs.existsSync(tf) ? JSON.parse(fs.readFileSync(tf, "utf8")) : { total: S.duration, lines: [] }; if (!T.total) throw new Error("score.yaml needs a duration, because there is no narration");
  const job = { dur: T.total, out: path.join(dir, "audio"), music: (S.music ?? []).map((m) => ({ ...m, from: when(m.from ?? 0, T), to: when(m.to ?? "end", T) })), quiet: (S.quiet ?? []).map((q) => q.map((x) => when(x, T))), sfx: (S.sfx ?? []).map((s) => ({ ...s, at: when(s.at, T) })) }, jf = path.join(dir, "audio/score.job.json"); fs.writeFileSync(jf, JSON.stringify(job));
  const py = findPython(), r = spawnSync(py[0], [...py.slice(1), path.join(ROOT, "tools/synth/score.py"), jf], { encoding: "utf8" }); fs.rmSync(jf, { force: true }); if (r.status !== 0) throw new Error("score.py: " + r.stderr.trim().split("\n").at(-1)); return JSON.parse(r.stdout);
}
