// One drawn body, many characters. A character sheet is plain data (colours, clothes, hair, face), so a new one needs no new code.
// Units: feet on y=0, up is negative, a standard adult is about 1000 units tall. All motion comes from the pose given each frame.
import { INK, clamp, mix, lin } from './core.js';
const TAU = Math.PI * 2;
const DEF = {
  body: { coat: '#16a596', coat2: '#0f8579', trim: '#fff1d6', pants: '#3a2f6b', skin: '#f4c491', mitt: null, shoe: '#4b2f22' },
  outfit: 'coat', hair: { style: 'short', color: '#4a2a1c' }, hat: 'none', face: { nose: 'round', beard: null, mustache: null, glasses: null, blush: 0.28, brow: null }, height: 1, girth: 1,
};
export const sheet = (s = {}) => ({ ...DEF, ...s, body: { ...DEF.body, ...s.body }, hair: { ...DEF.hair, ...s.hair }, face: { ...DEF.face, ...s.face } });

// brow: height, slope (+ = angry) | eye: opening, lid (0 none..1 half shut) | mouth: width, open, curve (+ smile), teeth, shape
export const EXPR = {
  calm: { b: 0, s: 0, e: 1, l: 0, w: 46, o: 0, c: 16 }, happy: { b: -10, s: -4, e: 1, l: 0, w: 62, o: 0.45, c: 30, tongue: 1 }, laugh: { b: -20, s: -4, e: 0.06, l: 0, w: 74, o: 0.95, c: 34, tongue: 1 },
  proud: { b: -8, s: 8, e: 0.72, l: 0.25, w: 60, o: 0.12, c: 30, teeth: 1 }, shock: { b: -38, s: -4, e: 1.3, l: 0, w: 30, o: 1.15, c: 0, small: 1 }, scared: { b: -24, s: -22, e: 1.2, l: 0, w: 56, o: 0.3, c: -14, teeth: 1, small: 1 },
  worried: { b: -14, s: -20, e: 1.02, l: 0, w: 40, o: 0, c: -16 }, angry: { b: 14, s: 24, e: 0.82, l: 0.3, w: 56, o: 0.3, c: -12, teeth: 1 }, think: { b: -16, s: 6, e: 0.9, l: 0.2, w: 34, o: 0, c: -3, skew: 8, one: 14 },
  flat: { b: 4, s: 0, e: 0.75, l: 0.45, w: 44, o: 0, c: 0 }, sad: { b: -10, s: -18, e: 0.85, l: 0.3, w: 42, o: 0, c: -22 }, smug: { b: -6, s: 6, e: 0.7, l: 0.4, w: 44, o: 0, c: 18, skew: 10, one: 12 }, awe: { b: -28, s: -6, e: 1.18, l: 0, w: 34, o: 0.6, c: 6 },
  oops: { b: -26, s: -14, e: 1.12, l: 0, w: 58, o: 0.22, c: -4, teeth: 1, small: 1 },
};
export function face(expr) { // 'happy' or ['happy', 'shock', 0.4]
  if (typeof expr === 'string') return { ...EXPR.calm, ...EXPR[expr] };
  const [a, b, k] = expr, A = { ...EXPR.calm, ...EXPR[a] }, B = { ...EXPR.calm, ...EXPR[b] }, o = {};
  for (const p of new Set([...Object.keys(A), ...Object.keys(B)])) o[p] = mix(A[p] ?? 0, B[p] ?? 0, clamp(k)); return o;
}
/** Two bones from a to c. `bend` is the side the joint points to. Returns [joint, end]: the end is pulled in if it is out of reach. */
export function limb(a, c, l1, l2, bend) {
  let dx = c[0] - a[0], dy = c[1] - a[1], d = Math.hypot(dx, dy) || 1e-6; const m = Math.min(d, (l1 + l2) * 0.999); dx *= m / d; dy *= m / d; d = m;
  const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), ux = dx / d, uy = dy / d;
  return [[a[0] + ux * k - uy * h * bend, a[1] + uy * k + ux * h * bend], [a[0] + dx, a[1] + dy]];
}

export const ARMS = { // hand targets relative to the shoulder, for the right side (mirrored on the left)
  down: [38, 215], hip: [22, 150], out: [170, 60], up: [70, -210], wave: [120, -170], point: [205, -10], chest: [-70, 95], chin: [-55, -78], head: [28, -235], shrug: [135, 60], phone: [38, -165], front: [60, 90], forward: [120, 110], cheer: [105, -220],
};

