// `reel cast <brand>`: one picture per character in brand.yaml, showing every side, expression and pose. Look at it before using a character in a film.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { ROOT } from "./util.mjs"; import { Brand } from "./brand.mjs"; import { filmData } from "./engine3d.mjs"; import { sheet } from "./picture.mjs"; import * as R from "../../engines/3d/render.mjs";

export const POSES = [["front", {}], ["three-quarter", { turn: 0.5, look: [0.6, 0] }], ["side", { turn: 0.95, look: [0.9, 0] }], ["wave", { expr: "happy", armR: "wave", handR: "open" }], ["point", { expr: "calm", armR: "point", handR: "point" }], ["think", { expr: "think", armR: "chin", handR: "point" }],
  ["cheer", { expr: "laugh", armL: "cheer", armR: "cheer", handL: "open", handR: "open" }], ["shock", { expr: "shock", armL: "head", armR: "head", handL: "open", handR: "open" }], ["worried", { expr: "worried", sweat: true }], ["angry", { expr: "angry", armL: "hip", armR: "hip" }], ["sad", { expr: "sad", nod: 0.5 }], ["smug", { expr: "smug", armL: "hip" }]];
const FILM = (name) => `export default async (S) => { const a = S.actor('cast', S.brand.characters[${JSON.stringify(name)}]), bg = S.gradient([[0, '#dfe7ee'], [1, '#f6f3ea']]), P = ${JSON.stringify(POSES.map((p) => p[1]))};
  const f = new S.T.Mesh(new S.T.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), S.mat('#e9e4d8')); f.receiveShadow = true; S.sets.group(S).add(f);
  return { shots: [{ from: 0, draw(t) { f.parent.visible = true; S.light({ from: [4, 8, 9], bg }); a.pose(0, [0, 0, 0], { talk: null, blink: 0, ...P[Math.min(P.length - 1, Math.round(t))] }); return { eye: [0, 1.5, 4.9], look: [0, 1.3, 0], focus: 4.9, blur: 0, caption: false }; } }] }; };`;

export async function cast(slug, only) {
  const chars = new Brand(slug).get("characters") ?? {}, names = Object.keys(chars).filter((n) => !only || n === only); if (!names.length) throw new Error(only ? `No character "${only}" in ${slug}'s brand.yaml.` : `${slug} has no characters yet. Add some under "characters:" in its brand.yaml (options: engines/3d/README.md).`);
  const out = path.join(ROOT, "brands", slug, "characters"), made = []; fs.mkdirSync(out, { recursive: true });
  for (const n of names) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-cast-")); try { fs.writeFileSync(path.join(dir, "film.js"), FILM(n)); const { film, fonts } = filmData(dir, { brand: slug, duration: POSES.length }), file = path.join(out, `${n}.jpg`);
    await R.open(dir, film, fonts, async (p) => { const im = []; for (let i = 0; i < POSES.length; i++) im.push({ label: POSES[i][0], input: await R.shot(p, i, 90) }); await sheet(im, file, { cols: 6, w: 300, ratio: film.h / film.w }); }, { scale: 0.35 }); made.push(file); } finally { fs.rmSync(dir, { recursive: true, force: true }); } }
  return made;
}
