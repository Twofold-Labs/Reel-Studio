// Voice first: make or import the narration, check every word, place it with pauses, and lock it once the user approves it.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import { spawnSync } from "node:child_process";
import { ROOT, exists, hf, getPath } from "./util.mjs";
import { Brand } from "./brand.mjs";
import { loadBrief } from "./intake.mjs";
import { findPython, insertBreaths, normalizeWords, probeDuration } from "./audio.mjs";
import { differences } from "./words.mjs";
import { place, pauseOf, toSrt } from "./timing.mjs";

const SR = 24000, r3 = (x) => +x.toFixed(3);
const ff = (...a) => { const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...a], { encoding: "utf8" }); if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr}`); };

/** How a line is acted. Pitch in semitones, pace as a multiplier, level in dB. Small moves only: big ones sound processed. */
export const TONES = {
  normal: { pitch: 0, pace: 1, level: 0 }, excited: { pitch: 0.9, pace: 1.05, level: 1 }, punch: { pitch: 0.4, pace: 0.96, level: 1.5 }, curious: { pitch: 0.6, pace: 0.99, level: 0 },
  hushed: { pitch: -0.5, pace: 0.94, level: -2 }, serious: { pitch: -0.6, pace: 0.95, level: 0 }, deadpan: { pitch: -0.9, pace: 0.97, level: -0.5 }, worried: { pitch: 0.5, pace: 1.03, level: 0 },
};

export const files = (dir, prefix = "") => ({ spec: path.join(dir, "audio", prefix ? `${prefix}.vo.yaml` : "vo.yaml"), json: path.join(dir, "audio", prefix ? `${prefix}.vo.json` : "vo.json"), timing: path.join(dir, "audio", prefix ? `${prefix}.timing.json` : "timing.json"), ok: path.join(dir, "audio", prefix ? `${prefix}.voice-approved.json` : "voice-approved.json"), clip: (i) => `audio/${prefix ? prefix + "_" : ""}vo_${i + 1}` });

export function loadSpec(dir, prefix) {
  const F = files(dir, prefix);
  if (!exists(F.spec)) throw new Error(`${path.relative(dir, F.spec)} is missing. Smallest version:\n  lines:\n    - {text: "First line.", pause: short}\n    - {text: "Second line."}\nSee playbook/voice.md.`);
  const spec = YAML.parse(fs.readFileSync(F.spec, "utf8")) ?? {}, brief = loadBrief(dir), brand = new Brand(brief.brand);
  spec.lines = (spec.lines ?? []).map((l, i) => ({ id: i + 1, ch: 1, ...(typeof l === "string" ? { text: l } : l) })).map((l) => ({ ...l, text: brand.fmt(l.text) }));
  if (!spec.lines.length) throw new Error("the narration has no lines");
  spec.voice ??= getPath(brief, "audio.voice") ?? brand.get("voice", "kokoro", "voice") ?? "af_heart";
  spec.speed ??= getPath(brief, "audio.speed") ?? brand.get("voice", "kokoro", "speed") ?? 1;
  spec.command ??= brand.get("voice", "command");
  return { spec, brief, brand };
}

/** Changes whenever anything the listener would hear changes. */
export const fingerprint = (spec) => crypto.createHash("sha256").update(JSON.stringify([spec.recording ?? null, spec.voice, spec.speed, spec.tempo ?? 1, spec.ipa ?? {}, spec.command ?? null, spec.start ?? null, spec.gap ?? null, spec.pause_scale ?? 1, spec.lines.map((l) => [l.text, l.speed ?? null, l.tone ?? null, l.pause ?? null, l.breaths ?? null, l.ipa ?? null, l.say ?? null, l.voice ?? null])])).digest("hex").slice(0, 16);

/** Transcribe many clips in one go: join them with silence, transcribe once, then hand each word back to its clip. */
export function hear(clips, tries = 3) {
  const GAP = 1.2, MAX = 240, out = clips.map(() => []);
  const batches = []; let cur = [], len = 0;
  clips.forEach((f, i) => { const d = probeDuration(f); if (len + d + GAP > MAX && cur.length) { batches.push(cur); cur = []; len = 0; } cur.push({ f, i, at: len + GAP, d }); len += d + GAP; });
  if (cur.length) batches.push(cur);
  for (const b of batches) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-hear-"));
    try {
      const wav = path.join(tmp, "all.wav"), n = b.length;
      ff(...b.flatMap((c) => ["-i", c.f]), "-filter_complex", `${b.map((_, k) => `[${k}:a]aresample=${SR},aformat=channel_layouts=mono,adelay=${GAP * 1000}:all=1[a${k}]`).join(";")};${b.map((_, k) => `[a${k}]`).join("")}concat=n=${n}:v=0:a=1[o]`, "-map", "[o]", wav);
      let words = [], why = "";
      for (let a = 0; a < tries && !words.length; a++) {
        const r = hf(["transcribe", wav, "-d", tmp, "-l", "en"], { cwd: tmp }), t = path.join(tmp, "transcript.json");
        if (r.code === 0 && exists(t)) words = normalizeWords(JSON.parse(fs.readFileSync(t, "utf8"))); else why = (r.err || r.out).trim().split("\n").slice(-2).join(" | ");
      }
      if (!words.length) return { words: out, problem: why || "the recogniser returned no words" };
      for (const w of words) { const mid = (w.start + w.end) / 2, c = b.find((x) => mid >= x.at - GAP / 2 && mid < x.at + x.d + GAP / 2); if (c) out[c.i].push({ text: w.text, start: r3(Math.max(0, w.start - c.at)), end: r3(Math.min(c.d, w.end - c.at)) }); }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  return { words: out };
}

/** Speak lines with Kokoro (one model load for all) or with the project's own command: `voice.command: "mytts --in {textfile} --out {out}"`. */
function speak(spec, jobs) {
  if (spec.command) {
    for (const j of jobs) {
      const tf = `${j.out}.txt`; fs.writeFileSync(tf, j.text);
      const r = spawnSync(spec.command.replaceAll("{textfile}", `"${tf}"`).replaceAll("{out}", `"${j.out}"`).replaceAll("{speed}", String(j.speed)), { shell: true, encoding: "utf8" });
      fs.rmSync(tf, { force: true });
      if (r.status !== 0 || !exists(j.out)) throw new Error(`voice command failed: ${r.stderr || r.stdout}`);
    }
    return;
  }
  const py = findPython();
  if (!py) throw new Error("Kokoro needs Python 3 with: pip install kokoro-onnx soundfile numpy");
  const jf = path.join(os.tmpdir(), `reel-say-${process.pid}.json`);
  fs.writeFileSync(jf, JSON.stringify({ voice: spec.voice, ipa: spec.ipa ?? {}, show: jobs.show, lines: jobs }));
  const r = spawnSync(py[0], [...py.slice(1), path.join(ROOT, "tools/voice/kokoro_say.py"), jf], { encoding: "utf8", maxBuffer: 1 << 26 });
  fs.rmSync(jf, { force: true });
  for (const l of (r.stdout ?? "").split("\n")) if (l.includes('"warn"')) console.warn("  " + JSON.parse(l).warn);
  if (r.status !== 0) throw new Error(`Kokoro failed: ${(r.stderr || r.stdout).trim().split("\n").slice(-3).join("\n")}`);
  return (r.stdout ?? "").split("\n").filter((l) => l.startsWith("{") && l.includes('"ph"')).map((l) => JSON.parse(l));
}

const pace = (spec, l) => +((l.speed ?? spec.speed) * (TONES[l.tone]?.pace ?? 1)).toFixed(3);
function act(file, l, tempo) { // pitch, tempo and level, keeping the voice's own character (formants)
  const t = TONES[l.tone ?? "normal"]; if (!t) throw new Error(`unknown tone '${l.tone}'. Use: ${Object.keys(TONES).join(", ")}`);
  const pitch = l.pitch ?? t.pitch, level = l.level ?? t.level;
  if (!pitch && !level && tempo === 1) return;
  const tmp = file.replace(/\.wav$/, ".act.wav");
  ff("-i", file, "-af", [pitch || tempo !== 1 ? `rubberband=pitch=${(2 ** (pitch / 12)).toFixed(5)}:tempo=${tempo}:formant=preserved:pitchq=quality` : null, level ? `volume=${level}dB` : null].filter(Boolean).join(","), "-ar", String(SR), "-ac", "1", tmp);
  fs.renameSync(tmp, file);
}

export function makeVoice(dir, { prefix = "", fresh = false } = {}) {
  const { spec } = loadSpec(dir, prefix), F = files(dir, prefix);
  if (spec.recording) return importVoice(dir, spec.recording, { prefix });
  const tempo = spec.tempo ?? 1, lines = spec.lines, A = (f) => path.join(dir, f), todo = [];
  lines.forEach((l, i) => {
    const wav = F.clip(i) + ".wav", key = JSON.stringify([l.text, l.voice ?? spec.voice, pace(spec, l), l.tone ?? null, l.pitch ?? null, l.level ?? null, l.breaths ?? null, l.ipa ?? null, l.say ?? null, spec.ipa ?? {}, tempo, spec.command ?? null]), kf = A(F.clip(i) + ".meta.json");
    l.file = wav; l.key = key;
    if (fresh || !exists(A(wav)) || !exists(kf) || fs.readFileSync(kf, "utf8") !== key || !exists(A(F.clip(i) + ".words.json"))) todo.push(i);
  });
  if (todo.length) {
    speak(spec, todo.map((i) => ({ text: lines[i].text, speed: pace(spec, lines[i]), out: A(lines[i].file), ipa: lines[i].ipa, say: lines[i].say, voice: lines[i].voice })));
    todo.forEach((i) => act(A(lines[i].file), lines[i], tempo));
    const h = hear(todo.map((i) => A(lines[i].file)));
    if (h.problem) console.warn(`WARNING: no word times (${h.problem}). Install the recogniser: npx hyperframes models install parakeet`);
    todo.forEach((i, k) => {
      let words = h.words[k]; const l = lines[i];
      if (l.breaths?.length) { const res = words.length ? insertBreaths(A(l.file), l.text, words, l.breaths) : null; if (res) words = res.words; else console.warn(`line ${i + 1}: breaths skipped (the words heard do not match the script)`); }
      fs.writeFileSync(A(F.clip(i) + ".words.json"), JSON.stringify(words)); fs.writeFileSync(A(F.clip(i) + ".meta.json"), l.key);
    });
  }
  lines.forEach((l, i) => { l.words = JSON.parse(fs.readFileSync(A(F.clip(i) + ".words.json"), "utf8")); l.duration = r3(probeDuration(A(l.file))); });
  return finish(dir, spec, prefix, todo.length);
}

/** Use the user's own recording of the whole script (any length, any format ffmpeg reads). Lines are found by matching the words. */
export function importVoice(dir, rec, { prefix = "" } = {}) {
  const { spec } = loadSpec(dir, prefix), F = files(dir, prefix), src = path.resolve(dir, rec);
  if (!exists(src)) throw new Error(`recording not found: ${src}`);
  const all = path.join(dir, "audio", `${prefix ? prefix + "_" : ""}recording.wav`);
  ff("-i", src, "-af", "highpass=f=70,afftdn=nr=8,loudnorm=I=-18:TP=-2", "-ar", String(SR), "-ac", "1", all);
  const h = hear([all]); if (h.problem) throw new Error(`could not read the words in the recording: ${h.problem}`);
  const heard = h.words[0], total = probeDuration(all), script = spec.lines.flatMap((l, i) => l.text.split(/\s+/).filter(Boolean).map((t) => ({ t, i })));
  // line boundaries: align the whole script to the whole recording, then cut half way between lines
  const T = place([{ text: script.map((s) => s.t).join(" "), words: heard, duration: total, file: "x" }], { lead: heard[0].start, heard: spec.heard });
  const at = spec.lines.map((_, i) => { const k = script.map((s, n) => (s.i === i ? n : -1)).filter((n) => n >= 0); return [T.lines[0].words[k[0]].s, T.lines[0].words[k.at(-1)].e]; });
  spec.lines.forEach((l, i) => {
    const a = i ? (at[i - 1][1] + at[i][0]) / 2 : Math.max(0, at[i][0] - 0.15), b = i < at.length - 1 ? (at[i][1] + at[i + 1][0]) / 2 : Math.min(total, at[i][1] + 0.3);
    l.file = F.clip(i) + ".wav"; ff("-ss", String(a), "-to", String(b), "-i", all, path.join(dir, l.file));
    l.duration = r3(b - a); l.words = heard.filter((w) => (w.start + w.end) / 2 >= a && (w.start + w.end) / 2 < b).map((w) => ({ ...w, start: r3(w.start - a), end: r3(w.end - a) }));
    if (l.pause === undefined && i < at.length - 1) l.pause = r3(at[i + 1][0] - at[i][1]); // keep the speaker's own pauses
    fs.writeFileSync(path.join(dir, F.clip(i) + ".words.json"), JSON.stringify(l.words));
  });
  spec.recording = rec;
  return finish(dir, spec, prefix, spec.lines.length);
}

function finish(dir, spec, prefix, made) {
  const F = files(dir, prefix);
  const T = place(spec.lines.map((l) => ({ ...l, pause: pauseOf(l.pause, spec.gap ?? 0.35) })), { lead: spec.start ?? 0.1, pauseScale: spec.pause_scale ?? 1, heard: spec.heard, settle: spec.settle ?? 0.25, hold: spec.hold ?? 0.6, chapters: spec.chapters });
  const wrong = spec.lines.map((l, i) => ({ line: i + 1, diff: l.words.length ? differences(l.text, l.words, spec.heard) : [{ script: l.text, heard: "(nothing)" }] })).filter((x) => x.diff.length && !(spec.lines[x.line - 1].heard_ok));
  const print = fingerprint(spec);
  fs.writeFileSync(F.timing, JSON.stringify({ ...T, print }));
  fs.writeFileSync(F.json, JSON.stringify({ voice: spec.recording ? "recording" : spec.voice, speed: spec.speed, print, words_available: spec.lines.every((l) => l.words.length), wrong, lines: spec.lines.map((l, i) => ({ n: i + 1, text: l.text, file: l.file, start: T.lines[i].clip.start, duration: l.duration, end: r3(T.lines[i].clip.start + l.duration), words: l.words })) }, null, 1));
  const out = path.join(dir, "audio", `${prefix ? prefix + "_" : ""}narration.wav`), L = T.lines;
  ff(...L.flatMap((l) => ["-i", path.join(dir, l.clip.file)]), "-filter_complex", `${L.map((l, i) => `[${i}:a]adelay=${Math.round(l.clip.start * 1000)}:all=1[v${i}]`).join(";")};${L.map((_, i) => `[v${i}]`).join("")}amix=inputs=${L.length}:normalize=0,apad=whole_dur=${T.total},atrim=0:${T.total},alimiter=limit=0.95[o]`, "-map", "[o]", "-ar", String(SR), "-ac", "1", out);
  const words = L.reduce((n, l) => n + l.words.length, 0);
  return { T, wrong, made, print, out, words, wpm: Math.round((words / (L.at(-1).e - L[0].s)) * 60) };
}

/** Try other pronunciations of one line. Each variant is "find=>replace;find2=>replace2" on the phonemes, or "say:<full phonemes>". */
export function tryLine(dir, n, variants, { prefix = "" } = {}) {
  const { spec } = loadSpec(dir, prefix), l = spec.lines[n - 1]; if (!l) throw new Error(`there is no line ${n}`);
  const out = path.join(dir, "audio", "try"); fs.mkdirSync(out, { recursive: true });
  const jobs = ["", ...variants].map((v, k) => ({ text: l.text, speed: pace(spec, l), voice: l.voice, out: path.join(out, `line${n}_v${k}.wav`), ...(v.startsWith("say:") ? { say: v.slice(4) } : { say: l.say, ipa: [...(l.ipa ?? []), ...v.split(";").filter(Boolean).map((p) => p.split("=>"))] }) }));
  const ph = speak(spec, jobs), h = hear(jobs.map((j) => j.out));
  return jobs.map((j, k) => ({ v: k, file: j.out, phonemes: ph?.[k]?.ph, heard: h.words[k].map((w) => w.text).join(" "), wrong: differences(l.text, h.words[k], spec.heard) }));
}

export function approveVoice(dir, { prefix = "" } = {}) {
  const { spec } = loadSpec(dir, prefix), F = files(dir, prefix), print = fingerprint(spec), J = exists(F.json) ? JSON.parse(fs.readFileSync(F.json, "utf8")) : null;
  if (!J || J.print !== print) throw new Error("the script changed after the voice was made. Run `reel voice` again, let the user listen, then approve.");
  if (J.wrong.length) throw new Error(`line ${J.wrong.map((w) => w.line).join(", ")}: the voice does not match the script. Fix it, or set heard_ok: true on a line you have listened to.`);
  fs.writeFileSync(F.ok, JSON.stringify({ print, voice: J.voice }, null, 1));
  return J.voice;
}
/** null when fine, otherwise the reason picture work must wait. */
export function voiceProblem(dir, prefix = "") {
  const F = files(dir, prefix), { spec } = loadSpec(dir, prefix), print = fingerprint(spec);
  if (!exists(F.json)) return "The voice has not been made yet (reel voice).";
  if (JSON.parse(fs.readFileSync(F.json, "utf8")).print !== print) return "The script or its delivery changed after the voice was made (run reel voice again).";
  if (!exists(F.ok) || JSON.parse(fs.readFileSync(F.ok, "utf8")).print !== print) return "The user has not approved this voice yet (reel voice-approve, after they listen).";
  return null;
}
export function writeSrt(dir, prefix = "") {
  const F = files(dir, prefix), { spec } = loadSpec(dir, prefix), { cues, srt } = toSrt(JSON.parse(fs.readFileSync(F.timing, "utf8")), { replace: spec.srt_replace ?? [] }), out = path.join(dir, prefix ? `${prefix}.srt` : "subtitles.srt");
  fs.writeFileSync(out, srt); return { out, cues: cues.length };
}
