#!/usr/bin/env node
// Country borders as ready-to-draw SVG paths. Input: a "countries" TopoJSON file such as world-atlas (built from Natural Earth, public domain).
//   node tools/geo/paths.mjs countries-10m.json out.js --show="Lesotho,South Africa" --fit="South Africa" --size=1080x1920 --margin=120 [--simplify=0.6]
// Writes window.MAP = { size, scale, countries: { name: { d, box: [x0, y0, x1, y1], mid: [x, y] } } }. Projection: Mercator, so borders keep their familiar shape.
import fs from "node:fs";
export function decode(topo) {
  const { scale: [kx, ky], translate: [tx, ty] } = topo.transform, arcs = topo.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * kx + tx, (y += dy) * ky + ty]); });
  const ring = (r) => r.flatMap((i, k) => { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; return k ? a.slice(1) : a; }), out = {};
  for (const g of topo.objects.countries.geometries) if (g.arcs) out[g.properties.name] = g.type === "Polygon" ? [g.arcs.map(ring)] : g.arcs.map((p) => p.map(ring)); return out;
}
/** Drops points that move the line by less than `tol` pixels. */
export function simplify(p, tol) { if (p.length < 5 || !tol) return p; const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const far = Math.max(1, Math.floor(p.length / 2)); keep[far] = 1; const st = [[0, far], [far, p.length - 1]]; while (st.length) { const [a, b] = st.pop(), [x1, y1] = p[a], [x2, y2] = p[b], L = Math.hypot(x2 - x1, y2 - y1) || 1e-9; let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - p[i][1]) - (x1 - p[i][0]) * (y2 - y1)) / L; if (d > m) { m = d; k = i; } } if (m > tol) { keep[k] = 1; st.push([a, k], [k, b]); } } return p.filter((_, i) => keep[i]); }
export function build(topo, { show, fit, size, margin = 100, tol = 0.6 }) {
  const all = decode(topo), miss = [...show, fit].filter((n) => !all[n]); if (miss.length) throw new Error(`not in this file: ${miss.join(", ")}`);
  const merc = ([x, y]) => [(x * Math.PI) / 180, -Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, y)) * Math.PI) / 360))], area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const P = Object.fromEntries([...new Set([...show, fit])].map((n) => [n, all[n].map((poly) => poly.map((r) => r.map(merc)))])), main = P[fit].reduce((a, b) => (area(b[0]) > area(a[0]) ? b : a))[0], b = (r) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
  const [x0, y0, x1, y1] = b(main), k = Math.min((size[0] - 2 * margin) / (x1 - x0), (size[1] - 2 * margin) / (y1 - y0)), to = ([x, y]) => [(x - (x0 + x1) / 2) * k + size[0] / 2, (y - (y0 + y1) / 2) * k + size[1] / 2], out = {};
  for (const n of show) { const polys = P[n].map((poly) => poly.map((r) => simplify(r.map(to), tol))).filter((poly) => area(poly[0]) > 1 || P[n].length === 1), big = polys.reduce((a, c) => (area(c[0]) > area(a[0]) ? c : a))[0], bx = b(big).map((v) => +v.toFixed(1)); out[n] = { d: polys.flat().map((r) => "M" + r.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L") + "Z").join(""), box: bx, mid: [+((bx[0] + bx[2]) / 2).toFixed(1), +((bx[1] + bx[3]) / 2).toFixed(1)] }; }
  return { size, scale: +k.toFixed(2), countries: out };
}
if (process.argv[1]?.endsWith("paths.mjs")) {
  const pos = process.argv.slice(2).filter((a) => !a.startsWith("--")), f = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const i = a.indexOf("="); return [a.slice(2, i), a.slice(i + 1)]; }));
  const show = f.show.split(",").map((s) => s.trim()), m = build(JSON.parse(fs.readFileSync(pos[0], "utf8")), { show, fit: f.fit ?? show[0], size: (f.size ?? "1080x1920").split("x").map(Number), margin: Number(f.margin ?? 100), tol: Number(f.simplify ?? 0.6) });
  fs.writeFileSync(pos[1], `// Borders: Natural Earth (public domain), made with tools/geo/paths.mjs\nwindow.MAP = ${JSON.stringify(m)};\n`); console.log(`${pos[1]}: ${Object.keys(m.countries).length} countries, ${(fs.statSync(pos[1]).size / 1024).toFixed(0)} kB`);
}