export function draw(g, S, q = {}) {
  const c = S.body, P = (w, col) => { g.lineWidth = w; g.strokeStyle = col; }, x = face(q.expr ?? 'calm'), turn = clamp(q.turn ?? 0, -1, 1);
  const path = (f) => { g.beginPath(); f(g); }, fillInk = (col, w = 11) => { g.fillStyle = col; g.fill(); P(w, INK); g.stroke(); }, el = (a, b, rx, ry, r = 0) => { g.beginPath(); g.ellipse(a, b, rx, ry, r, 0, TAU); };
  g.lineCap = g.lineJoin = 'round'; g.save();
  const breathe = Math.sin((q.t ?? 0) * 2.1 + (q.seed ?? 0)) * 3, crouch = (q.crouch ?? 0) * 110, HIP = -262 + crouch, bob = (q.bob ?? 0);
  // whole body: squash on landing, lean from the feet
  g.scale(1 / (q.squash ?? 1), q.squash ?? 1); g.rotate(q.lean ?? 0);
  // ---- legs: feet are given, knees follow ----
  const drawn = [[-54, 0], [54, 0]], feet = q.feet ?? [[-54, 0], [54, 0]], gw = S.girth;
  if (!q.noLegs) [0, 1].forEach((i) => {
    const s = i ? 1 : -1, hip = [s * 46 * gw + turn * 6, HIP + bob * 0.5], f = feet[i], dir = q.stride ? q.stride : s * 0.8 + turn * 0.6, ankle = [f[0], f[1] - 40], [k, e] = limb(hip, ankle, 126, 126, q.stride ? -Math.sign(q.stride) : -s * 0.5 - turn * 0.3);
    const bone = () => { g.beginPath(); g.moveTo(...hip); g.quadraticCurveTo(k[0] * 1.0, k[1], ...e); g.stroke(); }; P(78, INK); bone(); P(56, c.pants); bone();
    drawn[i] = [e[0], e[1] + 40]; const L = Math.sign(dir || 1), tilt = f[2] ?? 0; g.save(); g.translate(e[0], e[1] + 6); g.rotate(tilt * L); path(() => { g.moveTo(-L * 34, -20); g.quadraticCurveTo(-L * 46, 34, -L * 30, 34); g.lineTo(L * 62, 34); g.quadraticCurveTo(L * 74, 2, L * 34, -8); g.lineTo(L * 26, -26); g.closePath(); }); fillInk(c.shoe, 11); if (S.outfit === 'spacesuit') { P(9, '#8c96a8'); g.beginPath(); g.moveTo(-L * 30, 26); g.lineTo(L * 60, 26); g.stroke(); } g.restore();
  });
  g.translate(0, crouch + bob * 0.5); g.translate(0, breathe * 0.4);
  const SH = -512 + breathe, hands = {};
  const arm = (side) => { // side: -1 left of picture, 1 right
    const a = (side < 0 ? q.armL : q.armR) ?? 'down', rel = typeof a === 'string' ? ARMS[a] : a, sx = side * 104 * gw + turn * 10, from = [sx, SH + 30], to = [sx + side * rel[0], SH + 30 + rel[1]];
    const bend = (side < 0 ? q.bendL : q.bendR) ?? (rel[1] < -40 ? -side : side * -1), [k, e] = limb(from, to, 122, 118, bend);
    const line = () => { g.beginPath(); g.moveTo(...from); g.quadraticCurveTo(...k, ...e); g.stroke(); }; P(S.outfit === 'spacesuit' ? 84 : 74, INK); line(); P(S.outfit === 'spacesuit' ? 62 : 52, c.coat2); line();
    const an = Math.atan2(e[1] - k[1], e[0] - k[0]); if (S.outfit === 'suit') { g.save(); g.translate(...e); g.rotate(an); g.fillStyle = '#fff'; P(8, INK); g.beginPath(); g.roundRect(-20, -27, 18, 54, 5); g.fill(); g.stroke(); g.restore(); }
    hands[side] = { x: e[0], y: e[1], a: an, s: side }; hand(e, an, side, (side < 0 ? q.handL : q.handR) ?? 'rest', side < 0 ? q.propL : q.propR);
  };
  const hand = (e, an, side, pose, prop) => {
    const col = c.mitt ?? c.skin, R = c.mitt ? 34 : 29; g.save(); g.translate(...e); g.rotate(an); const flip = side; g.scale(1, flip);
    const finger = (a, l, w = 17) => { g.beginPath(); g.moveTo(8, 0); g.lineTo(8 + Math.cos(a) * l, Math.sin(a) * l); P(w + 17, INK); g.stroke(); }, tip = (a, l, w = 17) => { g.beginPath(); g.moveTo(8, 0); g.lineTo(8 + Math.cos(a) * l, Math.sin(a) * l); P(w, col); g.stroke(); };
    if (prop?.back) prop.back(g, q);
    const F = pose === 'open' ? [[-0.62, 54], [-0.2, 60], [0.2, 58], [1.25, 42]] : pose === 'point' ? [[0, 78], [1.3, 34]] : pose === 'thumb' ? [[-1.5, 56]] : pose === 'hold' ? [[1.1, 30]] : pose === 'pinch' ? [[-0.25, 52], [0.42, 50]] : [[1.0, 34]];
    F.forEach((f) => finger(...f)); el(4, 0, R + 9, R + 7); g.fillStyle = INK; g.fill(); F.forEach((f) => tip(...f)); el(4, 0, R, R - 2); g.fillStyle = col; g.fill();
    if (pose === 'hold' || pose === 'fist') { P(6, INK); for (const y of [-12, 2, 15]) { g.beginPath(); g.moveTo(14, y); g.lineTo(30, y); g.stroke(); } }
    g.restore();
    if (prop) { g.save(); g.translate(...e); if (!prop.upright) { g.rotate(an); g.scale(1, flip); } (prop.draw ?? prop)(g, q); if (prop.grip !== false) { el(0, 0, R * 0.92, R * 0.8); fillInk(col, 9); } g.restore(); }
  };
  const near = (a) => ['chin', 'chest', 'front', 'forward', 'phone'].includes(a), front = q.front ?? [near(q.armL) && 'L', near(q.armR) && 'R'].filter(Boolean); if (!front.includes('L')) arm(-1); if (!front.includes('R')) arm(1);
  torso(g, S, { q, SH, HIP: -262, turn, path, fillInk, P, el });
  // ---- head ----
  g.save(); const nod = q.nod ?? 0; g.translate(turn * 14 + (q.headX ?? 0), -700 + breathe * 1.4 + (q.headY ?? 0)); g.rotate((q.tilt ?? 0)); const hs = q.head ?? 1; g.scale(hs, hs); head(g, S, { q, x, turn, nod, path, fillInk, P, el }); g.restore();
  if (front.includes('L')) arm(-1); if (front.includes('R')) arm(1);
  g.restore(); hands.feet = drawn; return hands;
}

