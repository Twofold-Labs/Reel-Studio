// npm test: every shared tool, in parallel where they do not depend on each other.
import { spawn } from "node:child_process"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), run = (f) => new Promise((ok) => { const p = spawn(process.execPath, [path.join(here, f)]); let o = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (o += d)); p.on("close", (c) => { console.log(`--- ${f}\n${o.trim()}`); ok(c); }); });
const r = await Promise.all(["units.mjs", "engine.mjs", "example.mjs"].map(run)); process.exit(r.some(Boolean) ? 1 : 0);
