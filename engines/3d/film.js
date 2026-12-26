// Runs one film: loads its data, builds its world once, then draws any moment t on request. Nothing here keeps state between frames.
import { makeStage, V, clamp, lin, mix, pop, ease } from './core.js';
import { sheet, draw as drawBody, blink, mouth } from './rig.js';
import * as core from './core.js'; import * as rig from './rig.js'; import * as sets from './sets.js'; import * as shotLib from './shots.js';

const data = await (await fetch('/film.json')).json(), { w, h, dur, fps, safe, style } = data, T = data.timing ?? { lines: [] };
document.documentElement.style.cssText = `--w:${w}px;--h:${h}px;--hot:${data.style?.hot ?? '#ffd23c'}`;
await Promise.all(['100px Head', '50px Body'].map((f) => document.fonts.load(f)));
const stage = makeStage({ w, h, ...(data.camera ?? {}) }), norm = (x) => String(x).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
const words = T.lines.flatMap((l) => l.words.map((x) => ({ ...x, line: l.id, k: norm(x.w) })));

const actors = [], S = {
  ...core, ...rig, ...stage, sets, shots: shotLib, dur, fps, words, lines: T.lines, brand: data.brand, data,
  /** Start time of a spoken word: at('pen'), at('pen', 1) for the second time, at('pen', 0, 3) inside line 3. */
  at(word, nth = 0, line) { const f = words.filter((x) => x.k === norm(word) && (!line || x.line === line)); if (!f[nth]) throw new Error(`the word "${word}" (number ${nth + 1}${line ? `, line ${line}` : ''}) is not in the narration`); return f[nth].s; },
  line(n) { const l = T.lines.find((x) => x.id === n); if (!l) throw new Error(`there is no line ${n}`); return l; },
  level: (t) => data.env?.[Math.min(data.env.length - 1, Math.max(0, Math.round(t * fps)))] ?? 0,
  load: (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('missing picture ' + src)); i.src = '/' + src; }),
  /** A character. look: a sheet from brand.yaml or a plain object. size: height in world units. */
  actor(name, look, { size = 2.35, res = 1 } = {}) {
    const SH = sheet(look), CW = 1240, CH = 1480, GY = 1360, d = stage.drawing(Math.round(CW * res), Math.round(CH * res), (size * CH) / 1000, { anchor: (CH - GY) / CH }), blob = stage.contact(), U = size / 1000, seed = 1 + actors.length * 1.7;
    const a = { name, sheet: SH, mesh: d.mesh, size, state: null,
      /** pos [x,y,z]; pose: see engines/3d/README.md. gait: the result of walk(). */
      pose(t, pos, q = {}, { tint = '#fff', scale = 1, ground = true, yaw = null, flip = false, shadow = 1 } = {}) {
        const m = d.mesh, g = d.g, gait = q.gait; if (gait) pos = [gait.pos[0], pos[1], gait.pos[1]];
        m.visible = true; m.position.set(...pos); m.scale.set(flip ? -scale : scale, scale, scale); m.userData.yaw = yaw; m.material.color.set(tint);
        a.state = { t, pos, q, scale, flip, gait, SH, U, seed, tint }; blob.visible = ground && shadow > 0; if (blob.visible) { const air = Math.max(0, q.air ?? 0); blob.position.set(pos[0], pos[1] - air + 0.02, pos[2] + 0.02); blob.scale.set(size * 0.62 * scale * SH.girth, size * 0.62 * scale, 1); blob.material.opacity = 0.9 * shadow * (1 - clamp(air / 3) * 0.6); }
        void g; return a;
      },
      hide() { d.mesh.visible = blob.visible = false; a.state = null; },
      paint(cam) { // after the camera is set: the drawing faces it, and planted feet are measured in that plane
        const s = a.state; if (!s) return; const m = d.mesh, p = s.pos, face = Math.atan2(cam.position.x - p[0], cam.position.z - p[2]), G0 = s.gait, sg = G0 && G0.dir[0] * Math.cos(face) - G0.dir[1] * Math.sin(face) < 0 ? -1 : 1;
        const yaw = m.userData.yaw ?? (G0 && Math.abs(G0.dir[0] * Math.cos(face) - G0.dir[1] * Math.sin(face)) > 0.4 ? Math.atan2(-sg * G0.dir[1], sg * G0.dir[0]) : face); m.rotation.y = yaw; // a walker stands in the plane of the walk, so planted feet stay exact
        const right = [Math.cos(yaw), -Math.sin(yaw)], q = { t: s.t, seed: s.seed, blink: blink(s.t, s.seed), ...s.q }, f = s.flip ? -1 : 1;
        if (s.gait) { const G = s.gait, lead = (G.dir[0] * right[0] + G.dir[1] * right[1]) * f; q.feet = G.feet.map((o) => [(((o.at[0] - p[0]) * right[0] + (o.at[1] - p[2]) * right[1]) * f) / U / s.scale, -o.y / U / s.scale, -o.a]); if (!G.moving && q.feet[0][0] > q.feet[1][0]) q.feet.reverse(); q.stride = G.moving ? Math.sign(lead) || 1 : 0; if (G.moving) { q.turn ??= Math.sign(lead) * 0.62; q.bob = (q.bob ?? 0) - G.bob * 8 + 22; const sw = G.swing * 95; q.armL ??= [-sw * f * Math.sign(lead) + 10, 205]; q.armR ??= [-sw * f * Math.sign(lead) + 10, 205]; } }
        const g = d.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, d.c.width, d.c.height); g.setTransform(res, 0, 0, res, (CW / 2) * res, GY * res); s.hands = drawBody(g, SH, q); d.fresh(); s.feetNow = s.hands.feet; s.right = right; s.drawn = q;
      },
      /** Where a point of the drawing sits in the world (units as in rig.js), for props that leave the hand. */
      world(x, y) { const s = a.state, r = s.right ?? [1, 0]; return [s.pos[0] + r[0] * x * U * s.scale, s.pos[1] - y * U * s.scale, s.pos[2] + r[1] * x * U * s.scale]; },
    };
    actors.push(a); return a;
  },
  /** Many different people as flat pictures: crowd.put(i, x, z, { y, s, up, flip, yaw }) each frame, then crowd.done(). `up` = arms in the air. */
  crowd(n, { looks = 12, seed = 5, size = 2.3, winter = true } = {}) {
    const R = core.seeded(seed), pick = (a) => a[Math.floor(R() * a.length)], N = Math.ceil(n / looks), kinds = [];
    for (let k = 0; k < looks; k++) {
      const coat = pick(['#a5463c', '#3f6b8f', '#c58a35', '#54734c', '#74517c', '#7b6250', '#34495e', '#b86b4b', '#4f8a8b', '#9a3d57']), SH = sheet({ body: { coat, coat2: coat, trim: pick(['#f4e6cc', '#d9c2a0', '#e8d9b8']), pants: pick(['#2d3347', '#4b3a32', '#3a4557']), skin: pick(['#f2c6a0', '#efc3a0', '#e9b78d', '#d79a6e', '#f6d2b4']) }, outfit: pick(winter ? ['coat', 'trench', 'coat', 'suit'] : ['tee', 'suit', 'coat']), hair: { style: pick(['short', 'long', 'messy', 'tidy', 'bun', 'receding', 'long']), color: pick(['#3a251b', '#6d4427', '#c08a4a', '#1f1a1c', '#9c9a96', '#8b3f22']) }, hat: winter ? pick(['none', 'none', 'beanie', 'none', 'cap']) : 'none', girth: 0.95 + R() * 0.2, face: { mustache: R() > 0.85 ? '#3a251b' : null, glasses: R() > 0.8 ? '#23262f' : null } });
      const set = [0, 1, 2].map((p) => { const c = document.createElement('canvas'); c.width = 372; c.height = 444; const g = c.getContext('2d'); g.setTransform(0.3, 0, 0, 0.3, 186, 408); drawBody(g, SH, p === 1 ? { expr: pick(['happy', 'laugh', 'happy']), armL: 'cheer', armR: 'cheer', handL: 'open', handR: 'open' } : { expr: p ? 'happy' : pick(['calm', 'worried', 'think', 'happy']), turn: R() * 0.6 - 0.3, armL: p ? 'wave' : 'down', handL: p ? 'open' : 'rest', feet: [[-60, p ? -26 : 0, p ? 0.3 : 0], [58, p ? 0 : -22, 0]] }); const t = new stage.T.CanvasTexture(c); t.colorSpace = stage.T.SRGBColorSpace; t.anisotropy = 4; const h = (size * 1480) / 1000, geo = new stage.T.PlaneGeometry((h * 1240) / 1480, h); geo.translate(0, h / 2 - (h * 120) / 1480, 0); const m = S.many(geo, new stage.T.MeshBasicMaterial({ map: t, alphaTest: 0.5, side: stage.T.DoubleSide }), N); m.mesh.customDepthMaterial = new stage.T.MeshDepthMaterial({ depthPacking: stage.T.RGBADepthPacking, map: t, alphaTest: 0.5 }); return m; }); kinds.push(set);
    }
    const used = new Set(); return { n, tint: (c) => kinds.flat().forEach((m) => m.mesh.material.color.set(c)), put(i, x, z, { y = 0, s = 1, up = 0, flip = false, yaw = 0 } = {}) { const m = kinds[i % looks][up]; m.put(Math.floor(i / looks), x, y, z, s, { sx: flip ? -1 : 1, ry: yaw }); used.add(m); }, clear() { for (const m of used) m.clear(); used.clear(); }, done() { for (const m of used) m.done(); } };
  },
  speak: (t) => mouth(t, words),
  /** Screen position (pixels) of a world point. Use it in a shot's after(t), when the camera is set. */
  screen: (p) => { const v = V(...p).project(stage.cam); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]; },
};