function torso(g, S, { q, SH, HIP, turn, path, fillInk, P, el }) {
  const c = S.body, w = 112 * S.girth, belly = w * (S.girth > 1.05 ? 1.16 : 1.02), robe = S.outfit === 'robe', long = robe || S.outfit === 'coat' || S.outfit === 'trench', bot = HIP + (robe ? 176 : long ? 92 : 26), o = S.outfit;
  // neck
  g.fillStyle = c.skin; path(() => g.roundRect(-34 + turn * 10, SH - 74, 68, 96, 20)); fillInk(c.skin, 11);
  const shape = () => { g.moveTo(-w * 0.62, SH - 14); g.quadraticCurveTo(-w * 1.1, SH - 4, -w * 1.05, SH + 60); g.quadraticCurveTo(-belly * 1.12, (SH + bot) / 2 + 40, -belly * (long ? 1.14 : 0.98), bot); g.quadraticCurveTo(0, bot + 22, belly * (long ? 1.14 : 0.98), bot); g.quadraticCurveTo(belly * 1.12, (SH + bot) / 2 + 40, w * 1.05, SH + 60); g.quadraticCurveTo(w * 1.1, SH - 4, w * 0.62, SH - 14); g.quadraticCurveTo(0, SH + 10, -w * 0.62, SH - 14); g.closePath(); };
  path(shape); fillInk(c.coat, 12); g.save(); path(shape); g.clip(); g.fillStyle = 'rgba(30,16,70,.17)'; g.beginPath(); g.ellipse(-belly * 1.0, (SH + bot) / 2, belly * 0.75, 260, 0.05, 0, TAU); g.fill();
  const cx = turn * 34;
  if (o === 'suit') {
    g.fillStyle = '#fbf7ee'; path(() => { g.moveTo(cx - 40, SH - 30); g.lineTo(cx, SH + 170); g.lineTo(cx + 40, SH - 30); g.closePath(); }); g.fill(); P(8, INK); g.stroke();
    g.fillStyle = c.tie ?? '#a5342b'; path(() => { g.moveTo(cx - 13, SH - 8); g.lineTo(cx + 13, SH - 8); g.lineTo(cx + 9, SH + 14); g.lineTo(cx + 22, SH + 120); g.lineTo(cx, SH + 152); g.lineTo(cx - 22, SH + 120); g.lineTo(cx - 9, SH + 14); g.closePath(); }); g.fill(); P(7, INK); g.stroke();
    for (const s of [-1, 1]) { g.fillStyle = c.coat2; path(() => { g.moveTo(cx + s * 34, SH - 34); g.lineTo(cx + s * 86, SH + 40); g.lineTo(cx + s * 58, SH + 62); g.lineTo(cx + s * 70, SH + 84); g.lineTo(cx, SH + 176); g.closePath(); }); g.fill(); P(9, INK); g.stroke(); }
    P(8, INK); g.beginPath(); g.moveTo(cx, SH + 176); g.lineTo(cx + 4, bot + 20); g.stroke(); for (const y of [205, 245]) { el(cx - 16, SH + y, 7, 7); g.fillStyle = INK; g.fill(); }
  } else if (o === 'spacesuit') {
    P(16, c.trim); g.beginPath(); g.moveTo(-belly * 1.1, bot - 34); g.quadraticCurveTo(0, bot - 14, belly * 1.1, bot - 34); g.stroke(); P(6, INK); g.beginPath(); g.moveTo(-belly * 1.1, bot - 46); g.quadraticCurveTo(0, bot - 26, belly * 1.1, bot - 46); g.stroke();
    path(() => g.roundRect(cx - 62, SH + 58, 124, 92, 16)); fillInk('#d5dbe6', 9); for (const [i, col] of [['0', '#e0483e'], ['1', '#3f7fd6'], ['2', '#f2b53a']]) { el(cx - 36 + i * 36, SH + 86, 11, 11); fillInk(col, 6); } path(() => g.roundRect(cx - 40, SH + 112, 80, 20, 7)); fillInk('#59657c', 6);
    if (c.patch) { path(() => g.roundRect(cx + 44, SH + 14, 44, 30, 4)); fillInk(c.patch, 6); }
  } else if (o === 'uniform') {
    P(8, INK); g.beginPath(); g.moveTo(cx, SH); g.lineTo(cx, bot + 20); g.stroke(); for (let i = 0; i < 4; i++) { el(cx + 16, SH + 46 + i * 46, 8, 8); fillInk(c.trim, 5); }
    path(() => g.rect(-w * 1.3, bot - 72, w * 2.6, 34)); fillInk('#3c2b20', 8); path(() => g.roundRect(cx - 24, bot - 78, 48, 46, 6)); fillInk('#d9b04a', 8);
    for (const s of [-1, 1]) { path(() => g.roundRect(cx + s * 62 - 30, SH + 60, 60, 52, 8)); fillInk(c.coat2, 7); path(() => { g.moveTo(cx, SH + 4); g.lineTo(cx + s * 50, SH - 30); g.lineTo(cx + s * 60, SH + 20); g.closePath(); }); fillInk(c.coat2, 8); path(() => g.rect(cx + s * 36 - 9, SH - 12, 18, 20)); fillInk(c.trim, 4); }
  } else if (o === 'robe') {
    P(64, c.coat2); g.beginPath(); g.moveTo(cx, SH); g.lineTo(cx + 4, bot + 24); g.stroke(); P(8, INK); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 32, SH); g.lineTo(cx + s * 36, bot + 24); g.stroke(); } P(26, c.trim); g.beginPath(); g.moveTo(-belly * 1.2, bot - 12); g.quadraticCurveTo(0, bot + 10, belly * 1.2, bot - 12); g.stroke();
    path(() => g.rect(-w * 1.4, HIP - 36, w * 2.8, 34)); fillInk(c.belt ?? c.trim, 8);
  } else if (o === 'armor') {
    path(() => { g.moveTo(cx - 84, SH - 4); g.quadraticCurveTo(cx, SH + 26, cx + 84, SH - 4); g.quadraticCurveTo(cx + 104, SH + 150, cx, SH + 186); g.quadraticCurveTo(cx - 104, SH + 150, cx - 84, SH - 4); }); fillInk(c.metal ?? '#c3ccd8', 9); P(7, INK); g.beginPath(); g.moveTo(cx, SH + 14); g.lineTo(cx, SH + 184); g.stroke(); P(9, 'rgba(255,255,255,.7)'); g.beginPath(); g.moveTo(cx - 54, SH + 30); g.quadraticCurveTo(cx - 62, SH + 90, cx - 36, SH + 136); g.stroke();
    path(() => g.rect(-w * 1.3, HIP - 40, w * 2.6, 34)); fillInk('#3c2b20', 8); path(() => g.roundRect(cx - 24, HIP - 46, 48, 46, 6)); fillInk('#d9b04a', 8);
  } else if (o === 'tee') {
    P(9, INK); g.beginPath(); g.arc(cx, SH - 20, 48, 0.2, Math.PI - 0.2); g.stroke(); if (c.stripe) { P(24, c.stripe); for (const y of [90, 160]) { g.beginPath(); g.moveTo(-200, SH + y); g.quadraticCurveTo(0, SH + y + 24, 200, SH + y); g.stroke(); } }
  } else {
    P(8, INK); g.beginPath(); g.moveTo(cx, SH); g.quadraticCurveTo(cx + 8, (SH + bot) / 2, cx, bot + 20); g.stroke(); P(24, c.trim); g.beginPath(); g.moveTo(-belly * 1.2, bot - 12); g.quadraticCurveTo(0, bot + 10, belly * 1.2, bot - 12); g.stroke(); for (let i = 0; i < 3; i++) { el(cx + 20, SH + 66 + i * 70, 10, 10); fillInk(c.trim, 6); }
    if (o === 'trench') { path(() => g.rect(-w * 1.4, HIP - 26, w * 2.8, 32)); fillInk(c.coat2, 8); }
  }
  g.restore(); path(shape); P(12, INK); g.stroke();
  if (o === 'armor') for (const s of [-1, 1]) { el(s * w * 0.98, SH + 24, 52, 42, s * 0.3); fillInk(c.metal ?? '#c3ccd8', 10); }
  if (o === 'coat' || o === 'trench' || robe) { path(() => { g.moveTo(-66 + turn * 8, SH - 26); g.quadraticCurveTo(0, SH + 40, 66 + turn * 8, SH - 26); g.quadraticCurveTo(84, SH + 34, 14 + turn * 20, SH + 58); g.quadraticCurveTo(-84, SH + 34, -66 + turn * 8, SH - 26); }); fillInk(c.trim, 9); }
  if (o === 'spacesuit') { path(() => g.roundRect(-94 + turn * 6, SH - 34, 188, 44, 20)); fillInk('#c9d0dc', 10); }
  if (q.scarf) { path(() => { g.moveTo(-72, SH - 36); g.quadraticCurveTo(0, SH + 26, 72, SH - 36); g.lineTo(78, SH + 4); g.quadraticCurveTo(0, SH + 66, -78, SH + 4); g.closePath(); }); fillInk(q.scarf, 9); path(() => g.roundRect(26, SH + 14, 40, 128, 10)); fillInk(q.scarf, 9); }
}

