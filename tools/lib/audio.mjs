import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { spawnSync } from "node:child_process";
import { ROOT, exists, hf, getPath } from "./util.mjs";
import { Brand } from "./brand.mjs";
import { loadBrief } from "./intake.mjs";

/** Find a Python that has numpy: python3 (mac/linux), python or `py -3` (Windows). Returns [cmd, ...prefixArgs] or null. */
export function findPython() {
  for (const c of [["python3"], ["python"], ["py", "-3"]]) {
    const r = spawnSync(c[0], [...c.slice(1), "-c", "import numpy"], { encoding: "utf8" });
    if (r.status === 0) return c;
  }
  return null;
}

export function probeDuration(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  const d = parseFloat(r.stdout); return Number.isFinite(d) ? d : null;
}

/** Normalise any transcript shape HyperFrames/whisper/Parakeet may give us to [{text, start, end}] in seconds,
 *  dropping music-note / punctuation-only tokens (the documented cleaning step before captions). */
export function normalizeWords(raw) {
  let arr = Array.isArray(raw) ? raw : (raw?.words ?? raw?.segments ?? raw?.transcription ?? []);
  if (!Array.isArray(arr)) arr = [];
  const out = [];
  for (const w of arr) {
    const text = String(w.text ?? w.word ?? "").trim();
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    let start = w.start ?? w.from ?? w.offsets?.from, end = w.end ?? w.to ?? w.offsets?.to;
    if (start == null || end == null) continue;
    if (w.offsets) { start /= 1000; end /= 1000; } // whisper.cpp raw offsets are milliseconds
    out.push({ text, start: +Number(start).toFixed(3), end: +Number(end).toFixed(3) });
  }
  return out;
}

/** Insert silences into a voice clip at the script's punctuated word boundaries (in order; a 0 skips that boundary).
 *  Cut points sit at the quietest 5 ms window within +/-90 ms of the gap between the two words; 6 ms fades avoid clicks.
 *  Returns {words} with timestamps shifted, or null when the transcript can't be mapped 1:1 onto the script words. */
