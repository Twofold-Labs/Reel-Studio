#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { spawnSync } from "node:child_process";
import { ROOT, exists, rel, resolveProject, hf, red, yellow, green, dim, copyDir, getPath, readYaml } from "./lib/util.mjs";
import { FORMATS } from "./lib/formats.mjs";
import { Brand, listBrands, genAsset, fetchAssets, STYLE_PRESETS, ENERGY } from "./lib/brand.mjs";
import * as intake from "./lib/intake.mjs";
import { scaffold, sync, prepare } from "./lib/scaffold.mjs";
import { check, report } from "./lib/check.mjs";
import * as audio from "./lib/audio.mjs";
import * as voice from "./lib/voice.mjs";
import * as story from "./lib/story.mjs";
import * as picture from "./lib/picture.mjs";
import * as E3 from "./lib/engine3d.mjs";
import { mix, meter } from "./lib/sound.mjs";
import { score } from "./lib/score.mjs";
import { cast } from "./lib/cast.mjs";
import * as chapters from "./lib/chapters.mjs";
import * as ideas from "./lib/ideas.mjs";
import { nextStep } from "./lib/next.mjs";
const { engineOf } = story;

const [cmd, ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(rest.filter((a) => a.startsWith("--")).map((a) => { const i = a.indexOf("="); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const pos = rest.filter((a) => !a.startsWith("--"));
const die = (m) => { console.error(red(`error: ${m}`)); process.exit(1); };

const HELP = `reel: many kinds of video, for any brand

 start     new <brand> <name> [--type=T] [--look=L] [--idea=N] [key=value ...]   new video with the brand's saved settings; T, L and key=value change them for this one
           intake <project>                    the settings in use, and what still has to be asked (JSON)
           answer <project> key=value ...      change this video only (approved=true only after the user OKs PROPOSAL.md)
           status <project>                    where is this project, and what comes next?
           ideas <brand> [--add="..." --type=T --scores=4,5,4,4 --hook="..."]   scored ideas, best first
 story     story <project> [--new]             score the idea, pick an opening, check payoff and sources (story.yaml)
 voice     voice <project> [--fresh] [--prefix=P]        speak audio/vo.yaml (or use your recording), check every word, place the pauses
           voice-try <project> <line> "find=>replace" ...  hear other pronunciations of one line
           voice-approve <project>             lock the voice after the user has listened and said yes
           srt <project>                       subtitle file from the real word times
 build     scaffold <project>                  create the project for its look (HyperFrames, or our 3D engine)
           sync <project>                      regenerate BRIEF.md, frame.md, brand files after a change
           stills <project> 0,1.5,3 [--cols=6] frames as one contact sheet (renders/stills.jpg)
           thumb <project> [seconds]           the film's thumbnail, or one full-quality frame
 sound     score <project>                     music and effects timed to the spoken words, from audio/score.yaml (playbook/audio.md)
           synth <project>                     the older offline bed for flat brand reels, from audio/cues.json
           mix <project>                       voice + music + effects at -14 LUFS (audio/mix.wav)
           meter <project>                     loudness of each part, second by second
 finish    check <project> [--no-approval]     everything that can be measured before rendering
           chapters <project>                  long videos: when each chapter starts and how long it is
           render <project> [--draft] [--force] [--from=S --to=S] [--ch=3,5] [--workers=2] [--fps=30] [--quality=looks|delivery|draft]
           scan <video.mp4>                    find blank, frozen or flashing frames in a finished video
           sheet <video.mp4> [--count=24]      contact sheet of a finished video
           validate <project>                  run a HyperFrames project in headless Chrome to catch errors
           studio <project>                    OPTIONAL live HyperFrames preview (Ctrl+C to stop)
 learn     log <project> key=value ...         note tokens, minutes, verdict, views7, lesson (this computer only)
           results                             what worked so far
 brands    brand <slug> [key=value ...] [--type=T]   show or save the settings every video of the brand starts with (or only its T videos)
           cast <brand> [character]            a sheet per reusable character: sides, faces, poses
           new-brand <slug>   gen-asset <slug> wordmark|monogram   fetch-assets <slug>
 system    list   doctor   setup`;

const pairs = (list) => Object.fromEntries(list.map((p) => { const i = p.indexOf("="); if (i < 1) die(`expected key=value, got '${p}'`); const v = p.slice(i + 1); return [p.slice(0, i), v !== "" && !isNaN(v) ? Number(v) : v]; }));
/** The offline music bed is a generated file: make it when it is missing. */
const makeBed = (dir) => { if (!is3d(dir) && getPath(intake.loadBrief(dir), "audio.music") === "synth" && exists(path.join(dir, "audio/cues.json")) && !exists(path.join(dir, "audio/bed.wav"))) { console.log("  making audio/bed.wav"); audio.synth(dir); } };
const is3d = (dir) => engineOf(intake.loadBrief(dir)) === "3d";

async function main() {
  switch (cmd) {
    case undefined: case "help": case "--help": console.log(HELP); return;

    case "list": {
      console.log("brands:   ", listBrands().join(", "));
      for (const b of listBrands()) { const d = path.join(ROOT, "projects", b); if (exists(d)) { const ps = fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); if (ps.length) console.log(`projects/${b}:`, ps.join(", ")); } }
      console.log("types:    ", story.types().map((t) => `${t} (${story.loadType(t).for})`).join("\n           "));
      console.log("looks:    ", story.looks().map((t) => `${t} (${story.loadLook(t).for})`).join("\n           "));
      console.log("recipes:  ", fs.readdirSync(path.join(ROOT, "playbook/recipes")).map((f) => f.replace(".md", "")).join(", "));
      console.log("formats:  ", Object.entries(FORMATS).map(([k, v]) => `${k} (${v.w}x${v.h})`).join(", "));
      console.log("styles:   ", Object.entries(STYLE_PRESETS).map(([k, v]) => `${k} (${v.note})`).join(", "));
      console.log("energy:   ", Object.entries(ENERGY).map(([k, v]) => `${k} (${v.note})`).join("; "));
      return;
    }

    case "cast": { if (!pos[0]) die("reel cast <brand> [character]"); for (const f of await cast(pos[0], pos[1])) console.log(rel(f)); return; }
    case "new-brand": {
      const slug = pos[0]; if (!slug) die("usage: new-brand <slug>");
      const dst = path.join(ROOT, "brands", slug); if (exists(dst)) die("brand already exists");
      copyDir(path.join(ROOT, "brands", "_template"), dst); fs.mkdirSync(path.join(dst, "assets"), { recursive: true });
      const f = path.join(dst, "brand.yaml"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("slug: brand-slug", `slug: ${slug}`));
      console.log(`created ${rel(dst)}/brand.yaml -> fill it from the brand's own site (CLAUDE.md §1)`); return;
    }

    case "new": {
      const [brand, name] = pos; if (!brand || !name) die("usage: new <brand> <name> [--type=T] [--look=L] [--idea=N] [--recipe=R] [key=value ...]");
      new Brand(brand);
      const dir = path.join(ROOT, "projects", brand, name); if (exists(path.join(dir, "brief.yaml"))) die("project already exists");
      const b = { brand, rules: 3 }; // rules 2: type, look, story check and voice approval are required. 3: a story also holds back its reason, has a doubter and stops at the peak
      if (flags.type) b.type = story.loadType(flags.type).id; if (flags.look) b.look = story.loadLook(flags.look).id; if (flags.recipe) { if (!exists(path.join(ROOT, "playbook/recipes", `${flags.recipe}.md`))) die(`no recipe '${flags.recipe}'`); b.recipe = flags.recipe; }
      const set = pos.slice(2); if (flags.idea) { const x = ideas.takeIdea(brand, flags.idea); b.idea = x.idea; b.idea_number = x.n; if (x.notes) b.idea_notes = x.notes; if (!b.type) b.type = x.type; }
      b._decided_by = Object.fromEntries(["type", "look", "idea"].filter((k) => b[k]).map((k) => [k, "user"])); fs.mkdirSync(path.join(dir, "audio"), { recursive: true }); intake.saveBrief(dir, b); intake.answer(dir, set, { quiet: true });
      console.log(`created ${rel(dir)}/brief.yaml`); intake.intake(dir); return;
    }

    case "ideas": {
      const slug = pos[0]; if (!slug) die("usage: ideas <brand>"); if (flags.add) { console.log(`idea ${ideas.addIdea(slug, { ...flags, idea: flags.add })} saved`); return; }
      const l = ideas.ideas(slug); console.log(l.length ? l.map((x) => `${String(x.n).padStart(3)}. ${x.total}/20 ${x.started ? "(started) " : ""}[${x.type}] ${x.idea}${x.hook ? `\n        "${x.hook}"` : ""}${x.notes ? " (has notes)" : ""}`).join("\n") + `\nstart one: reel new ${slug} <name> --idea=N   (check its facts first)` : "no ideas yet: reel ideas <brand> --add=..."); return;
    }
    case "brand": {
      const slug = pos[0]; if (!slug) die("usage: brand <slug> [key=value ...] [--type=T]");
      if (pos.length > 1) console.log(`saved in ${rel(intake.saveToBrand(slug, pos.slice(1), { type: flags.type }))}`);
      const s = intake.brandSettings(slug); console.log(`${s.name}${s.ready ? "" : "  (nothing saved yet: these are only our suggestions)"}\nusual type: ${s.usual ?? "not set, so it is asked"}`);
      for (const { type, brief: b } of s.rows) console.log(`  ${type.padEnd(12)} ${b.look}, ${getPath(b, "format.preset")}, ${b.duration} s, ${getPath(b, "style.preset")}/${getPath(b, "style.energy")}, voice: ${getPath(b, "audio.voiceover") === "none" ? "none" : `${getPath(b, "audio.voice") ?? getPath(b, "audio.voiceover")} x${getPath(b, "audio.speed") ?? 1}`}, music: ${getPath(b, "audio.music")}, captions: ${b.captions ?? "-"}, ending: ${b.cta}`); return;
    }
    case "chapters": { for (const c of chapters.chapters(resolveProject(pos[0]))) console.log(`ch${String(c.n).padStart(2, "0")}  ${c.a.toFixed(3)}-${c.b.toFixed(3)} s  data-duration="${+(c.b - c.a).toFixed(3)}"  "${c.first.slice(0, 60)}"`); return; }

    case "intake": { const dir = resolveProject(pos[0]); intake.intake(dir, { useDefaults: !!flags["use-defaults"] }); return; }
    case "answer": { const dir = resolveProject(pos[0]); intake.answer(dir, pos.slice(1)); return; }

    case "scaffold": {
      const dir = resolveProject(pos[0]);
      for (const l of scaffold(dir, { force: !!flags.force })) console.log("  " + l);
      console.log(green("scaffolded.") + (is3d(dir) ? " Next: build the shots in film.js (engines/3d/README.md). Do the hardest shot first and look at it with `reel stills`." : ` Next: hand over to /hyperframes (it finds BRIEF.md and without asking brief questions).`)); return;
    }
    case "sync": { console.log(sync(resolveProject(pos[0]))); return; }

    case "status": {
      const dir = resolveProject(pos[0]), brief = intake.loadBrief(dir);
      const todo = intake.pending(structuredClone(brief));
      console.log(`project:    ${rel(dir)}\nbrand:      ${brief.brand ?? "-"}\nintake:     ${todo.length ? "incomplete: " + todo.map((q) => q.id).join(", ") : "complete"}`);
      console.log(`PROPOSAL:   ${exists(path.join(dir, "PROPOSAL.md")) ? "written" : "missing"}   approved: ${brief.approved ? "yes" : "no"}`);
      console.log(`scaffolded: ${exists(path.join(dir, "hyperframes.json")) || exists(path.join(dir, "film.js")) ? "yes" : "no"}   composition: ${["index.html", "film.js"].filter((f) => exists(path.join(dir, f))).join(", ") || "-"}`);
      if (brief.type) console.log(`type/look:  ${brief.type} / ${brief.look ?? "-"} (engine: ${engineOf(brief)})`);
      const n = nextStep(dir); console.log(`next:       ${n.step}${n.todo?.length ? "\n" + n.todo.map((x) => "  - " + x).join("\n") : ""}`);
      const rd = path.join(dir, "renders"); console.log(`renders:    ${exists(rd) ? fs.readdirSync(rd).filter((f) => !f.startsWith(".")).join(", ") || "-" : "-"}`); return;
    }

    case "check": {
      const dir = resolveProject(pos[0]); prepare(dir); makeBed(dir); console.log(`check ${rel(dir)}:`);
      const { blocking } = report(await check(dir, { requireApproval: !flags["no-approval"] }));
      process.exit(blocking.length ? 1 : 0);
    }

    case "render": {
      const dir = resolveProject(pos[0]); const brief = intake.loadBrief(dir); for (const m of prepare(dir)) console.log(`  rebuilt ${m}`);
      makeBed(dir);
      if (!flags.force) {
        console.log("checks:");
        const { blocking } = report(await check(dir));
        if (blocking.length) die("Not rendering: fix the above (or pass --force).");
      }
      fs.mkdirSync(path.join(dir, "renders"), { recursive: true });
      const name = path.basename(dir) + (flags.draft ? ".draft" : "");
      const out = path.join("renders", `${name}.mp4`);
      if (is3d(dir)) {
        const t0 = Date.now(), num = (v) => (v === undefined ? undefined : Number(v)), part = flags.from !== undefined || flags.to !== undefined, file = path.join(dir, part ? out.replace(".mp4", ".part.mp4") : out);
        console.log(`rendering ${rel(dir)} with the 3D engine`); const p = await E3.render3d(dir, brief, file, { draft: !!flags.draft, workers: Number(flags.workers ?? 2), from: num(flags.from), to: num(flags.to) });
        console.log(green(`done -> ${rel(file)}`) + ` (${p.w}x${p.h}, ${p.frames} frames, ${p.seconds.toFixed(2)} s, sound: ${p.audio ?? "none"}, ${((Date.now() - t0) / 1000).toFixed(0)} s to render)`); return;
      }
      const q = flags.quality ?? (flags.draft ? "draft" : "looks");
      if (chapters.hasChapters(dir)) { const p = chapters.renderChapters(dir, path.join(dir, out), { quality: q, workers: Number(flags.workers ?? 2), only: flags.ch ? String(flags.ch).split(",").map(Number) : undefined }); console.log(green(`done -> ${path.join(rel(dir), out)}`) + ` (${p.w}x${p.h}, ${p.frames} frames, ${p.seconds.toFixed(2)} s, sound: ${p.audio ?? "none"})`); return; }
      console.log(`rendering ${rel(dir)} -> ${out} (quality ${q}, ${flags.fps ?? 30} fps)`);
      const r = hf(["render", "-o", out, "-f", String(flags.fps ?? 30), "-q", q, ...(flags.docker ? ["--docker"] : [])], { cwd: dir, capture: false });
      if (r.code !== 0) die("hyperframes render failed. Run `node tools/reel.mjs doctor` (Chrome Headless Shell is required: `node tools/reel.mjs setup`).");
      console.log(green(`done -> ${path.join(rel(dir), out)}`)); return;
    }

    case "validate": { const r = hf(["validate"], { cwd: resolveProject(pos[0]), capture: false }); process.exit(r.code); }
    case "studio": {
      console.log(yellow("Starting the Studio preview (long-lived server + Chrome workers). Ctrl+C when finished; it is NOT needed to render."));
      const r = hf(["preview"], { cwd: resolveProject(pos[0]), capture: false }); process.exit(r.code);
    }

    case "story": {
      const dir = resolveProject(pos[0]), brief = intake.loadBrief(dir), f = story.storyFile(dir); if (!brief.type) die("this project has no type yet: reel answer <project> type=story");
      if (flags.new) { if (exists(f)) die("story.yaml already exists"); fs.writeFileSync(f, story.storyTemplate(brief)); console.log(`created ${rel(f)}: fill it in, then run this again without --new`); return; }
      let lines = null; try { lines = voice.loadSpec(dir).spec.lines.map((l) => l.text); } catch { /* the narration may not be written yet */ }
      const p = story.storyProblems(dir, lines); console.log(p.length ? p.map((x) => `  - ${x}`).join("\n") : green("the story is ready") + (lines ? " and the narration follows it" : ". Next: write audio/vo.yaml")); process.exit(p.length ? 1 : 0);
    }
    case "voice": {
      const dir = resolveProject(pos[0]), brief = intake.loadBrief(dir), prefix = flags.prefix ? String(flags.prefix) : "";
      if (Number(brief.rules) >= 2 && brief.type && !prefix) { const p = story.storyProblems(dir, voice.loadSpec(dir).spec.lines.map((l) => l.text)); if (p.length && !flags.force) die("fix the story first:\n  - " + p.join("\n  - ")); }
      if (getPath(brief, "audio.voiceover") === "recorded" && !voice.loadSpec(dir, prefix).spec.recording) { const f = voice.files(dir, prefix).spec, y = YAML.parse(fs.readFileSync(f, "utf8")); y.recording = getPath(brief, "audio.recording"); fs.writeFileSync(f, YAML.stringify(y)); }
      const r = voice.makeVoice(dir, { prefix, fresh: !!flags.fresh });
      for (const l of r.T.lines) console.log(`  ${String(l.id).padStart(2)}. ${l.s.toFixed(2)}-${l.e.toFixed(2)} s  ${l.text.slice(0, 80)}`);
      console.log(`${r.made} of ${r.T.lines.length} lines made; ${r.words} words, ${r.wpm} a minute, ${r.T.total.toFixed(2)} s -> ${rel(r.out)}`);
      if (r.wrong.length) { console.log(yellow("The voice does not match the script here:")); for (const w of r.wrong) console.log(`  line ${w.line}: ${w.diff.map((d) => `"${d.script}" heard as "${d.heard}"`).join("; ")}`); process.exit(1); }
      console.log(green("every word matches the script.") + " Let the user listen, then: reel voice-approve <project>"); return;
    }
    case "voice-try": { const dir = resolveProject(pos[0]); for (const v of voice.tryLine(dir, Number(pos[1]), pos.slice(2), { prefix: flags.prefix ? String(flags.prefix) : "" })) console.log(`  v${v.v} ${v.wrong.length ? yellow("differs") : green("matches")}  ${v.heard}\n     ${v.phonemes ?? ""}\n     ${rel(v.file)}`); return; }
    case "voice-approve": { const v = voice.approveVoice(resolveProject(pos[0]), { prefix: flags.prefix ? String(flags.prefix) : "" }); console.log(green(`voice locked (${v}).`) + " If the script or its delivery changes, it must be made and approved again."); return; }
    case "srt": { const r = voice.writeSrt(resolveProject(pos[0]), flags.prefix ? String(flags.prefix) : ""); console.log(`${rel(r.out)}: ${r.cues} subtitles`); return; }
    case "stills": {
      const dir = resolveProject(pos[0]), brief = intake.loadBrief(dir), ts = String(pos[1] ?? "0").split(",").map(Number); fs.mkdirSync(path.join(dir, "renders"), { recursive: true }); const out = flags.out ? path.resolve(String(flags.out)) : path.join(dir, "renders", "stills.jpg");
      if (is3d(dir)) await E3.stills(dir, brief, ts, out, { cols: Number(flags.cols ?? 6), w: Number(flags.w ?? 320), scale: Number(flags.scale ?? 0.5) });
      else { prepare(dir); const d = path.join(dir, "snapshots"); fs.rmSync(d, { recursive: true, force: true }); const r = hf(["snapshot", "--at", ts.join(",")], { cwd: dir }); if (!exists(d)) die("hyperframes snapshot failed:\n" + r.out + r.err); const im = fs.readdirSync(d).filter((f) => /at-[\d.]+s.*\.png$/.test(f)).map((f) => ({ input: path.join(d, f), label: f.match(/at-([\d.]+)s/)[1] })).sort((a, b) => a.label - b.label), F = FORMATS[getPath(brief, "format.preset", "reel_9x16")]; await picture.sheet(im, out, { cols: Number(flags.cols ?? 6), w: Number(flags.w ?? 320), ratio: F.h / F.w }); }
      console.log(rel(out)); return;
    }
    case "thumb": { const dir = resolveProject(pos[0]); if (!is3d(dir)) die("thumb works with the 3D engine; for HyperFrames use `reel stills`"); fs.mkdirSync(path.join(dir, "renders"), { recursive: true }); console.log(rel(await E3.still(dir, intake.loadBrief(dir), Number(pos[1] ?? -1), path.join(dir, "renders", pos[1] == null ? "thumbnail.png" : "frame.png")))); return; }
    case "score": { const r = score(resolveProject(pos[0])); console.log(`audio/music.wav (${r.music} parts), audio/sfx.wav (${r.sfx} sounds)`); return; }
    case "mix": {
      const dir = resolveProject(pos[0]), brief = intake.loadBrief(dir), tf = voice.files(dir).timing, T = exists(tf) ? JSON.parse(fs.readFileSync(tf, "utf8")) : { total: Number(brief.duration), lines: [] }, cf = path.join(dir, "film.yaml"), c = exists(cf) ? readYaml(cf).mix ?? {} : {}, has = (f) => (exists(path.join(dir, f)) ? [f] : []);
      const r = mix(dir, { T, to: exists(cf) ? readYaml(cf).duration ?? T.total : T.total, music: has("audio/music.wav"), sfx: has("audio/sfx.wav"), musicGain: c.music ?? 0, sfxGain: c.sfx ?? 0, fadeOut: c.fade_out ?? 0 }); console.log(`${rel(dir)}/${r.out}: ${r.seconds} s, ${r.lufs} LUFS, peak ${r.peak} dB, ${r.clips} voice clips`); return;
    }
    case "meter": { const f = (x) => (x < -70 ? "     -" : x.toFixed(1).padStart(6)); console.log("  s  voice  music    sfx"); for (const r of meter(resolveProject(pos[0]))) console.log(String(r.s).padStart(3), f(r.voice), f(r.music), f(r.sfx)); return; }
    case "scan": {
      const py = audio.findPython(); if (!py) die("scan needs Python 3 with numpy"); const r = spawnSync(py[0], [...py.slice(1), path.join(ROOT, "tools/check/scan.py"), path.resolve(pos[0]), ...(flags.freeze ? [`--freeze=${flags.freeze}`] : [])], { encoding: "utf8" }); if (r.status !== 0) die(r.stderr); const j = JSON.parse(r.stdout), bad = j.blank.length + j.frozen.length + j.flash.length;
      console.log(`${j.frames} frames, ${j.seconds} s`); for (const [k, l] of [["blank", j.blank], ["frozen", j.frozen]]) for (const [a, b] of l) console.log(yellow(`  ${k} ${a}-${b} s`)); for (const t of j.flash) console.log(yellow(`  single odd frame at ${t} s`)); if (!bad) console.log(green("  no blank, frozen or flashing frames")); process.exit(bad ? 1 : 0);
    }
    case "sheet": { const f = path.resolve(pos[0]), out = flags.out ? path.resolve(String(flags.out)) : f.replace(/\.\w+$/, ".sheet.jpg"); await picture.videoSheet(f, out, { count: Number(flags.count ?? 24), cols: Number(flags.cols ?? 6) }); console.log(out); return; }
    case "log": { console.log(JSON.stringify(story.logResult(resolveProject(pos[0]), pairs(pos.slice(1))))); return; }
    case "results": { const r = story.results().sort((a, b) => (b.views7 ?? -1) - (a.views7 ?? -1)); if (!r.length) console.log("nothing logged yet: reel log <project> views7=1200 lesson=\"...\""); for (const x of r) console.log(`${String(x.views7 ?? "-").padStart(9)} views in 7 days  ${x.project}${x.tokens ? `  ${x.tokens} tokens` : ""}${x.minutes ? `  ${x.minutes} min to render` : ""}${x.verdict ? `  "${x.verdict}"` : ""}${(x.lessons ?? []).map((l) => `\n            - ${l}`).join("")}`); return; }
    case "synth": { console.log(audio.synth(resolveProject(pos[0]))); return; }

    case "gen-asset": {
      const [slug, kind] = pos; if (!slug || !kind) die("usage: gen-asset <slug> wordmark|monogram");
      console.log("generated placeholder ->", rel(genAsset(new Brand(slug), kind))); return;
    }
    case "fetch-assets": { for (const l of await fetchAssets(new Brand(pos[0]))) console.log(l); return; }

    case "doctor": {
      let bad = 0;
      for (const [ok, label, hint] of audio.doctor()) { console.log(` ${ok ? green("✓") : red("✗")} ${label}${ok ? "" : dim("  (" + hint + ")")}`); if (!ok && !/optional|only needed/.test(hint)) bad++; }
      process.exit(bad ? 1 : 0);
    }
    case "setup": {
      console.log("1/2 Chrome Headless Shell (needed to render)…"); hf(["browser", "ensure"], { capture: false });
      console.log("2/2 HyperFrames agent skills (core set)…"); hf(["skills", "update"], { capture: false });
      console.log("done. Run: node tools/reel.mjs doctor"); return;
    }
    default: die(`unknown command '${cmd}'. Try: node tools/reel.mjs help`);
  }
}
main().catch((e) => die(e.message));
