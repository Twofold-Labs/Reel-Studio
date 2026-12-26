import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT, readYaml, exists, getPath, setPath, rel } from "./util.mjs";
import { Brand, listBrands } from "./brand.mjs";
import { storyProblems, loadType, loadLook, types } from "./story.mjs";
import { voiceProblem, loadSpec } from "./voice.mjs";

/** Narration of any kind: generated or the user's own recording. */
export const hasVoice = (brief) => ["kokoro", "recorded"].includes(getPath(brief, "audio.voiceover"));

export const questions = () => readYaml(path.join(ROOT, "questions.yaml")).questions;
const briefFile = (dir) => path.join(dir, "brief.yaml");
export const loadBrief = (dir) => (exists(briefFile(dir)) ? readYaml(briefFile(dir)) : {});
export function saveBrief(dir, brief) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(briefFile(dir),
    "# OUR brief: the user's intake answers + approval. Edit via: node tools/reel.mjs answer <project> key=value ...\n" +
    "# BRIEF.md (for HyperFrames) is generated from this file by `reel sync`.\n" + YAML.stringify(brief));
}

function brandOf(brief) {
  const slug = getPath(brief, "brand");
  try { return slug && exists(path.join(ROOT, "brands", slug, "brand.yaml")) ? new Brand(slug) : null; } catch { return null; }
}

function applies(q, brief, brand) {
  for (const [key, want] of Object.entries(q.when ?? {})) {
    const have = key === "_brand_has_logo" ? !!brand?.hasLogo() : getPath(brief, key);
    const wants = Array.isArray(want) ? want : [want];
    if (!wants.includes(have)) return false;
  }
  return true;
}

/** Has the brand saved any video settings yet? If not, the brand-level questions are asked once. */
export const answered = (brief, id) => getPath(brief, id);
export const brandIsSetUp = (brand) => Object.keys(brand?.get("defaults") ?? {}).length > 0;
const pick = (o, id) => o?.[id] ?? getPath(o ?? {}, id);
const typeFor = (look) => types().map(loadType).find((t) => t.engine_looks?.[0] === look) ?? types().map(loadType).find((t) => t.engine_looks?.includes(look));

/** The saved answer to a question, and where it comes from: what the type cannot do without, the brand's setting for this type, the brand's setting, the type's habit, our recommendation. */
export function savedAnswer(q, brief, brand) {
  const d = brand?.get("defaults") ?? {}, t = brief.type ? loadType(brief.type) : null, mine = brief.type ? d.by_type?.[brief.type] : null;
  const from = (v, where) => (v === undefined || v === null ? null : { value: v, from: where });
  if (q.id === "type") { const v = d.type; if (!brief.look) return from(v, "brand"); return v && loadType(v).engine_looks?.includes(brief.look) ? from(v, "brand") : from(typeFor(brief.look)?.id, "look"); }
  if (q.id === "look") { if (!t) return null; const ok = t.engine_looks ?? [], v = pick(mine, q.id) ?? d.look; return ok.includes(v) ? from(v, "brand") : from(ok[0], "type"); }
  const must = from(pick(t?.requires, q.id), "type"); if (must) return must;
  let r = from(pick(mine, q.id), "brand") ?? from(pick(d, q.id), "brand") ?? (/^audio\.(voice|speed)$/.test(q.id) ? from(brand?.get("voice", "kokoro", q.id.slice(6)), "brand") : null);
  if (r && q.id === "audio.voiceover" && t?.needs.voice && !["kokoro", "recorded"].includes(r.value)) r = null;
  if (r && q.id === "duration" && t && (r.value < t.length.min || r.value > t.length.max)) r = null;
  if (r) return r;
  if (q.id === "audio.voiceover" && t?.needs.voice) return from("kokoro", "type");
  if (q.id === "duration" && t) return from(t.length.ideal, "type");
  return from(pick(t?.usual, q.id), "type") ?? from((q.options ?? []).find((o) => o.recommended)?.value, "default");
}

