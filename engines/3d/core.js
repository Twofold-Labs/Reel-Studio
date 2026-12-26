// Stage: renderer, toon materials with dark outlines, lights, instanced particles, drawn actors, and the final picture pass.
import * as T from 'three';
export const INK = '#1d1626', V = (...a) => new T.Vector3(...a);
// ---- small maths, all pure functions of time -----------------------------------------------------------------------------------
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lin = (a, b, t) => clamp((t - a) / (b - a || 1e-9)), mix = (a, b, k) => a + (b - a) * k;
export const ease = (a, b, t) => { t = lin(a, b, t); return t * t * t * (t * (6 * t - 15) + 10); };
export const out = (a, b, t) => 1 - (1 - lin(a, b, t)) ** 3, pop = (a, b, t, c = 1.9) => { const x = lin(a, b, t); return x <= 0 ? 0 : x >= 1 ? 1 : 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
export const bump = (a, d, t) => (t < a || t > a + d ? 0 : Math.sin(((t - a) / d) * Math.PI)), kick = (a, k, t) => (t < a ? 0 : Math.exp(-(t - a) * k));
export const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
/** Smooth path through [time, [x,y,z...]] keys. A little drift remains at every key, so the camera never stops dead. */
export function path(t, keys) {
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1] ?? a, u = lin(a[0], b[0], t), e = ease(a[0], b[0], t) * 0.88 + u * 0.12;
  return a[1].map((v, j) => mix(v, b[1][j], e));
}

/** A camera that keeps travelling: passes through every key without stopping. keys: [[time, { eye, look, fov?, focus?, roll? }], ...]. `settle` slows it at the two ends (0..1). */
export function travel(t, keys, { settle = 0.35 } = {}) {
  const n = keys.length, T0 = keys[0][0], T1 = keys[n - 1][0]; t = clamp(t, T0, T1); let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
  const at = (k) => keys[k][1], h = keys[i + 1][0] - keys[i][0], u = (t - keys[i][0]) / h, num = (get) => {
    const y = (k) => get(at(k)), d = (k) => (y(k + 1) - y(k)) / (keys[k + 1][0] - keys[k][0]);
    // slope at a key: smooth, never overshooting; the ends keep part of their speed, so a joined shot is already moving
    const m = (k) => { if (k === 0) return d(0) * (1 - settle); if (k === n - 1) return d(n - 2) * (1 - settle); const a = d(k - 1), b = d(k); if (a * b <= 0) return 0; const p = keys[k][0] - keys[k - 1][0], q = keys[k + 1][0] - keys[k][0]; return (3 * (p + q)) / ((2 * q + p) / a + (q + 2 * p) / b); };
    const a = y(i), b = y(i + 1), u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * m(i) + (3 * u2 - 2 * u3) * b + (u3 - u2) * h * m(i + 1);
  }, vec = (f) => [0, 1, 2].map((j) => num((c) => c[f][j])), o = { eye: vec('eye'), look: vec('look') };
  for (const f of ['fov', 'focus', 'roll', 'blur']) if (keys.every((k) => typeof k[1][f] === 'number')) o[f] = num((c) => c[f]);
  return o;
}
/** Camera on a circle round a point. angle 0 = in front (+z), positive = to the right. */
export const orbit = (target, { angle = 0, dist = 5, height = 1.6, look = 1.3 } = {}) => ({ eye: [target[0] + Math.sin(angle) * dist, target[1] + height, target[2] + Math.cos(angle) * dist], look: [target[0], target[1] + look, target[2]] });

