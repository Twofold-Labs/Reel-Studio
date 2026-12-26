// Test film: three characters built from data alone walk in, stop, and act. Also used, deliberately broken, to prove the checks work.
export default async (S) => {
  const { ease, mix, walk, sets } = S, bad = S.data.broken ?? '', G = sets.landscape(S, { trees: 14, flat: bad === 'blocked' ? 7 : 11, rocks: 10, hills: 8 }), sky = S.gradient([[0, '#4f9ff0'], [0.5, '#a9dcff'], [1, '#ffe9c4']]), cl = sets.clouds(S);
  const cast = [S.actor('otto', S.brand.characters.otto), S.actor('nora', { body: { coat: '#c8455a', coat2: '#a33347', trim: '#ffe6d2', pants: '#2e3b5e', skin: '#8d5a3b' }, outfit: 'trench', hair: { style: 'bun', color: '#2a1a16' }, face: { glasses: '#2b2438' } }), S.actor('gus', { body: { coat: '#46607d', coat2: '#374d66', trim: '#f0d9a0', pants: '#33302f', skin: '#f1c7a5' }, outfit: 'suit', girth: 1.14, hair: { style: 'receding', color: '#a7a3a0' }, face: { nose: 'big', mustache: '#8f8a86' } })];
  const acts = [['happy', 'wave', 'open'], ['think', 'chin', 'point'], ['shock', 'cheer', 'open'], ['smug', 'hip', 'fist']];
  if (bad === 'join') return { shots: ['dissolve', 'whip'].reduce((a, join, i) => [...a, { from: 2 * (i + 1), join, name: join, draw(t) { G.visible = cl.visible = true; S.light({ from: [8, 14, 12], bg: sky }); cast[i].pose(t, [0, 0, 0], { expr: t % 1 > 0.5 ? 'happy' : 'calm' }); return { ...S.travel(t, [[2 * i + 1, { eye: [-3, 1.5, 7], look: [0, 1.3, 0] }], [2 * i + 5, { eye: [3, 2.2, 4.5], look: [0, 1.3, 0] }]]), focus: 6 }; } }], [{ from: 0, name: 'start', draw(t) { G.visible = cl.visible = true; S.light({ from: [8, 14, 12], bg: sky }); cast[2].pose(t, [0, 0, 0], { expr: t % 1 > 0.5 ? 'laugh' : 'calm' }); return { ...S.travel(t, [[0, { eye: [3, 1, 4], look: [0, 1.3, 0] }], [3, { eye: [-3, 3, 7], look: [0, 1.3, 0] }]]), focus: 6 }; } }]) };
  return { shots: [{ from: 0, name: 'walk', draw(t) {
    G.visible = cl.visible = true; S.light({ from: [8, 14, 12], bg: sky, fog: ['#cfe6f5', 40, 110] });
    cast.forEach((a, i) => { const gait = walk(t, { from: [-3.6 + i * 1.2, 0.5 - i * 0.3], to: [-1.2 + i * 1.2, 0.5 - i * 0.3], t0: 0.1 + i * 0.12, t1: 2.3 + i * 0.12 }), k = Math.min(3, Math.floor(Math.max(0, t - 2.6) / 0.8)), on = t > 2.6, A = acts[(k + i) % 4];
      if (bad === 'feet') gait.pos[0] += Math.sin(t * 5) * 0.25;
      a.pose(t, [0, 0, 0], { gait, expr: on ? A[0] : 'calm', armR: on ? A[1] : undefined, handR: on ? A[2] : 'rest', turn: on ? 0 : undefined }); });
    if (bad === 'stall') cast.forEach((a, i) => a.pose(t, [-1.2 + i * 1.2, 0, 0.5 - i * 0.3], { expr: 'calm' }));
    const z = bad === 'jerk' && t > 1.5 ? 7.4 : 9.6, x = bad === 'face' ? 0.55 : 0; return { eye: [x, bad === 'blocked' ? 2.6 : 1.7, mix(z, z - 0.5, ease(0, 6, t))], look: [x, bad === 'caption' ? 2.95 : 1.25, 0], focus: 9, blur: 0.4 };
  } }] };
};