// ---- captions: short groups from the real word times -----------------------------------------------------------------------------
const cap = document.getElementById('cap'), big = document.getElementById('big'), over = document.getElementById('over'), caps = data.captions ?? [];
function captions(t, hidden) {
  const c = hidden ? null : caps.findLast((x) => x.s - 0.03 <= t); if (!c || t >= c.end) { cap.style.opacity = 0; cap.dataset.on = ''; return; }
  const hot = c.words.some((x) => x.hot), html = c.words.map((x) => `<span style="${x.hot ? 'color:var(--hot)' : ''}">${x.w}</span>`).join(' '); if (cap.dataset.on !== html) { cap.innerHTML = html; cap.dataset.on = html; }
  const base = (style?.size ?? 92) * (hot ? 1.12 : 1); cap.style.opacity = 1; cap.style.fontSize = base + 'px'; const wide = cap.scrollWidth, room = w - 2 * (style?.margin ?? 60); if (wide > room) cap.style.fontSize = Math.floor((base * room) / wide) + 'px';
  cap.style.transform = `translate(-50%,-50%) scale(${mix(0.84, 1, pop(c.s - 0.03, c.s + 0.12, t))}) rotate(${hot ? -1.6 : 0}deg)`;
}
S.big = (html, k = 1) => { big.innerHTML = html ?? ''; big.style.opacity = html ? 1 : 0; big.style.transform = `scale(${mix(0.7, 1, k)})`; };
S.overlay = over;

