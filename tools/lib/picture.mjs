// Picture tools: contact sheets, joining rendered parts, and reading facts about a finished video.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { ROOT } from "./util.mjs";
export const sharp = () => createRequire(path.join(ROOT, "package.json"))("sharp");

export function probe(file) {
  const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_packets", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_packets,sample_rate", "-of", "json", file], { encoding: "utf8" }));
  const v = j.streams.find((s) => s.codec_type === "video"), a = j.streams.find((s) => s.codec_type === "audio");
  return { seconds: +j.format.duration, frames: v ? +v.nb_read_packets : 0, w: v?.width, h: v?.height, fps: v ? eval0(v.r_frame_rate) : 0, video: v?.codec_name, audio: a?.codec_name ?? null, rate: a ? +a.sample_rate : 0 };
}
const eval0 = (r) => { const [a, b] = r.split("/").map(Number); return a / (b || 1); };

/** images: [{input: Buffer|path, label}] -> one sheet. */
export async function sheet(images, out, { cols = 6, w = 300, ratio = 16 / 9 } = {}) {
  const S = sharp(), h = Math.round(w * ratio), n = images.length, c = Math.min(cols, n), esc = (s) => String(s).replace(/[<&>]/g, "");
  const parts = await Promise.all(images.map(async (im, i) => ({ input: await S(im.input).resize(w, h, { fit: "cover" }).composite(im.label != null ? [{ input: Buffer.from(`<svg width="${w}" height="${h}"><rect width="${10 + String(im.label).length * 13}" height="28" fill="#000a"/><text x="6" y="21" font-family="Arial" font-size="20" fill="#ff0">${esc(im.label)}</text></svg>`) }] : []).toBuffer(), left: (i % c) * (w + 4), top: Math.floor(i / c) * (h + 4) })));
  await S({ create: { width: c * (w + 4), height: Math.ceil(n / c) * (h + 4), channels: 3, background: "#fff" } }).composite(parts).jpeg({ quality: 86 }).toFile(out);
  return out;
}

/** Frames of a finished video as a sheet: from a list of times, or `count` evenly spread. */
export async function videoSheet(file, out, { times, count = 24, cols = 6, w = 300 } = {}) {
  const p = probe(file), ts = times ?? Array.from({ length: count }, (_, i) => ((i + 0.5) * p.seconds) / count);
  const imgs = ts.map((t) => ({ label: t.toFixed(1), input: execFileSync("ffmpeg", ["-v", "error", "-ss", String(Math.max(0, Math.min(t, p.seconds - 0.05))), "-i", file, "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "3", "-"], { maxBuffer: 1 << 26 }) }));
  return sheet(imgs, out, { cols, w, ratio: p.h / p.w });
}

/** Join silent parts without re-encoding and add the sound. */
export function join(parts, audio, out, frames) {
  const list = path.join(path.dirname(parts[0]), "_list.txt");
  fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p).replace(/\\/g, "/")}'`).join("\n"));
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, ...(audio ? ["-i", audio, "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "320k", "-ar", "48000"] : []), "-c:v", "copy", "-movflags", "+faststart", ...(frames ? ["-frames:v", String(frames)] : []), out]);
  fs.rmSync(list, { force: true });
  return probe(out);
}
