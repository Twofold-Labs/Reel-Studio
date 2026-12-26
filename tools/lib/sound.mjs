// Sound: join the voice clips, duck the music under them, add effects, and land on a target loudness.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
const ff = (args, cwd) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
const ffErr = (args, cwd) => spawnSync("ffmpeg", ["-hide_banner", "-y", ...args], { cwd, encoding: "utf8", maxBuffer: 1 << 26 }).stderr;

export function loudness(file) {
  const s = ffErr(["-i", file, "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"]);
  return { lufs: +(s.match(/I:\s+(-?[\d.]+) LUFS/) || [])[1], peak: +(s.match(/Peak:\s+(-?[\d.]+) dBFS/) || [])[1] };
}

/**
 * T: timing (tools/lib/timing.mjs). from/to: seconds. music, sfx: lists of files that follow each other from `from`.
 * Every part gets one file in `stems/` so the balance can be measured.
 */
export function mix(dir, { T, from = 0, to = T.total, music = [], sfx = [], out = "audio/mix.wav", tag = "", lufs = -14, musicGain = 0, sfxGain = 0, fadeOut = 0 }) {
  const DUR = +(to - from).toFixed(4), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-mix-")), P = (f) => path.resolve(dir, f);
  fs.mkdirSync(P("audio/stems"), { recursive: true });
  const inputs = [], chains = [], fmt = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"; let n = 0;
  const add = (f) => { inputs.push("-i", f); return n++; };
  const bed = (kind, files) => {
    if (!files.length) { inputs.push("-f", "lavfi", "-t", String(DUR), "-i", "anullsrc=r=48000:cl=stereo"); return n++; }
    fs.writeFileSync(path.join(tmp, `${kind}.txt`), files.map((f) => `file '${P(f).replace(/\\/g, "/")}'`).join("\n"));
    ff(["-f", "concat", "-safe", "0", "-i", path.join(tmp, `${kind}.txt`), "-c:a", "pcm_f32le", path.join(tmp, `${kind}.wav`)]);
    return add(path.join(tmp, `${kind}.wav`));
  };
  try {
    const clips = T.lines.filter((l) => l.clip.start + l.clip.dur > from && l.clip.start < to);
    if (clips.length) {
      const vl = clips.map((l, i) => { const k = add(P(l.clip.file)), d = Math.round((l.clip.start - from) * 1000); chains.push(`[${k}:a]${fmt},${d >= 0 ? `adelay=${d}:all=1` : `atrim=start=${-d / 1000},asetpts=PTS-STARTPTS`}[v${i}]`); return `[v${i}]`; });
      chains.push(`${vl.join("")}amix=inputs=${vl.length}:normalize=0,highpass=f=70,equalizer=f=220:t=q:w=1.2:g=-1.5,equalizer=f=3200:t=q:w=1.0:g=2,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=160:makeup=2.5,apad=whole_dur=${DUR},atrim=0:${DUR}[vo]`);
    } else chains.push(`anullsrc=r=48000:cl=stereo,aformat=sample_fmts=fltp,atrim=0:${DUR}[vo]`);
    chains.push("[vo]asplit=3[voA][vokey][vostem]");
    const mk = bed("music", music), sk = bed("sfx", sfx);
    chains.push(`[${mk}:a]${fmt},volume=${musicGain}dB,apad=whole_dur=${DUR},atrim=0:${DUR}[mus0]`, "[mus0][vokey]sidechaincompress=threshold=0.03:ratio=4:attack=30:release=600:knee=4:makeup=1[mus]");
    chains.push(`[${sk}:a]${fmt},volume=${sfxGain}dB,apad=whole_dur=${DUR},atrim=0:${DUR}[sfx]`, "[mus]asplit=2[musA][musstem]", "[sfx]asplit=2[sfxA][sfxstem]");
    chains.push(`[voA][musA][sfxA]amix=inputs=3:normalize=0,alimiter=limit=0.89:attack=3:release=60,atrim=0:${DUR}[pre]`);
    fs.writeFileSync(path.join(tmp, "graph.txt"), chains.join(";\n"));
    const pre = path.join(tmp, "pre.wav"), stem = (s) => P(`audio/stems/${s}${tag}.wav`);
    ff([...inputs, "-/filter_complex", path.join(tmp, "graph.txt"), "-map", "[pre]", "-ar", "48000", "-c:a", "pcm_s16le", pre, ...["vo:voice", "mus:music", "sfx:sfx"].flatMap((x) => { const [a, b] = x.split(":"); return ["-map", `[${a}stem]`, "-c:a", "pcm_s16le", stem(b)]; })]);
    const meas = ffErr(["-i", pre, "-af", `loudnorm=I=${lufs}:TP=-1.5:LRA=11:print_format=json`, "-f", "null", "-"]);
    const j = JSON.parse(meas.slice(meas.lastIndexOf("{"), meas.lastIndexOf("}") + 1)), fade = fadeOut ? `,afade=t=out:st=${(DUR - fadeOut).toFixed(3)}:d=${fadeOut}` : "";
    ff(["-i", pre, "-af", `loudnorm=I=${lufs}:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000${fade}`, "-ar", "48000", "-c:a", "pcm_s16le", P(out)]);
    return { out, seconds: DUR, clips: clips.length, ...loudness(P(out)) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** Loudest moment of each stem in every second: shows music covering the voice without listening. */
export function meter(dir, tag = "") {
  const names = ["voice", "music", "sfx"], per = names.map((s) => {
    const f = path.resolve(dir, `audio/stems/${s}${tag}.wav`), r = {};
    const o = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", f, "-af", "ebur128=metadata=1,ametadata=print:key=lavfi.r128.M:file=-", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 27 }).stdout ?? "";
    for (const m of o.matchAll(/pts_time:([\d.]+)\s+lavfi\.r128\.M=(-?[\d.]+|-inf)/g)) { const s2 = Math.floor(+m[1]); r[s2] = Math.max(r[s2] ?? -120, m[2] === "-inf" ? -120 : +m[2]); }
    return r;
  });
  const secs = [...new Set(per.flatMap((p) => Object.keys(p).map(Number)))].sort((a, b) => a - b);
  return secs.map((s) => ({ s, ...Object.fromEntries(names.map((k, i) => [k, per[i][s] ?? -120])) }));
}
