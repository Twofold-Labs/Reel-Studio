// Rebuild an existing long-form episode's timing, subtitles and one chapter's sound with the shared tools, and compare with the original.
// Reads the episode only; writes to a temporary folder.   node tools/test/episode-match.mjs <episode folder> [chapter]
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { place, toSrt } from "../lib/timing.mjs"; import { mix, loudness } from "../lib/sound.mjs"; import { probe } from "../lib/picture.mjs";
const [ep, chArg] = process.argv.slice(2), E = (f) => path.join(ep, f), J = (f) => JSON.parse(fs.readFileSync(E(f), "utf8"));
const win = {}; new Function("window", fs.readFileSync(E("assets/timing.js"), "utf8"))(win); const O = win.T;
const src = fs.readFileSync(E("scripts/place-vo.mjs"), "utf8"), num = (re, d) => { const m = src.match(re); return m ? +m[1] : d; };
const L = J("audio/lines.json"), vo = J("audio/vo.json"), PS = num(/PAUSE_SCALE \|\| ([\d.]+)/, 1);
// the episode's own settings, which used to live inside its script
const heard = Function(`return ${src.match(/const SPLIT = (\{[\s\S]*?\});/)[1]}`)(), over = +(src.match(/c?h === 2\)\]: ([\d.]+)/) || [])[1] || null;
const lines = L.lines.map((l, i) => ({ ...l, pause: l.pause_after, file: vo.lines[i].file, duration: vo.lines[i].duration, words: vo.lines[i].words }));
const N = place(lines, { lead: num(/LEAD = ([\d.]+)/, 1.4), pauseScale: PS, chapterPauseScale: Math.max(PS, 0.85), minPause: 0.28, heard, settle: 0.25, hold: 8, chapters: L.chapters.map((c, i) => ({ ...c, label: O.chapters[i].label })), gapBefore: over ? { [L.lines.findIndex((x) => x.ch === 2)]: over } : {} });
let worst = 0, words = 0, off = 0; O.lines.forEach((l, i) => l.words.forEach((w, k) => { const d = Math.abs(w.s - N.lines[i].words[k].s); words++; worst = Math.max(worst, d); if (d > 0.034) off++; }));
const ch = +(chArg || O.chapters.map((c) => [c.b - c.a, c.n]).sort((a, b) => a[0] - b[0])[0][1]), C = N.chapters[ch - 1], C0 = O.chapters[ch - 1], id = String(ch).padStart(2, "0");
const frames = Math.round((C.b - C.a) * 30), part = E(`renders/parts/ch${id}.mp4`), orig = fs.existsSync(part) ? probe(part).frames : Math.round((C0.b - C0.a) * 30);
console.log(`total      original ${O.total}s  shared ${N.total}s`);
console.log(`words      ${words} compared, largest difference ${(worst * 1000).toFixed(0)} ms, ${off} more than one frame out`);
console.log(`chapter ${id} original ${orig} frames${fs.existsSync(part) ? " (rendered file)" : ""}  shared ${frames} frames`);
const old = fs.readFileSync(E("subtitles.srt"), "utf8").trim().split(/\n\n/).length; console.log(`subtitles  original ${old} cues  shared ${toSrt(N).cues.length} cues`);
// sound: same chapter, both through the shared mix and cut from the finished master
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-ep-")); fs.mkdirSync(path.join(tmp, "audio"));
const T = { ...N, lines: N.lines.map((l) => ({ ...l, clip: { ...l.clip, file: fs.existsSync(E(l.clip.file)) ? path.resolve(E(l.clip.file)) : path.resolve(E(l.clip.file.replace("audio/", "audio/raw/"))) } })) };
const m = mix(tmp, { T, from: C.a, to: C.b, music: [path.resolve(E(`audio/music/ch${id}.wav`))], sfx: [path.resolve(E(`audio/sfx/ch${id}.wav`))] });
const { execFileSync } = await import("node:child_process"); const cut = path.join(tmp, "o.wav"); execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(C0.a), "-t", String(C0.b - C0.a), "-i", E("audio/mix.wav"), cut]);
const o = loudness(cut); console.log(`sound      original ${o.lufs} LUFS (this chapter inside the full mix)  shared ${m.lufs} LUFS, peak ${m.peak} dB, ${m.clips} voice clips`);
fs.rmSync(tmp, { recursive: true, force: true });
if (off) O.lines.forEach((l, i) => l.words.forEach((w, k) => { const n = N.lines[i].words[k]; if (Math.abs(w.s - n.s) > 0.034) console.log(`  line ${l.id} "${w.w}" original ${w.s} shared ${n.s}   heard: ${vo.lines[i].words.map((x) => x.text).filter((x) => /\d/.test(x)).join(" ")}`); }));