export function makeStage({ w, h, fov = 38, near = 0.1, far = 400 }) {
  const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true }); r.setPixelRatio(devicePixelRatio); r.setSize(w, h);
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; document.body.prepend(r.domElement);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(fov, w / h, near, far), px = devicePixelRatio;
  const ramp = new T.DataTexture(new Uint8Array([118, 118, 186, 190, 255, 255]), 6, 1, T.RedFormat); ramp.minFilter = ramp.magFilter = T.LinearFilter; ramp.needsUpdate = true;
  const mat = (color, o = {}) => new T.MeshToonMaterial({ color, gradientMap: ramp, ...o }), glow = (color, o = {}) => new T.MeshBasicMaterial({ color, ...o });
  // outlines: a slightly larger dark copy seen from behind. `inkBy` grows along the normals (round shapes), `add` scales (boxes)
  const inkBox = new T.MeshBasicMaterial({ color: INK, side: T.BackSide }), inkCache = new Map();
  const inkBy = (d) => { if (!inkCache.has(d)) { const m = new T.MeshBasicMaterial({ color: INK, side: T.BackSide }); m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed=position+normalize(normal)*${d.toFixed(4)};`); }; m.customProgramCacheKey = () => 'ink' + d; inkCache.set(d, m); } return inkCache.get(d); };
  const add = (parent, geo, m, pos = [0, 0, 0], line = 0.04, round = false) => {
    const o = new T.Mesh(geo, typeof m === 'string' ? mat(m) : m); o.position.set(...pos); o.castShadow = o.receiveShadow = true; parent.add(o);
    if (line) {
      if (round) o.add(new T.Mesh(geo, inkBy(line)));
      else { geo.computeBoundingBox(); const s = geo.boundingBox.getSize(V()), c = geo.boundingBox.getCenter(V()), k = new T.Mesh(geo, inkBox); k.scale.set(1 + (2 * line) / Math.max(s.x, 1e-3), 1 + (2 * line) / Math.max(s.y, 1e-3), 1 + (2 * line) / Math.max(s.z, 1e-3)); k.position.set(...['x', 'y', 'z'].map((a) => -c[a] * (k.scale[a] - 1))); o.add(k); }
    }
    return o;
  };
  const tex = (cw, ch, draw, { repeat } = {}) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; draw(c.getContext('2d'), cw, ch); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...repeat); } return t; };
  const gradient = (stops) => tex(8, 512, (g) => { const q = g.createLinearGradient(0, 0, 0, 512); stops.forEach(([p, c]) => q.addColorStop(p, c)); g.fillStyle = q; g.fillRect(0, 0, 8, 512); });
  const rounded = (x, y, z, rad = 0.1, seg = 3) => { rad = Math.min(rad, x / 2 - 1e-3, y / 2 - 1e-3); const s = new T.Shape(), a = x / 2 - rad, b = y / 2 - rad, d = Math.min(rad, z / 2 - 1e-3); s.absarc(a, b, rad, 0, Math.PI / 2); s.absarc(-a, b, rad, Math.PI / 2, Math.PI); s.absarc(-a, -b, rad, Math.PI, 1.5 * Math.PI); s.absarc(a, -b, rad, 1.5 * Math.PI, 2 * Math.PI); const g = new T.ExtrudeGeometry(s, { depth: z - 2 * d, bevelEnabled: true, bevelThickness: d, bevelSize: 0, curveSegments: seg, bevelSegments: 1 }); g.translate(0, 0, -(z - 2 * d) / 2); return g; };
  // lights
  const sky = new T.HemisphereLight('#dfefff', '#59708c', 1.8), sun = new T.DirectionalLight('#fff0cf', 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0009; sun.shadow.normalBias = 0.03; scene.add(sky, sun, sun.target);
  const light = ({ sky: a = '#dfefff', ground = '#59708c', fill = 1.8, sun: c = '#fff0cf', power = 2.6, from = [10, 16, 12], at = [0, 0, 0], area = 14, fog, bg }) => {
    sky.color.set(a); sky.groundColor.set(ground); sky.intensity = fill; sun.color.set(c); sun.intensity = power; sun.position.set(at[0] + from[0], at[1] + from[1], at[2] + from[2]); sun.target.position.set(...at); sun.target.updateMatrixWorld();
    const s = sun.shadow.camera; if (s.right !== area) { Object.assign(s, { left: -area, right: area, top: area, bottom: -area, near: 0.5, far: 90 }); s.updateProjectionMatrix(); }
    scene.fog = fog ? new T.Fog(fog[0], fog[1], fog[2]) : null; if (bg) scene.background = bg;
  };
  // many copies of one shape (particles, crowds, debris), each placed every frame
  const O = new T.Object3D(), HIDE = new T.Matrix4().makeScale(0, 0, 0);
  const many = (geo, m, n, line = 0, parent = scene) => {
    const a = new T.InstancedMesh(geo, typeof m === 'string' ? mat(m) : m, n); a.frustumCulled = false; a.castShadow = true; parent.add(a); let b; if (line) { b = new T.InstancedMesh(geo, inkBox, n); b.frustumCulled = false; parent.add(b); }
    for (let i = 0; i < n; i++) { a.setMatrixAt(i, HIDE); b?.setMatrixAt(i, HIDE); }
    return { mesh: a, n, tint: (i, c) => a.setColorAt(i, new T.Color(c)), hide: (i) => { a.setMatrixAt(i, HIDE); b?.setMatrixAt(i, HIDE); }, clear() { for (let i = 0; i < n; i++) this.hide(i); this.done(); },
      put(i, x, y, z, s = 1, { sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0 } = {}) { O.position.set(x, y, z); O.rotation.set(rx, ry, rz); O.scale.set(s * sx, s * sy, s * sz); O.updateMatrix(); a.setMatrixAt(i, O.matrix); if (b) { O.scale.set(s * sx + line, s * sy + line, s * sz + line); O.updateMatrix(); b.setMatrixAt(i, O.matrix); } },
      done() { a.instanceMatrix.needsUpdate = true; if (a.instanceColor) a.instanceColor.needsUpdate = true; if (b) b.instanceMatrix.needsUpdate = true; } };
  };
  /** A flat drawing standing in the 3D world. draw(ctx) paints in its own units; `size` is the height in world units. */
  const drawing = (cw, ch, size, { anchor = 0, shadow = true, lit = true } = {}) => {
    const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d'), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8;
    const geo = new T.PlaneGeometry((size * cw) / ch, size); geo.translate(0, size / 2 - anchor * size, 0);
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.3, side: T.DoubleSide, fog: lit })); m.castShadow = shadow; m.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: t, alphaTest: 0.4 }); m.renderOrder = 5; m.visible = false; scene.add(m);
    return { mesh: m, g, c, fresh() { t.needsUpdate = true; } };
  };
  const blobTex = tex(128, 128, (g) => { const a = g.createRadialGradient(64, 64, 4, 64, 64, 62); a.addColorStop(0, 'rgba(15,16,40,.62)'); a.addColorStop(1, 'rgba(15,16,40,0)'); g.fillStyle = a; g.fillRect(0, 0, 128, 128); });
  const contact = () => { const m = new T.Mesh(new T.PlaneGeometry(1, 0.5), new T.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return m; };
  // ---- picture pass: focus blur, glow, colour, vignette, fades ----
  const rt = new T.WebGLRenderTarget(w * px, h * px, { type: T.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); rt.depthTexture = new T.DepthTexture(w * px, h * px, T.UnsignedIntType);
  const U = { c: { value: rt.texture }, d: { value: rt.depthTexture }, foc: { value: 10 }, ap: { value: 0.5 }, res: { value: new T.Vector2(w, h) }, warm: { value: 0 }, flash: { value: 0 }, dark: { value: 0 }, sat: { value: 1.12 }, vig: { value: 0.55 }, nf: { value: new T.Vector2(near, far) }, glow: { value: 1 }, tint: { value: new T.Color('#fff') } };
  const PS = new T.Scene(), PC = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); PS.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: U, depthTest: false, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 u;uniform sampler2D c,d;uniform float foc,ap,warm,flash,dark,sat,vig,glow;uniform vec2 res,nf;uniform vec3 tint;
float dz(vec2 p){float z=texture2D(d,p).x*2.-1.;return 2.*nf.x*nf.y/(nf.x+nf.y-z*(nf.y-nf.x));}float coc(float z){return clamp(abs(z-foc)/z*ap-.05,0.,1.)*12.;}
void main(){float z0=dz(u),r0=coc(z0);vec3 a=texture2D(c,u).rgb;float w=1.;if(ap>.01)for(int i=1;i<40;i++){float f=float(i),q=sqrt(f/40.)*12.,an=f*2.39996;vec2 p=u+vec2(cos(an),sin(an))*q/res;float z=dz(p),r=coc(z);if(z>z0)r=min(r,r0);float k=smoothstep(q-1.5,q+1.5,r);a+=texture2D(c,p).rgb*k;w+=k;}a/=w;
vec3 b=max(textureLod(c,u,4.).rgb-.78,0.)*.35+max(textureLod(c,u,5.5).rgb-.75,0.)*.4;a+=b*glow;float l=dot(a,vec3(.3,.59,.11));a=mix(vec3(l),a,sat);a*=mix(vec3(1.),vec3(1.06,1.,.92),warm)*tint;
vec2 v=u-.5;a*=1.-dot(v,v)*vig;a+=flash;a*=1.-dark;a=clamp(a,0.,1.);a=mix(a*12.92,1.055*pow(max(a,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,a));a=mix(a,a*a*(3.-2.*a),.2);gl_FragColor=vec4(a,1.);}` })));
  // two shots blended into one picture: `kind` dissolve, or whip (both slide and smear in the direction dir)
  let J = null; const joinSet = () => { const mk = () => new T.WebGLRenderTarget(w * px, h * px), a = mk(), b = mk(), u = { a: { value: a.texture }, b: { value: b.texture }, k: { value: 0 }, whip: { value: 0 }, dir: { value: new T.Vector2(1, 0) } }, s = new T.Scene(); s.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: u, depthTest: false, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 u;uniform sampler2D a,b;uniform float k,whip;uniform vec2 dir;
vec2 m(vec2 p){return 1.-abs(1.-mod(p,2.));}vec3 sm(sampler2D s,vec2 p,float w){vec3 c=vec3(0.);for(int i=0;i<24;i++)c+=texture2D(s,m(p+dir*w*(float(i)/23.-.5))).rgb;return c/24.;}
void main(){if(whip<.5){gl_FragColor=vec4(mix(texture2D(a,u).rgb,texture2D(b,u).rgb,k),1.);return;}float w=.55*sin(k*3.14159);vec3 A=sm(a,u+dir*k*.9,w),B=sm(b,u-dir*(1.-k)*.9,w);gl_FragColor=vec4(mix(A,B,smoothstep(.35,.65,k)),1.);}` }))); return { a, b, u, s }; };
  /** Draws the scene. to: undefined = the screen, 'a' or 'b' = kept for blend(). */
  const draw = (to) => { r.setRenderTarget(rt); r.render(scene, cam); r.setRenderTarget(to ? (J ??= joinSet())[to] : null); r.render(PS, PC); r.setRenderTarget(null); };
  const blend = (k, kind = 'dissolve', dir = [1, 0]) => { J.u.k.value = k; J.u.whip.value = kind === 'whip' ? 1 : 0; J.u.dir.value.set(...dir); r.render(J.s, PC); };
  return { T, w, h, scene, cam, renderer: r, mat, glow, add, tex, gradient, rounded, inkBy, inkBox, light, sky, sun, many, drawing, contact, post: U, draw, blend };
}
