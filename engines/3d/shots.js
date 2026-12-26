// Ready-made camera moves. Each returns a camera for the moment t, so a shot can end with: return { ...S.shots.pullBack(t, 0, 3, {...}), focus: 5 }.
// All of them keep moving at both ends, so joined shots flow into each other. Look at engines/3d/example.film.js for every one in use.
import * as T from 'three';
import { travel, lin, mix, out, ease, clamp } from './core.js';
const V = (a) => new T.Vector3(...a), A = (v) => [v.x, v.y, v.z], flow = (k, soft = 0.55) => k * (1 - soft) + k * k * (3 - 2 * k) * soft;
const cam = (eye, look, fov, roll) => ({ eye, look, fov, roll, smooth: false, near: true });

/** Fly through points like a drone, looking ahead, leaning into the turns. through: [[x, y, z], ...]; target: look at this instead. */
export function fly(t, t0, t1, { through, ahead = 0.18, target = null, fov = 58, bank = 1 }) {
  const n = through.length - 1, keys = through.map((p, i) => [i, { eye: p, look: p }]), k = lin(t0, t1, t) * n, P = (x) => (x <= n ? travel(x, keys, { settle: 0 }).eye : A(V(through[n]).add(V(through[n]).sub(V(through[n - 1])).multiplyScalar(x - n))));
  const eye = P(k), look = target ?? P(k + ahead * n), d1 = V(P(k + 0.12 * n)).sub(V(eye)), d0 = V(eye).sub(V(P(Math.max(0, k - 0.12 * n)))), turn = d0.length() > 1e-4 ? (d0.x * d1.z - d0.z * d1.x) / (d0.length() * d1.length() + 1e-6) : 0;
  return cam(eye, look, fov, clamp(-turn * 0.35 * bank, -0.2, 0.2));
}
/** From something small to how tiny it is in the world. at: the subject; from: where the camera starts; to: direction it leaves in; far: final distance. */
export function pullBack(t, t0, t1, { at, from, to = [0.4, 0.5, 1], far = 60, fov = [48, 62], roll = 0.03 }) {
  const c = V(at), a = V(from).sub(c), d0 = a.length(), k = flow(lin(t0, t1, t)), dir = a.normalize().lerp(V(to).normalize(), k).normalize();
  return cam(A(c.clone().addScaledVector(dir, d0 * (far / d0) ** k)), at, mix(fov[0], fov[1], k), roll * Math.sin(k * 5 + 0.8));
}
/** The opposite: from far away right up to one small thing. */
export const pushIn = (t, t0, t1, { at, from, close = 1.5, to = [0, 0.05, 1], fov = [58, 44], roll = 0.03 }) => pullBack(t1 + t0 - t, t0, t1, { at, from: A(V(at).addScaledVector(V(to).normalize(), close)), to: A(V(from).sub(V(at))), far: V(from).distanceTo(V(at)), fov: [fov[1], fov[0]], roll });
/** Rush at something, faster and faster, and be thrown back at the moment `hit`. */
export function rushIn(t, t0, hit, t1, { at, from, close = 0.9, back = 3.4, fov = 50, roll = 0.09 }) {
  const c = V(at), a = V(from).sub(c), D = a.length(), dir = a.normalize(), k = lin(t0, hit, t), e = t - hit, d = e < 0 ? mix(D, close, k * k * (0.55 + 0.45 * k)) : mix(close, back, out(0, 0.32, e)) + 0.25 * Math.max(0, e) * lin(hit, t1, t);
  const side = new T.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.12 * D * (1 - k) * Math.sin(k * 3.1));
  return cam(A(c.clone().addScaledVector(dir, d).add(side)), at, e < 0 ? mix(fov + 6, fov - 4, k) : mix(fov - 4, fov + 10, out(0, 0.3, e)), e < 0 ? roll * (1 - 2 * k) : -roll * Math.exp(-e * 4));
}
/** Move sideways round a subject. Characters are flat, so stay within about 1 to -1. */
export function around(t, t0, t1, { at, dist = 5, height = 1.5, look = 1.3, turn = [-0.7, 0.6], fov = 48, closer = 0 }) {
  const k = flow(lin(t0, t1, t), 0.3), a = mix(turn[0], turn[1], k), d = dist - closer * k; return cam([at[0] + Math.sin(a) * d, at[1] + height + 0.12 * Math.sin(k * 4), at[2] + Math.cos(a) * d], [at[0], at[1] + look, at[2]], fov, 0.04 * Math.cos(k * 3.14));
}
/** Travel with someone who moves. pos: where they are now ([x, y, z], or gait.pos as [x, z]). */
export function follow(t, t0, t1, pos, { dist = 4.2, height = 1.3, look = 1.45, side = [1.6, -0.6], fov = 50 } = {}) {
  const p = pos.length === 2 ? [pos[0], 0, pos[1]] : pos, k = flow(lin(t0, t1, t), 0.3); return cam([p[0] + mix(side[0], side[1], k), p[1] + height + 0.05 * Math.sin(t * 5), p[2] + dist], [p[0], p[1] + look, p[2]], fov, 0.018 * Math.sin(t * 2.3));
}
/** The world stretches behind someone who has just understood something. The subject keeps its size. */
export function vertigo(t, t0, t1, { at, look = 1.6, from = 6.5, to = 2.4, size = 3.2 }) {
  const d = mix(from, to, flow(lin(t0, t1, t))); return cam([at[0], at[1] + look, at[2] + d], [at[0], at[1] + look, at[2]], Math.min(100, (2 * Math.atan(size / 2 / d) * 180) / Math.PI), 0.02 * Math.sin(t * 2));
}
/** Something to look through: a ragged hole, a pipe, a keyhole. Build it once, then in the shot: hole.show(camera). */
export function hole(S, { r = 0.165, dark = '#07080d', edge = '#c98a35', teeth = 5, dist = 0.42 } = {}) {
  const G = S.sets.group(S), shape = new T.Shape(); shape.absarc(0, 0, 3, 0, Math.PI * 2); shape.holes.push(new T.Path().absarc(0, 0, r, 0, Math.PI * 2));
  G.add(new T.Mesh(new T.ShapeGeometry(shape, 48), S.glow(dark, { side: T.DoubleSide })), new T.Mesh(new T.TorusGeometry(r * 1.02, r * 0.05, 12, 60), S.glow(edge)));
  for (let i = 0; i < teeth; i++) { const a = 0.5 + i * 1.32, b = new T.Mesh(new T.ConeGeometry(r * 0.085, r * 0.3, 5), S.glow(edge)); b.position.set(Math.cos(a) * r * 0.91, Math.sin(a) * r * 0.91, 0); b.rotation.z = a + Math.PI / 2; G.add(b); }
  G.userData.r = r; return Object.assign(G, { show(c, spin = 0) { const e = V(c.eye), d = V(c.look).sub(e).normalize(); G.visible = true; G.position.copy(e).addScaledVector(d, dist); G.lookAt(e); G.rotateZ(spin); return c; } });
}
/** An object thrown past the lens. since: seconds after it breaks loose. Put it on the object with S.shots.put(object, ...). */
export const throwAt = (since, { from, to, time = 0.8, up = 1, spin = [13, 8, 3] }) => { const f = Math.max(0, since), k = f / time; return { pos: [mix(from[0], to[0], k), mix(from[1], to[1], k) + up * 4 * k * (1 - k) * 0.4, mix(from[2], to[2], k)], rot: spin.map((s) => s * f) }; };
/** An object that bounces across a floor and comes to rest. */
export function bounce(since, { from, to, time = 1, hop = 0.42, spin = 10, floor = 0 }) {
  const f = clamp(since, 0, time), k = out(0, time, f); let y = 0, a = 0, d = time * 0.36, h = hop; for (let i = 0; i < 4; i++) { if (f > a && f < a + d) y = h * 4 * ((f - a) / d) * (1 - (f - a) / d); a += d; d *= 0.72; h *= 0.45; } return { pos: [mix(from[0], to[0], k), floor + y, mix(from[2], to[2], k)], rot: [spin * k * time, 0.4, spin * 0.6 * k * time] };
}
export const put = (o, { pos, rot }) => { o.visible = true; o.position.set(...pos); o.rotation.set(...rot); return o; };
void ease;