function head(g, S, { q, x, turn, path, fillInk, P, el }) {
  const c = S.body, F = S.face, H = S.hair, W = 158, HT = 150, hc = H.color, fx = turn * 46, nod = (q.nod ?? 0) * 26, sway = (q.sway ?? 0);
  const sh = 1 - Math.abs(turn) * 0.1; // the far side of the face gets narrower
  if (H.style === 'long' || H.style === 'bun') { path(() => { g.moveTo(-172, -20); g.quadraticCurveTo(-200, 150, -156 + sway, 224); g.quadraticCurveTo(-112 + sway, 236, -78 + sway, 206); g.quadraticCurveTo(-92, 150, -70, 110); g.lineTo(70, 110); g.quadraticCurveTo(92, 150, 78 + sway, 206); g.quadraticCurveTo(112 + sway, 236, 156 + sway, 224); g.quadraticCurveTo(200, 150, 172, -20); g.closePath(); }); if (H.style === 'long') fillInk(hc, 12); if (H.style === 'bun') { el(-turn * 60, -186, 66, 58); fillInk(hc, 12); } }
  if (H.style === 'messy') { path(() => { for (let i = 0; i <= 20; i++) { const a = Math.PI * (0.84 + (i / 20) * 1.32), r = i % 2 ? 172 : 206; g.lineTo(Math.cos(a) * r * 0.98 + sway * 0.5, -10 + Math.sin(a) * r * 0.98); } g.closePath(); }); fillInk(hc, 12); }
  for (const s of [-1, 1]) { const ex = s * (W - 6) - turn * 18; if (s * turn > 0.55) continue; el(ex, 14, 27, 36); fillInk(c.skin, 10); path(() => g.arc(ex + s * 2, 14, 13, s > 0 ? -1.2 : 2, s > 0 ? 1.2 : 4.3)); P(6, INK); g.stroke(); }
  const skull = () => { g.moveTo(-W, -20); g.bezierCurveTo(-W, -HT * 1.12, W, -HT * 1.12, W, -20); g.bezierCurveTo(W, 90, 86, 148, 0, 148); g.bezierCurveTo(-86, 148, -W, 90, -W, -20); g.closePath(); };
  path(skull); fillInk(c.skin, 12); g.save(); path(skull); g.clip(); g.fillStyle = 'rgba(96,32,80,.14)'; g.beginPath(); g.ellipse(-W * 0.86, 40, 78, 190, 0.1, 0, TAU); g.fill();
  if (F.blush) { g.fillStyle = `rgba(238,84,66,${F.blush})`; for (const s of [-1, 1]) { el(fx + s * 92, 66 + nod, 30, 19); g.fill(); } }
  if (F.beard) { g.fillStyle = F.beard; path(() => { g.moveTo(-W - 10, 10); g.quadraticCurveTo(-120, 70, fx - 74, 58 + nod); g.quadraticCurveTo(fx, 34 + nod, fx + 74, 58 + nod); g.quadraticCurveTo(120, 70, W + 10, 10); g.lineTo(W + 10, 200); g.lineTo(-W - 10, 200); g.closePath(); }); g.fill(); P(9, INK); g.stroke(); }
  // hair that lies on the head
  g.fillStyle = hc; P(10, INK);
  const hairline = { short: [-60, 26], tidy: [-66, 18], messy: [-62, 20], long: [-58, 30], bun: [-62, 30], tuft: null, bald: null, receding: [-104, 0], none: null }[H.style];
  if (hairline) { const [hy, wob] = hairline; path(() => { g.moveTo(-W - 20, 4); g.quadraticCurveTo(-W + 8, hy + 6, fx - 84, hy + nod * 0.6); for (let i = 0; i < 4; i++) g.quadraticCurveTo(fx - 66 + i * 44, hy + wob * (i % 2 ? 0.2 : 1.6) + nod * 0.6, fx - 42 + i * 42, hy - 4 + nod * 0.6); g.quadraticCurveTo(W - 8, hy + 6, W + 20, 4); g.lineTo(W + 40, -220); g.lineTo(-W - 40, -220); g.closePath(); }); g.fill(); g.stroke(); }
  if (H.style === 'bald' || H.style === 'receding') for (const s of [-1, 1]) { path(() => { g.moveTo(s * (W + 20), -64); g.quadraticCurveTo(s * (W - 34), -34, s * (W - 22), 22); g.lineTo(s * (W + 20), 30); g.closePath(); }); g.fill(); g.stroke(); }
  g.restore(); path(skull); P(12, INK); g.stroke();
  if (H.style === 'tuft') { path(() => { g.moveTo(-54, -138); g.quadraticCurveTo(-70, -206, -14 + sway, -196); g.quadraticCurveTo(-8, -236, 34 + sway, -212); g.quadraticCurveTo(76 + sway, -196, 52, -138); g.quadraticCurveTo(0, -156, -54, -138); }); fillInk(hc, 11); }
  if (S.curl) { const w = () => { g.beginPath(); g.moveTo(0, -152); g.bezierCurveTo(-6, -206, 74 + sway, -202, 58 + sway, -254); g.bezierCurveTo(44 + sway, -298, -34 + sway, -292, -34 + sway, -248); g.stroke(); }; P(42, INK); w(); P(22, S.curl); w(); }
  // ---- eyes ----
  const open = clamp((q.blink ? 0.04 : 1) * x.e, 0.03, 1.4), look = q.look ?? [0, 0], ey = 6 + nod, gap = 57 * sh;
  const shut = open < 0.16;
  for (const s of [-1, 1]) {
    const ex = fx + s * gap, rx = (s * turn > 0 ? 33 : 37), ry = 43 * Math.min(open, 1.25);
    if (shut) { P(12, INK); g.beginPath(); g.moveTo(ex - rx, ey + 6); g.quadraticCurveTo(ex, ey - (x.o > 0.5 ? 26 : -14), ex + rx, ey + 6); g.stroke(); }
    else {
      el(ex, ey, rx, ry); g.fillStyle = '#fff'; g.fill(); g.save(); g.clip(); const pr = x.small ? 11 : 17.5, px = ex + clamp(look[0], -1, 1) * (rx - pr - 1), py = ey + 2 + clamp(look[1], -1, 1) * (ry - pr); el(px, py, pr, pr); g.fillStyle = INK; g.fill(); if (!x.small) { el(px + 5, py - 6, 5.5, 5.5); g.fillStyle = '#fff'; g.fill(); }
      const lid = clamp((x.l ?? 0) + (q.lid ?? 0)); if (lid > 0.02) { g.fillStyle = c.skin; g.beginPath(); g.rect(ex - rx - 4, ey - ry - 6, rx * 2 + 8, ry * lid + 6); g.fill(); P(9, INK); g.beginPath(); g.moveTo(ex - rx - 4, ey - ry + ry * lid); g.lineTo(ex + rx + 4, ey - ry + ry * lid); g.stroke(); }
      g.restore(); el(ex, ey, rx, ry); P(9, INK); g.stroke();
    }
    const by = ey - 58 * clamp(open, 0.75, 1.15) + x.b * 0.75 - (s > 0 ? (x.one ?? 0) : 0); P(F.brow?.w ?? 15, F.brow?.color ?? (['#e9e4da', '#d8d8d8'].includes(hc) ? '#8b8794' : INK)); g.beginPath(); g.moveTo(ex - s * 32, by + x.s * 0.8); g.quadraticCurveTo(ex, by - 9, ex + s * 34, by - x.s * 0.55); g.stroke();
  }
  if (F.glasses) { P(10, F.glasses); for (const s of [-1, 1]) { g.beginPath(); g.roundRect(fx + s * gap - 46, ey - 42, 92, 84, 26); g.fillStyle = 'rgba(210,235,255,.16)'; g.fill(); g.stroke(); } g.beginPath(); g.moveTo(fx - 12, ey - 4); g.quadraticCurveTo(fx, ey - 14, fx + 12, ey - 4); g.stroke(); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(fx + s * (gap + 46), ey - 8); g.lineTo(s * W - turn * 18, ey - 2); g.stroke(); } }
  // ---- mouth: one shape that opens, widens and bends ----
  const tk = q.talk ?? { o: 0, w: 0 }, o = Math.max(x.o * (tk.on ? 0.55 : 1), tk.o ?? 0), mw = x.w * (1 + (tk.w ?? 0) * 0.35) * sh, my = 88 + nod + (F.mustache ? 6 : 0), cv = x.c, sk = x.skew ?? 0, mx = fx * 1.05;
  if (o > 0.08) {
    const lip = () => { g.moveTo(mx - mw, my - cv * 0.55 + sk); g.quadraticCurveTo(mx, my + cv * 0.35 - o * 10, mx + mw, my - cv * 0.55 - sk); g.quadraticCurveTo(mx + mw * 0.75, my + cv * 0.6 + o * 58, mx, my + cv * 0.7 + o * 62); g.quadraticCurveTo(mx - mw * 0.75, my + cv * 0.6 + o * 58, mx - mw, my - cv * 0.55 + sk); };
    path(lip); g.fillStyle = '#6a1a2c'; g.fill(); g.save(); g.clip(); if (x.teeth && !tk.on) { g.fillStyle = '#fff'; g.fillRect(mx - 120, my - 60, 240, 200); P(6, INK); g.beginPath(); g.moveTo(mx - 90, my + cv * 0.3 + o * 28); g.lineTo(mx + 90, my + cv * 0.3 + o * 28); for (let i = -2; i <= 2; i++) { g.moveTo(mx + i * 24, my - 40); g.lineTo(mx + i * 24, my + 80); } g.stroke(); } else { g.fillStyle = '#fff'; g.beginPath(); g.rect(mx - mw, my - 60, mw * 2, 60 - cv * 0.1 + o * 8); g.fill(); if (o > 0.35) { g.fillStyle = '#f07a7a'; el(mx, my + cv * 0.7 + o * 62, mw * 0.55, o * 26); g.fill(); } } g.restore(); path(lip); P(10, INK); g.stroke();
  } else { P(12, INK); g.beginPath(); g.moveTo(mx - mw, my - cv * 0.5 + sk); g.quadraticCurveTo(mx, my + cv, mx + mw, my - cv * 0.5 - sk); g.stroke(); }
  if (F.nose) { const nx = fx * 1.35; if (F.nose === 'big') { el(nx, 50 + nod, 27, 22); fillInk(c.nose ?? c.skin, 8); } else { P(9, INK); g.beginPath(); g.moveTo(nx - 11, 44 + nod); g.quadraticCurveTo(nx + (turn < -0.1 ? -16 : 16), 62 + nod, nx + 4 * (turn < 0 ? 1 : -1), 62 + nod); g.stroke(); } }
  if (F.mustache) { path(() => { g.moveTo(mx, 70 + nod); g.quadraticCurveTo(mx - 40, 56 + nod, mx - 74, 88 + nod); g.quadraticCurveTo(mx - 36, 96 + nod, mx, 86 + nod); g.quadraticCurveTo(mx + 36, 96 + nod, mx + 74, 88 + nod); g.quadraticCurveTo(mx + 40, 56 + nod, mx, 70 + nod); }); fillInk(F.mustache, 8); }
  if (q.sweat) { for (const [a, b, k] of [[-130, -40, 0], [138, -20, 0.5]]) { const y = ((q.t * 0.9 + k) % 1) * 70; path(() => { g.moveTo(a, b + y - 24); g.quadraticCurveTo(a + 20, b + y + 8, a, b + y + 12); g.quadraticCurveTo(a - 20, b + y + 8, a, b + y - 24); }); fillInk('#9fe2ff', 7); } }
  hat(g, S, { q, turn, fx, W, path, fillInk, P, el });
}

