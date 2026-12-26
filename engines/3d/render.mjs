// Draws a film in headless Chrome. Used by `reel`; every function takes the prepared data from tools/lib/engine3d.mjs.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "../..");
const MIME = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ttf": "font/ttf" };

export function findChrome() {
  if (process.env.REEL_CHROME) return process.env.REEL_CHROME;
  const base = path.join(process.env.USERPROFILE || process.env.HOME || "", ".cache/hyperframes/chrome"), out = [];
  const walk = (d, n = 0) => { if (n > 4 || !fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, n + 1); else if (/^chrome-headless-shell(\.exe)?$/.test(e.name)) out.push(p); } };
  walk(base); if (!out.length) throw new Error("Chrome Headless Shell not found. Run: node tools/reel.mjs setup"); return out.sort().at(-1);
}

/** Serves only this film's folder, the brand's sets, the engine, three.js and the brand's two fonts, on this computer only. */
function serve(dir, film, fonts) {
  const inside = (base, p) => { const f = path.resolve(base, "." + path.posix.normalize("/" + p)); return f.startsWith(path.resolve(base)) ? f : null; };
  const s = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split("?")[0]);
    if (u === "/film.json") { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify(film)); }
    const f = u === "/" ? path.join(HERE, "page.html") : u === "/font-head" ? fonts.head : u === "/font-body" ? fonts.body : u.startsWith("/three/") ? inside(path.join(ROOT, "node_modules/three/build"), u.slice(7)) : u.startsWith("/brand/") && fonts.brand ? /^\/brand\/sets\/[\w-]+\.js$/.test(u) && inside(fonts.brand, u.slice(7)) : u.startsWith("/engine/") ? inside(HERE, u.slice(8)) : inside(dir, u);
    if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": MIME[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(r);
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s)));
}

/** Opens the film and calls work(page). scale: output pixels per film unit. */
export async function open(dir, film, fonts, work, { scale = 1, log = console.log } = {}) {
  const pp = await import("file:///" + path.join(ROOT, "node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js").replace(/\\/g, "/")).then((m) => (m.default?.launch ? m.default : m));
  const srv = await serve(dir, film, fonts), errs = [], gpu = process.env.REEL_SOFTWARE ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : process.platform === "win32" ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"];
  let br; try {
    br = await pp.launch({ executablePath: findChrome(), args: gpu, protocolTimeout: 180000 });
    const p = await br.newPage(); p.on("pageerror", (e) => errs.push(`${e.message} ${(e.stack || "").split("\n").slice(1, 3).map((x) => x.trim().replace(/http:\/\/[^/]+/, "")).join(" < ")}`)); p.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 500)); });
    await p.setViewport({ width: film.w, height: film.h, deviceScaleFactor: scale }); await p.goto(`http://127.0.0.1:${srv.address().port}/`);
    const t0 = Date.now(); while (!(await p.evaluate(() => window.ready === true))) { if (errs.length || Date.now() - t0 > 90000) throw new Error(errs.length ? "the film has an error: " + errs.join("\n  ") : "the film did not start within 90 s"); await new Promise((r) => setTimeout(r, 100)); }
    const res = await work(p); if (errs.length) throw new Error("the film has an error: " + [...new Set(errs)].slice(0, 5).join("\n  ")); return res;
  } finally { await br?.close().catch(() => {}); srv.close(); }
}
export const shot = async (p, t, q = 92, type = "jpeg") => { await p.evaluate((x) => window.seek(x), t); for (let i = 0; ; i++) try { return Buffer.from(await p.screenshot({ type, ...(type === "jpeg" ? { quality: q } : {}), optimizeForSpeed: true })); } catch (e) { if (i > 2 || !/capture screenshot/i.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 1500)); } }; // a short memory squeeze should not end a render

/** Frames f0..f1 to one silent H.264 file. */
export async function clip(p, film, f0, f1, file, { crf = 16, W, H }) {
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(film.fps), "-c:v", "mjpeg", "-i", "-", "-vf", `scale=${W}:${H}:flags=lanczos:out_color_matrix=bt709:out_range=tv`, "-c:v", "libx264", "-preset", "medium", "-crf", String(crf), "-pix_fmt", "yuv420p", "-g", String(film.fps * 2), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", file]);
  let err = ""; ff.stderr.on("data", (d) => (err += d)); const done = new Promise((r) => ff.on("close", r));
  for (let i = f0; i < f1; i++) if (!ff.stdin.write(await shot(p, i / film.fps, 95))) await new Promise((r) => ff.stdin.once("drain", r));
  ff.stdin.end(); if ((await done) !== 0) throw new Error("ffmpeg failed: " + err);
}