export function insertBreaths(fileAbs, scriptText, words, breaths) {
  const tokens = scriptText.split(/\s+/).filter(Boolean);
  let bounds = tokens.map((t, i) => (i < tokens.length - 1 && /[.,!?;:…]$/.test(t) ? i : -1)).filter((i) => i >= 0);
  if (tokens.length !== words.length) {
    // the recogniser merged or split words ("bubble wrap," -> "bubbra,"): align script tokens to transcript words
    // (edit-distance DP on normalised words) and move each punctuated boundary onto its aligned transcript word
    const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, "");
    const A = tokens.map(norm), Bw = words.map((w) => norm(w.text ?? w.word ?? "")), n = A.length, m = Bw.length;
    const D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
      D[i][j] = Math.min(D[i - 1][j - 1] + (A[i - 1] === Bw[j - 1] ? 0 : 1), D[i - 1][j] + 1, D[i][j - 1] + 1);
    const al = new Array(n).fill(-1);
    for (let i = n, j = m; i > 0 && j > 0;) {
      if (D[i][j] === D[i - 1][j - 1] + (A[i - 1] === Bw[j - 1] ? 0 : 1)) { al[i - 1] = j - 1; i--; j--; }
      else if (D[i][j] === D[i - 1][j] + 1) i--; else j--;
    }
    for (let i = 1; i < n; i++) if (al[i] < 0) al[i] = al[i - 1];          // a merged token belongs to the word before it
    const mapped = bounds.map((bi) => al[bi]);
    if (D[n][m] > Math.max(2, n * 0.2) || mapped.some((x) => x < 0 || x >= m - 1) || new Set(mapped).size !== mapped.length) return null;
    bounds = mapped;
  }
  const SR = 24000;
  const raw = spawnSync("ffmpeg", ["-v", "error", "-i", fileAbs, "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
  if (raw.status !== 0) return null;
  const pcm = new Int16Array(raw.stdout.buffer, raw.stdout.byteOffset, raw.stdout.length >> 1), win = SR * 0.005;
  const energy = (t) => { const a = Math.max(0, Math.round(t * SR)); let e = 0; for (let k = a; k < a + win && k < pcm.length; k++) e += pcm[k] * pcm[k]; return e; };
  const cuts = [];
  bounds.forEach((wi, k) => {
    const pause = breaths[k] ?? 0; if (!(pause > 0)) return;
    const mid = (words[wi].end + words[wi + 1].start) / 2;
    let best = mid, be = Infinity;
    for (let t = mid - 0.09; t <= mid + 0.09; t += 0.005) { const e = energy(t); if (e < be) { be = e; best = t; } }
    cuts.push({ t: Math.max(0.01, best), pause, after: wi });
  });
  if (!cuts.length) return { words };
  const dur = probeDuration(fileAbs), f = 0.006, parts = [], ins = [];
  let prev = 0;
  cuts.forEach((c, k) => {
    parts.push(`[0:a]atrim=${prev.toFixed(4)}:${c.t.toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=${f}${prev ? "" : ":st=0"},afade=t=out:st=${Math.max(0, c.t - prev - f).toFixed(4)}:d=${f}[s${k}]`);
    ins.push(`[s${k}]`, `[z${k}]`);
    parts.push(`anullsrc=r=${SR}:cl=mono,atrim=0:${c.pause}[z${k}]`);
    prev = c.t;
  });
  parts.push(`[0:a]atrim=${prev.toFixed(4)}:${dur},asetpts=PTS-STARTPTS,afade=t=in:d=${f}[s${cuts.length}]`);
  ins.push(`[s${cuts.length}]`);
  const tmp = fileAbs.replace(/\.wav$/, ".breath.tmp.wav");
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", fileAbs, "-filter_complex", `${parts.join(";")};${ins.join("")}concat=n=${ins.length}:v=0:a=1[o]`, "-map", "[o]", "-ar", String(SR), "-ac", "1", tmp], { encoding: "utf8" });
  if (r.status !== 0) { console.warn(r.stderr); return null; }
  fs.renameSync(tmp, fileAbs);
  const shifted = words.map((w, i) => { const add = cuts.filter((c) => i > c.after).reduce((a, c) => a + c.pause, 0); return { ...w, start: +(w.start + add).toFixed(3), end: +(w.end + add).toFixed(3) }; });
  return { words: shifted };
}

/** Offline synth bed (Python + numpy). cues from audio/cues.json. */
export function synth(projectDir) {
  const brief = loadBrief(projectDir), brand = new Brand(brief.brand);
  const cues = path.join(projectDir, "audio", "cues.json");
  const dur = Number(brief.duration), energy = getPath(brief, "style.energy", "medium");
  const args = [path.join(ROOT, "tools", "synth", "make_audio.py"), "--out", path.join(projectDir, "audio", "bed.wav"),
    "--duration", String(dur), "--bpm", String(brand.get("music", "bpm") ?? 90), "--energy", energy];
  if (exists(cues) && getPath(brief, "audio.sfx") === "yes") args.push("--cues", cues);
  if (getPath(brief, "audio.music") === "none") args.push("--no-music");
  const py = findPython();
  if (!py) throw new Error("synth needs Python 3 with numpy (python -m pip install numpy). Not found: python3 / python / py -3.");
  const r = spawnSync(py[0], [...py.slice(1), ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`synth failed:\n${r.stdout}${r.stderr}`);
  return `${r.stdout.trim()}\n\nAdd to index.html inside #root:\n  <audio src="audio/bed.wav" data-start="0" data-duration="${dur}" data-track-index="90" data-volume="0.9"></audio>`;
}

export function doctor() {
  const rows = [];
  const maj = Number(process.versions.node.split(".")[0]);
  rows.push([maj >= 22, `Node ${process.versions.node}`, "HyperFrames needs Node 22+"]);
  for (const b of ["ffmpeg", "ffprobe"]) rows.push([spawnSync(b, ["-version"]).status === 0, b, `install ${b}`]);
  rows.push([!!findPython(), "Python 3 + numpy (optional: offline synth)", "only needed for `reel synth`"]);
  const d = hf(["doctor"]);
  for (const l of d.out.split("\n")) {
    const m = l.match(/^\s*([✓✗])\s+(Chrome|TTS \(Kokoro\)|BGM \(MusicGen\)|whisper-cpp|Docker)(?=\s)\s*(.*)$/);
    if (m) rows.push([m[1] === "✓", `${m[2]} ${m[3]}`.trim(), m[2] === "Chrome" ? "run: node tools/reel.mjs setup" : m[2] === "whisper-cpp" ? "optional: transcription also works via Parakeet: npx hyperframes models install parakeet" : "optional"]);
  }
  return rows;
}