function hat(g, S, { q, turn, fx, W, path, fillInk, P, el }) {
  const h = S.hat, c = S.body, col = S.hatColor ?? c.coat, band = S.hatBand ?? c.trim;
  if (h === 'headband') { path(() => { g.moveTo(-W + 2, -42); g.quadraticCurveTo(fx, -108, W - 2, -42); g.lineTo(W - 14, -84); g.quadraticCurveTo(fx, -156, -W + 14, -84); g.closePath(); }); fillInk(S.hatColor ?? '#ff6f4d', 10); }
  if (h === 'cap') { path(() => { g.moveTo(-W - 14, -72); g.quadraticCurveTo(-W - 44, -190, 0, -206); g.quadraticCurveTo(W + 44, -190, W + 14, -72); g.quadraticCurveTo(0, -112, -W - 14, -72); }); fillInk(col, 12); path(() => { g.moveTo(-W - 8, -92); g.quadraticCurveTo(0, -134, W + 8, -92); g.lineTo(W + 4, -52); g.quadraticCurveTo(0, -92, -W - 4, -52); g.closePath(); }); fillInk(band, 10); path(() => { g.moveTo(fx - 116, -64); g.quadraticCurveTo(fx, -96, fx + 116, -64); g.quadraticCurveTo(fx, -22, fx - 116, -64); }); fillInk('#17131d', 9); el(fx, -140, 19, 19); fillInk('#e2b84c', 8); }
  if (h === 'beanie') { path(() => { g.moveTo(-W - 4, -52); g.quadraticCurveTo(-W, -214, 0, -214); g.quadraticCurveTo(W, -214, W + 4, -52); g.closePath(); }); fillInk(col, 12); path(() => g.roundRect(-W - 14, -86, W * 2 + 28, 52, 24)); fillInk(band, 11); el(0, -220, 32, 30); fillInk(band, 10); }
  if (h === 'crown') { const pts = [-1, -0.5, 0, 0.5, 1]; path(() => { g.moveTo(-W + 6, -74); g.lineTo(-W - 6, -196); for (let i = 0; i < 4; i++) { g.lineTo((pts[i] + 0.25) * W, -136); g.lineTo(pts[i + 1] * (W + 6), i === 1 ? -226 : -196); } g.lineTo(W - 6, -74); g.quadraticCurveTo(0, -120, -W + 6, -74); }); fillInk(S.hatColor ?? '#f0bd3c', 12); path(() => { g.moveTo(-W + 2, -98); g.quadraticCurveTo(0, -142, W - 2, -98); g.lineTo(W - 4, -62); g.quadraticCurveTo(0, -106, -W + 4, -62); g.closePath(); }); fillInk(S.hatBand ?? '#c8343c', 9); for (const [i, c2] of [[-0.55, '#4ec3e0'], [0, '#fff3cf'], [0.55, '#4ec3e0']]) { el(fx * 0.6 + i * W, -108 + Math.abs(i) * 24, 14, 14); fillInk(c2, 7); } }
  if (h === 'helmet') { const m = S.hatColor ?? '#c3ccd8'; path(() => { g.moveTo(-W - 10, -34); g.bezierCurveTo(-W - 20, -236, W + 20, -236, W + 10, -34); g.quadraticCurveTo(0, -84, -W - 10, -34); }); fillInk(m, 12); P(9, 'rgba(255,255,255,.7)'); g.beginPath(); g.moveTo(-104, -96); g.quadraticCurveTo(-88, -160, -40, -180); g.stroke(); path(() => g.roundRect(fx * 0.9 - 15, -92, 30, 104, 10)); fillInk(m, 9); path(() => { g.moveTo(-W - 18, -62); g.quadraticCurveTo(0, -112, W + 18, -62); g.lineTo(W + 14, -26); g.quadraticCurveTo(0, -76, -W - 14, -26); g.closePath(); }); fillInk(S.hatBand ?? '#9aa5b5', 9); if (S.plume) { path(() => { g.moveTo(-14, -190); g.bezierCurveTo(-60, -300, 90, -320, 150 + (q.sway ?? 0), -214); g.bezierCurveTo(90, -250, 50, -236, 18, -188); g.closePath(); }); fillInk(S.plume, 10); } }
  if (h === 'tophat') { path(() => { g.moveTo(-116, -104); g.lineTo(-124, -318); g.quadraticCurveTo(0, -344, 124, -318); g.lineTo(116, -104); g.closePath(); }); fillInk(S.hatColor ?? '#2b2d3a', 12); path(() => { g.moveTo(-117, -156); g.quadraticCurveTo(0, -178, 117, -156); g.lineTo(116, -104); g.lineTo(-116, -104); g.closePath(); }); fillInk(S.hatBand ?? '#8e2f2a', 9); el(0, -98, W + 34, 34); fillInk(S.hatColor ?? '#2b2d3a', 12); }
  if (h === 'fur') { for (const s of [-1, 1]) { el(s * (W + 2) - turn * 12, 12, 40, 92, s * 0.1); fillInk(band, 11); } path(() => { g.moveTo(-W - 10, -78); g.quadraticCurveTo(-W, -224, 0, -224); g.quadraticCurveTo(W, -224, W + 10, -78); g.closePath(); }); fillInk(col, 12); path(() => g.roundRect(-W - 20, -118, W * 2 + 40, 76, 34)); fillInk(band, 11); }
  if (h === 'comms') { path(() => { g.moveTo(-W - 6, 40); g.quadraticCurveTo(-W - 26, -168, 0, -170); g.quadraticCurveTo(W + 26, -168, W + 6, 40); g.quadraticCurveTo(W - 26, -30, fx + 92, -64); g.quadraticCurveTo(fx, -98, fx - 92, -64); g.quadraticCurveTo(-W + 26, -30, -W - 6, 40); }); fillInk('#fbfaf5', 11); path(() => { g.moveTo(-34 + turn * 30, -168); g.lineTo(-26 + fx, -84); g.lineTo(26 + fx, -84); g.lineTo(34 + turn * 30, -168); }); fillInk('#5a4334', 8); for (const s of [-1, 1]) { el(s * (W + 4) - turn * 16, 6, 30, 40); fillInk('#5a4334', 9); } P(9, INK); g.beginPath(); g.moveTo(W - 6 - turn * 16, 34); g.quadraticCurveTo(W - 30, 108, fx + 74, 104); g.stroke(); }
  if (q.bubble) { const R = 226, gr = g.createRadialGradient(-70, -90, 30, 0, -20, R); gr.addColorStop(0, 'rgba(255,255,255,.14)'); gr.addColorStop(0.75, 'rgba(160,225,255,.08)'); gr.addColorStop(1, 'rgba(160,225,255,.38)'); el(0, -20, R, R); g.fillStyle = gr; g.fill(); P(12, INK); g.stroke(); P(16, 'rgba(255,255,255,.85)'); g.beginPath(); g.arc(0, -20, R - 36, 3.5, 4.2); g.stroke(); }
}