const film = await (await import('/film.js')).default(S), shots = film.shots.map((s) => ({ ...s })).sort((a, b) => a.from - b.from);
shots.forEach((s, i) => { s.to = shots[i + 1]?.from ?? dur; }); if (Math.abs(shots[0].from) > 1e-6) throw new Error('the first shot must start at 0');
shots.forEach((s, i) => { if (i && s.join) { s.over = Math.min(s.over ?? (s.join === 'whip' ? 0.3 : 0.5), s.to - s.from); } });
let last = null;
const frame = (s, t, th, to) => {
  for (const a of actors) a.hide(); stage.scene.traverse((o) => { if (o.userData.shot) o.visible = false; }); for (const p of film.particles ?? []) p.clear(); S.big(null); over.innerHTML = '';
  Object.assign(stage.post, {}); for (const [k, v] of Object.entries({ flash: 0, dark: 0, warm: 0, ap: 0.5, sat: 1.12, vig: 0.55, glow: 1 })) stage.post[k].value = v; stage.post.tint.value.set('#ffffff');
  const c = s.draw(t, lin(s.from, s.to, t), t - s.from) ?? {}, { cam: C } = stage; // the shot returns its camera: { eye, look, roll, focus, blur, shake, fov, caption }
  C.fov = c.fov ?? data.camera?.fov ?? 38; C.updateProjectionMatrix(); C.position.set(...c.eye); C.up.set(0, 1, 0); C.lookAt(...c.look); C.rotateZ(c.roll ?? 0);
  const k = c.shake ?? 0, f = Math.round(t * fps); if (k) { C.position.x += Math.sin(f * 12.9) * k; C.position.y += Math.sin(f * 7.7) * k; C.rotateZ(Math.sin(f * 5.1) * k * 0.1); } C.updateMatrixWorld();
  if (c.focus != null) stage.post.foc.value = Array.isArray(c.focus) ? V(...c.focus).distanceTo(C.position) : c.focus; stage.post.ap.value = c.blur ?? 0.5;
  for (const a of actors) a.paint(C); if (s.after) { s.after(t); } captions(t, c.caption === false || !!th); const cy = c.captionY ?? style?.y ?? 0.66; cap.style.top = cy * h + 'px'; stage.draw(to); last = { t, s, c };
};
window.seek = (t) => {
  const th = t < 0 && film.thumb; t = Math.max(0, Math.round((th ? th.t ?? 0 : t) * fps) / fps); const i = th ? -1 : Math.max(0, shots.findLastIndex((x) => x.from - 1e-6 <= t)), s = th ? { from: t, to: t + 1, ...th } : shots[i];
  if (!s.join || i < 1 || t >= s.from + s.over - 1e-6) return frame(s, t, th);
  // joined shots: the one before keeps running underneath while this one takes over
  const k = lin(s.from, s.from + s.over, t + 0.5 / fps); frame(shots[i - 1], t, false, 'a'); frame(s, t, false, 'b'); stage.blend(s.join === 'whip' ? ease(0, 1, k) : k * k * (3 - 2 * k), s.join, s.dir);
};
/** Facts about the frame just drawn, used by `reel check`: where faces and captions are, where feet are, where the camera is. */
const ray = new stage.T.Raycaster(), tiny = Object.assign(document.createElement('canvas'), { width: 36, height: 64 }).getContext('2d', { willReadFrequently: true }); tiny.imageSmoothingQuality = 'high';
const small = () => { tiny.drawImage(stage.renderer.domElement, 0, 0, 36, 64); const d = tiny.getImageData(0, 0, 36, 64).data, o = []; for (let i = 0; i < d.length; i += 4) o.push(Math.round(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2])); return o; };
window.audit = (t) => {
  window.seek(t); const C = stage.cam, P = (x, y, z) => { const v = V(x, y, z).project(C); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, v.z]; }, box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const people = actors.filter((a) => a.state).map((a) => {
    const s = a.state, q = s.drawn, hy = -700 + (q.headY ?? 0) + (q.crouch ?? 0) * 110, hx = (q.headX ?? 0) + (q.turn ?? 0) * 14 - Math.sin(-(q.lean ?? 0)) * 700, c = P(...a.world(hx, hy)), e = P(...a.world(hx + 165, hy)), r = Math.abs(e[0] - c[0]);
    const feet = (s.gait?.feet ?? [{ planted: !(q.air > 0.02) }, { planted: !(q.air > 0.02) }]).map((f, i) => ({ planted: f.planted, at: a.world(s.feetNow[i][0], s.feetNow[i][1]) })); return { name: a.name, face: [c[0], c[1], r], front: c[2] < 1, feet, key: q.background !== true, air: q.air ?? 0, still: q.still === true, expr: JSON.stringify(q.expr ?? 'calm') };
  });
  // is something solid right in front of the lens? (a tree, a wall, a character the camera went through)
  let near = 0; if (Math.round(t * 10) % 3 === 0 && !last.c.near) { ray.far = 0.9; for (const x of [-0.6, 0, 0.6]) for (const y of [-0.6, 0, 0.6]) { ray.setFromCamera({ x, y }, C); if (ray.intersectObjects(stage.scene.children.filter((o) => o.visible), true).some((k) => k.object.visible && !k.object.isInstancedMesh && k.object.material?.depthWrite !== false)) near++; } }
  return { blocked: near / 9, small: small(), t: last.t, shot: shots.indexOf(last.s), name: last.s.name ?? '', people, caption: cap.style.opacity === '1' ? box(cap.firstChild ? cap : cap) : null, captionText: cap.style.opacity === '1' ? cap.textContent : '', big: big.style.opacity === '1' ? box(big) : null, eye: C.position.toArray(), dir: C.getWorldDirection(V()).toArray(), fov: C.fov, smooth: last.c.smooth !== false, safe };
};
window.shots = shots.map((s) => ({ from: s.from, to: s.to, name: s.name ?? '' }));
for (const p of film.particles ?? []) p.clear(); window.seek(0); window.ready = true;