/** Questions still to ask. Everything the brand has saved is filled in without asking; the user can override any of it for one video. */
export function pending(brief, { useDefaults = false, brand = brandOf(brief) } = {}) {
  const out = [], ready = brandIsSetUp(brand);
  for (const q of questions()) {
    if (!applies(q, brief, brand) || getPath(brief, q.id) !== undefined) continue;
    if (q.optional && !(brief.type && pick(loadType(brief.type).requires, q.id))) continue;
    if (!q.core && (ready || useDefaults || !q.brand)) {
      const a = savedAnswer(q, brief, brand);
      if (a) { setPath(brief, q.id, a.value); setPath(brief, "_decided_by." + q.id.replaceAll(".", "_"), a.from); continue; }
    }
    if (ready && !q.core && q.id !== "type" && out.some((x) => x.id === "type")) continue; // the type decides these
    out.push(q);
  }
  return out;
}

/** After the type or look changes, everything the user did not choose for this video is worked out again. */
export function refill(brief) {
  const by = brief._decided_by ?? {};
  for (const q of questions()) { const k = q.id.replaceAll(".", "_"); if (by[k] && by[k] !== "user") { delPath(brief, q.id); delete by[k]; } }
  return brief;
}
function delPath(o, dotted) { const ks = dotted.split("."), last = ks.pop(), p = ks.length ? getPath(o, ks.join(".")) : o; if (p) delete p[last]; }

export function describe(q, brief) {
  const a = savedAnswer(q, brief, brandOf(brief)), d = { id: q.id, question: q.q, free_text_allowed: !!q.free, suggested: a?.value ?? null, options: q.options ?? [] };
  if (q.options_from === "brands") d.options = [...listBrands().map((s) => ({ value: s, label: s })), { value: "NEW", label: "New brand (send its website)" }];
  return d;
}

export function intake(dir, { useDefaults = false } = {}) {
  const brief = loadBrief(dir), todo = pending(brief, { useDefaults }), brand = brandOf(brief); saveBrief(dir, brief);
  const by = brief._decided_by ?? {}, settings = {}; for (const q of questions()) { const v = getPath(brief, q.id); if (v !== undefined && q.id !== "brand") settings[q.id] = `${v}  (${by[q.id.replaceAll(".", "_")] ?? "user"})`; }
  console.log(JSON.stringify({ project: rel(dir), ...(brief.idea_notes ? { idea_notes: brief.idea_notes } : {}), settings, ask_the_user: todo.map((q) => describe(q, brief)), ...(brand && !brandIsSetUp(brand) ? { note: `New brand: ask these once, then save the answers for every later video with: reel brand ${brand.slug} key=value ...` } : {}), approved: !!brief.approved }, null, 2));
  return todo;
}

/** "key=value" -> [key, value]. '{url}' or 'Pain: x' stays a plain string. */
function parsePair(pair, qmap) {
  const i = pair.indexOf("="); if (i < 0) throw new Error(`expected key=value, got '${pair}'`);
  const k = pair.slice(0, i), raw = pair.slice(i + 1); let val = YAML.parse(raw); if (val !== null && typeof val === "object") val = raw;
  const q = qmap[k]; if (q?.options && !q.free && !q.options.some((o) => o.value === val)) console.log(`warning: '${val}' is not one of the options for ${k}: ${q.options.map((o) => o.value).join(", ")}`);
  if (k === "type") loadType(val); if (k === "look") loadLook(val);
  return [k, val];
}
const byId = () => Object.fromEntries(questions().map((q) => [q.id, q]));