// ---- acting helpers --------------------------------------------------------------------------------------------------------------
/** Deterministic blinking: a short blink every 2 to 4.5 s, different for every seed. */
export function blink(t, seed = 1) { const k = Math.floor(t / 3.3), r = Math.abs(Math.sin((k + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1, at = k * 3.3 + 0.3 + r * 2.6; return t >= at && t < at + 0.13; }
/** Mouth shapes from the spoken words: vowels open it, m/b/p close it, o/u round it. */
export function mouth(t, words) {
  const w = words.find((x) => t >= x.s - 0.02 && t < x.e + 0.05); if (!w) return { on: 0, o: 0, w: 0 };
  const L = w.w.toLowerCase().replace(/[^a-z]/g, '').replace(/(.)\1/g, '$1').replace(/e$/, '') || 'a', p = lin(w.s, w.e, t) * L.length, i = Math.min(L.length - 1, Math.floor(p)), sh = (ch) => ('a'.includes(ch) ? [0.8, 0.1] : 'e'.includes(ch) ? [0.5, 0.35] : 'iy'.includes(ch) ? [0.34, 0.45] : 'o'.includes(ch) ? [0.68, -0.45] : 'uwq'.includes(ch) ? [0.34, -0.6] : 'mbp'.includes(ch) ? [0, 0] : 'fv'.includes(ch) ? [0.12, 0.1] : [0.24, 0.1]);
  const a = sh(L[i]), b = sh(L[Math.min(L.length - 1, i + 1)]), k = p - i, fade = lin(w.e + 0.05, w.e - 0.03, t); return { on: 1, o: mix(a[0], b[0], k) * fade, w: mix(a[1], b[1], k) * fade };
}
/** Walk along the ground from A to B ([x,z]) between t0 and t1. Each foot lands on a fixed spot and stays there until it lifts.
 *  Returns the body position and both feet in the world: actor.pose turns them into the drawing, so nothing can slide. */
export function walk(t, { from, to, t0, t1, stride = 0.8, lift = 0.17, ramp = 0.18 }) {
  const dx = to[0] - from[0], dz = to[1] - from[1], D = Math.hypot(dx, dz), n = Math.max(1, Math.round(D / (stride / 2))), u = lin(t0, t1, t), r = ramp, e = u < r ? (u * u) / (2 * r) : u > 1 - r ? 1 - r - ((1 - u) ** 2) / (2 * r) : u - r / 2, k = (e / (1 - r)) * n, at = (d) => [from[0] + (dx * d) / D, from[1] + (dz * d) / D];
  const st = Math.floor(Math.min(k, n - 1e-6)), f = k - st, half = D / n, side = st % 2; // step `st`: this foot swings, the other is planted
  const spot = (m) => (m < 0 ? -0.33 : m < 1 ? 0.33 : m >= n ? n + 0.33 : m >= n - 1 ? n - 0.33 : m + 0.5) * half, swing = clamp((f - 0.08) / 0.84), sw = swing * swing * (3 - 2 * swing), feet = [];
  const moving = [mix(spot(st - 1), spot(st + 1), sw), Math.sin(swing * Math.PI) * lift, Math.sin(swing * Math.PI) * 0.45 * (swing < 0.5 ? 1 : -0.5), swing > 0 && swing < 1], still = [spot(st), 0, 0, false];
  feet[side] = moving; feet[1 - side] = still; 
  if (u >= 1) feet[side] = [spot(n), 0, 0, false];
  feet.forEach((v, i) => { v[0] += (i ? 1 : -1) * 0.03; }); // hips have width: a fixed offset, so it never slides
  const body = clamp(k, 0, n) * half; return { pos: at(body), dir: [dx / D, dz / D], feet: feet.map(([d, y, a, up]) => ({ at: at(d), y, a, planted: !up })), swing: Math.sin(k * Math.PI) * (u > 0 && u < 1 ? 1 : 0), bob: Math.abs(Math.sin(k * Math.PI)) * (u > 0 && u < 1 ? 1 : 0), moving: u > 0 && u < 1 };
}
