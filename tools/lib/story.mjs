// Types, looks and the story check: decide what makes the idea worth watching before any voice or picture work starts.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT, exists, readYaml, getPath } from "./util.mjs";
import { loadBrief } from "./intake.mjs";

const list = (kind) => fs.readdirSync(path.join(ROOT, kind)).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -5));
export const types = () => list("types"), looks = () => list("looks");
export const loadType = (t) => { const f = path.join(ROOT, "types", `${t}.yaml`); if (!exists(f)) throw new Error(`no video type '${t}'. Types: ${types().join(", ")}`); return { id: t, ...readYaml(f) }; };
export const loadLook = (l) => { const f = path.join(ROOT, "looks", `${l}.yaml`); if (!exists(f)) throw new Error(`no look '${l}'. Looks: ${looks().join(", ")}`); return { id: l, ...readYaml(f) }; };
export const engineOf = (brief) => (brief.look ? loadLook(brief.look).engine : "hyperframes");

export const SCORES = {
  familiar: "Does almost everyone already know the subject?", surprise: "Is there a true fact that makes people say 'wait, what?'",
  visible: "Can you see it happen, rather than be told?", payoff: "Does the end answer the opening in one clear moment?",
};
export const storyFile = (dir) => path.join(dir, "story.yaml");
export function storyTemplate(brief) {
  const t = loadType(brief.type), dur = Number(brief.duration) || t.length.ideal; let at = 0;
  const beats = t.structure.map((b) => { const r = { at: +at.toFixed(1), to: +(at + b.share * dur).toFixed(1), beat: b.beat, job: b.job, show: "", trick: "" }; at += b.share * dur; return r; });
  return `# The idea on trial. Fill this in BEFORE writing the narration, then run: node tools/reel.mjs story <project>\n` + YAML.stringify({
    idea: brief.idea ?? "", scores: Object.fromEntries(Object.keys(SCORES).map((k) => [k, 0])), openings: ["", "", ""], opening: 0, payoff: "", ...(t.needs.mystery ? { reason: "", doubter: "" } : {}), claims: [{ say: "", source: "" }], beats,
  }).replace(/^scores:/m, `# 0 to 5 each, scored honestly.${Object.entries(SCORES).map(([k, q]) => `\n#   ${k}: ${q}`).join("")}\nscores:`).replace(/^openings:/m, "# three different first lines, then the number of the one you chose (1 to 3)\nopenings:")
    .replace(/^payoff:/m, "# the line that answers the opening, exactly as narrated\npayoff:").replace(/^reason:/m, "# the narrated line that finally explains the strange opening. It must come in the second half\nreason:").replace(/^doubter:/m, "# who says it will not work, and how we see it. True stories: only what was reported. Nobody doubted? Write 'nobody: ' and what stands in the way instead\ndoubter:").replace(/^claims:/m, "# every fact the video states, with where it comes from (a web address, 'own work' or 'made up')\nclaims:").replace(/^beats:/m, `# what is on screen, moment by moment. Tricks that suit this type: ${(t.tricks ?? []).join(", ")}\nbeats:`);
}
const flat = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Problems that must be fixed before the voice. `script`: the narration lines, once they exist. */
export function storyProblems(dir, script) {
  const brief = loadBrief(dir), t = loadType(brief.type), out = [];
  if (!t.needs.story) return out;
  if (!exists(storyFile(dir))) return [`No story.yaml. Create it with: node tools/reel.mjs story ${path.relative(ROOT, dir).replace(/\\/g, "/")} --new`];
  const s = readYaml(storyFile(dir)), sc = Object.keys(SCORES).map((k) => [k, Number(s.scores?.[k]) || 0]), sum = sc.reduce((a, b) => a + b[1], 0);
  for (const [k, v] of sc) if (v < 3) out.push(`The idea scores ${v} of 5 for '${k}': ${SCORES[k]} Change the angle or the idea.`);
  if (sum < 15) out.push(`The idea scores ${sum} of 20. It needs at least 15 before work starts.`);
  const ops = (s.openings ?? []).filter((x) => String(x).trim());
  if (new Set(ops.map(flat)).size < 3) out.push("Write three different openings.");
  const chosen = s.openings?.[Number(s.opening) - 1];
  if (!chosen) out.push("Choose an opening (opening: 1, 2 or 3).");
  if (!String(s.payoff ?? "").trim()) out.push("Write the payoff line.");
  if (t.needs.sources) { const c = (s.claims ?? []).filter((x) => String(x.say).trim()); if (!c.length) out.push("List the facts the video states, each with a source."); for (const x of c) if (!/^https?:\/\/|^(made up|own work)/i.test(String(x.source ?? ""))) out.push(`No source for: "${x.say}"`); }
  const quiet = (s.beats ?? []).filter((b) => !String(b.show ?? "").trim()); if (!s.beats?.length || quiet.length) out.push(`Say what is on screen for every beat${quiet.length ? ` (missing: ${quiet.map((b) => b.beat).join(", ")})` : ""}.`);
  const held = t.needs.mystery && Number(brief.rules) >= 3, W = (x) => flat(x).split(" ").filter(Boolean).length;
  if (held && !String(s.reason ?? "").trim()) out.push("Write the reason: the line that explains the strange opening, held back for the second half.");
  if (held && !String(s.doubter ?? "").trim()) out.push("Say who doubts it will work, or 'nobody: ' and what stands in the way.");
  if (!(s.beats ?? []).some((b) => /question/i.test(b.trick ?? ""))) out.push("No beat opens a question the viewer has to wait for (trick: open question).");
  if (script?.length) {
    const all = flat(script.join(" "));
    if (chosen && !flat(script.slice(0, 3).join(" ")).startsWith(flat(chosen))) out.push("The narration does not start with the chosen opening.");
    if (s.payoff && !all.includes(flat(s.payoff))) out.push("The payoff line is not in the narration.");
    else if (s.payoff && all.indexOf(flat(s.payoff)) < all.length * 0.5) out.push("The payoff comes in the first half. Hold it back.");
    if (held) {
      const spot = (x) => all.indexOf(flat(x)), r = String(s.reason ?? "").trim() ? spot(s.reason) : null;
      if (r === -1) out.push("The reason line is not in the narration."); else if (r !== null && r < all.length * 0.45) out.push("The reason comes too early. Open with what happens and explain it in the second half.");
      const tail = s.payoff && spot(s.payoff) >= 0 ? W(all.slice(spot(s.payoff) + flat(s.payoff).length)) : 0; if (tail > (t.pacing.max_tail ?? 14)) out.push(`The narration goes on for ${tail} words after the payoff. Stop within ${t.pacing.max_tail ?? 14}: end at the peak.`);
    }
  }
  return out;
}

/** Words a minute that still sound right, for any type. Outside this the voice drags, or starts to swallow words. */
export const SPEECH = [105, 225];
/** The numbers the checks use: from the video's type, or null for older projects. */
export const pacing = (brief) => (brief.type ? loadType(brief.type).pacing : null);

// ---- what worked: one line per video, kept on this computer only -------------------------------------------------------------
const LOG = path.join(ROOT, "results.jsonl");
export function logResult(dir, row) {
  const p = path.relative(path.join(ROOT, "projects"), dir).replace(/\\/g, "/"), all = results(), i = all.findIndex((r) => r.project === p), cur = i >= 0 ? all[i] : { project: p };
  const { lesson, ...rest } = row; Object.assign(cur, rest);
  if (lesson) { cur.lessons = [...(cur.lessons ?? []), String(lesson)]; if (cur.lessons.length > 3) throw new Error("three lessons per video at most: replace one in results.jsonl"); }
  if (i >= 0) all[i] = cur; else all.push(cur);
  fs.writeFileSync(LOG, all.map((r) => JSON.stringify(r)).join("\n") + "\n"); return cur;
}
export const results = () => (exists(LOG) ? fs.readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
export const typeOf = (brief) => getPath(brief, "type");