/** This video only. */
export function answer(dir, pairs, { quiet = false } = {}) {
  const brief = loadBrief(dir), qmap = byId(); let again = false;
  for (const pair of pairs) {
    const [k, val] = parsePair(pair, qmap); again ||= k === "type" || k === "look";
    setPath(brief, k, val); if (k !== "approved" && !k.startsWith("_")) setPath(brief, "_decided_by." + k.replaceAll(".", "_"), "user");
  }
  if (again) refill(brief);
  const todo = pending(brief); saveBrief(dir, brief);
  if (!quiet) console.log(`saved. still to ask: ${todo.length ? todo.map((q) => q.id).join(", ") : "nothing, brief complete"}`);
  return todo;
}

/** Every later video of a brand, or only its videos of one type. Comments in brand.yaml are kept. */
export function saveToBrand(slug, pairs, { type } = {}) {
  const brand = new Brand(slug), f = path.join(brand.dir, "brand.yaml"), qmap = byId(), raw = fs.readFileSync(f, "utf8"), eol = raw.includes("\r\n") ? "\r\n" : "\n", text = raw.replace(/\r\n/g, "\n"); if (type) loadType(type);
  const block = text.match(/^defaults:.*\n(?:(?:[ \t]+\S.*|[ \t]*)\n(?=(?:[ \t]*\n)*[ \t]+\S)|[ \t]+\S.*(?:\n|$))*/m)?.[0] ?? "", doc = YAML.parseDocument(block || "defaults: {}\n"); // only this block is rewritten
  for (const pair of pairs) {
    const [k, val] = parsePair(pair, qmap); if (!qmap[k] || qmap[k].core) throw new Error(`'${k}' is not a brand setting. Settings: ${Object.values(qmap).filter((q) => !q.core).map((q) => q.id).join(", ")}`);
    if (doc.get("defaults") == null) doc.set("defaults", doc.createNode({})); else doc.get("defaults").flow = false;
    doc.setIn(["defaults", ...(type ? ["by_type", type] : []), ...k.split(".")], val);
  }
  const next = doc.toString({ lineWidth: 0, flowCollectionPadding: false }), full = block ? text.replace(block, () => next) : text.trimEnd() + "\n\n" + next; YAML.parse(full); fs.writeFileSync(f, full.replace(/\n/g, eol)); return f;
}

/** What a new video of this brand starts with, for each type. */
export function brandSettings(slug) {
  const brand = new Brand(slug), one = (type) => { const b = { brand: slug, rules: 3, ...(type ? { type } : {}) }; const left = pending(b, { useDefaults: true, brand }); return { b, left }; }, base = one();
  return { name: brand.name, ready: brandIsSetUp(brand), usual: base.b.type ?? null, rows: types().map((t) => ({ type: t, brief: one(t).b })) };
}

/** Blocking problems before a full render. */
export function gate(dir, { requireApproval = true } = {}) {
  const brief = loadBrief(dir);
  if (!Object.keys(brief).length) return [`No brief.yaml in ${dir}. Run: node tools/reel.mjs intake <project>`];
  const probs = [], todo = pending(structuredClone(brief)), strict = Number(brief.rules) >= 2;
  if (todo.length) probs.push("Brief incomplete, unanswered: " + todo.map((q) => q.id).join(", "));
  if (requireApproval) {
    if (!exists(path.join(dir, "PROPOSAL.md"))) probs.push("No PROPOSAL.md (the beat sheet shown to the user) in the project.");
    if (!brief.approved) probs.push("Proposal not approved by the user yet (node tools/reel.mjs answer <project> approved=true).");
  }
  // projects made with rules: 2 or later plan the story, then lock the voice, before any picture work
  if (strict && brief.type) {
    const t = loadType(brief.type);
    if (t.needs.voice && !hasVoice(brief)) probs.push(`A ${t.name.toLowerCase()} needs narration (audio.voiceover: kokoro or recorded).`);
    let script = null; if (hasVoice(brief)) try { script = loadSpec(dir).spec.lines.map((l) => l.text); } catch (e) { probs.push(e.message.split("\n")[0]); }
    probs.push(...storyProblems(dir, script));
    if (script) { const v = voiceProblem(dir); if (v) probs.push(v); }
  }
  return probs;
}
