// A brand's list of ideas (brands/<slug>/ideas.yaml), best first. Private like the rest of the brand.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT, exists } from "./util.mjs";
import { Brand } from "./brand.mjs";
import { SCORES, loadType } from "./story.mjs";

const file = (slug) => path.join(new Brand(slug).dir, "ideas.yaml"), keys = Object.keys(SCORES);
const HEAD = `# Ideas for this brand. scores: ${keys.join(", ")} (0 to 5 each). Facts are NOT checked yet: find sources in story.yaml before writing a script.\n`;
const read = (slug) => (exists(file(slug)) ? YAML.parse(fs.readFileSync(file(slug), "utf8"))?.ideas ?? [] : []);
const save = (slug, ideas) => fs.writeFileSync(file(slug), HEAD + YAML.stringify({ ideas }, { lineWidth: 0 }).replace(/scores:\n((?:\s+- [\d.]+\n?)+)/g, (_, l) => `scores: [${l.match(/[\d.]+/g).join(", ")}]\n`));
const total = (x) => (x.scores ?? []).reduce((a, b) => a + b, 0);
/** Waiting ideas, best first. The number stays with the idea, whatever the order. */
export function ideas(slug) {
  const made = new Set(); const d = path.join(ROOT, "projects", slug);
  if (exists(d)) for (const p of fs.readdirSync(d)) { const f = path.join(d, p, "brief.yaml"); if (exists(f)) { const n = YAML.parse(fs.readFileSync(f, "utf8"))?.idea_number; if (n) made.add(n); } }
  return read(slug).map((x) => ({ ...x, total: total(x), started: made.has(x.n) })).sort((a, b) => a.started - b.started || b.total - a.total);
}
export function addIdea(slug, { idea, type, hook = "", scores }) {
  if (!idea) throw new Error('usage: reel ideas <brand> --add "the idea" --type=story --scores=4,5,4,4 [--hook="first line"]'); loadType(type ?? "story");
  const s = String(scores ?? "").split(",").map(Number); if (s.length !== 4 || s.some((v) => !(v >= 0 && v <= 5))) throw new Error(`--scores needs four numbers from 0 to 5: ${keys.join(", ")}`);
  const all = read(slug), n = Math.max(0, ...all.map((x) => x.n)) + 1; all.push({ n, idea, type: type ?? "story", hook, scores: s }); save(slug, all); return n;
}
export function takeIdea(slug, n) { const x = read(slug).find((i) => i.n === Number(n)); if (!x) throw new Error(`${slug} has no idea number ${n}`); return x; }
