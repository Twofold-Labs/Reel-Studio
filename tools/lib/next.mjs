// The one thing to do next, so any session can pick up a half-finished video without guessing.
import fs from "node:fs";
import path from "node:path";
import { ROOT, exists } from "./util.mjs";
import { loadBrief, pending, hasVoice } from "./intake.mjs";
import { storyProblems, storyFile, loadType, engineOf } from "./story.mjs";
import { files, loadSpec, voiceProblem } from "./voice.mjs";
import { hasChapters, chapterProblems } from "./chapters.mjs";

export function nextStep(dir) {
  const brief = loadBrief(dir), P = path.relative(ROOT, dir).replace(/\\/g, "/"), has = (f) => exists(path.join(dir, f)), S = (step, todo) => ({ step, todo }), reel = (c) => `reel ${c}`;
  const ask = pending(structuredClone(brief)); if (ask.length) return S(`ask the user, then: ${reel(`answer ${P} key=value`)}`, ask.map((q) => `${q.id}: ${q.q}`));
  const t = brief.type && Number(brief.rules) >= 2 ? loadType(brief.type) : null, vo = hasVoice(brief), threeD = engineOf(brief) === "3d";
  if (t?.needs.voice && !vo) return S(`a ${t.name.toLowerCase()} needs narration: ${reel(`answer ${P} audio.voiceover=kokoro`)} (or recorded)`);
  if (t?.needs.story) {
    if (!exists(storyFile(dir))) return S(`test the idea: ${reel(`story ${P} --new`)}, then fill in story.yaml`);
    const p = storyProblems(dir, null); if (p.length) return S("fix story.yaml", p);
  }
  if (t && vo) {
    if (!exists(files(dir).spec)) return S("write the narration in audio/vo.yaml (playbook/voice.md, and the type's recipe in playbook/recipes)");
    const p = storyProblems(dir, loadSpec(dir).spec.lines.map((l) => l.text)); if (p.length) return S("fix the narration in audio/vo.yaml", p);
    const v = voiceProblem(dir); if (v) return S(/not approved/.test(v) ? `send the user the voice to listen to. After their yes: ${reel(`voice-approve ${P}`)}` : `make the voice: ${reel(`voice ${P}`)}`);
  }
  if (!has("PROPOSAL.md")) return S("write PROPOSAL.md (what happens when, on screen and in sound) and show it to the user");
  if (!brief.approved) return S(`ask the user to approve PROPOSAL.md. After their yes: ${reel(`answer ${P} approved=true`)}`);
  const main = threeD ? "film.js" : "index.html"; if (!has(main) && !hasChapters(dir)) return S(reel(`scaffold ${P}`));
  const chaptered = hasChapters(dir); if (!chaptered && /TODO/.test(fs.readFileSync(path.join(dir, main), "utf8"))) return S(`build the picture in ${main} (${threeD ? "engines/3d/README.md" : "the HyperFrames skills"}): hardest shot first, then look at it with ${reel(`stills ${P} 1,2,3`)}`);
  if (chaptered) { const p = chapterProblems(dir); if (p.length) return S("finish the chapters", p); }
  if (vo && t && !has("audio/mix.wav")) return S(has("audio/score.yaml") ? `${reel(`score ${P}`)}, then ${reel(`mix ${P}`)}` : `write audio/score.yaml (playbook/audio.md), then ${reel(`score ${P}`)} and ${reel(`mix ${P}`)}`);
  const out = path.join(dir, "renders", `${path.basename(dir)}.mp4`), src = [main, "film.yaml", "audio/mix.wav", ...(chaptered ? fs.readdirSync(path.join(dir, "compositions")).map((f) => `compositions/${f}`) : [])].filter(has).map((f) => fs.statSync(path.join(dir, f)).mtimeMs);
  if (!exists(out) || fs.statSync(out).mtimeMs < Math.max(0, ...src)) return S(`${reel(`check ${P}`)}, then ${reel(`render ${P} --draft`)}, watch it, then ${reel(`render ${P}`)}`);
  return S(`rendered. ${reel(`scan ${path.relative(ROOT, out).replace(/\\/g, "/")}`)}, send it to the user, and later note how it did: ${reel(`log ${P} views7=...`)}`);
}
