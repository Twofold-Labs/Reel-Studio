// TODO: replace this example with your shots. Everything must be a pure function of t (seconds). Guide: engines/3d/README.md. Ready-made moves: S.shots, all shown in engines/3d/example.film.js
export default async (S) => {
  const { shots, sets } = S, world = sets.landscape(S, { trees: 14, flat: 11 }), clouds = sets.clouds(S), sky = S.gradient([[0, '#4f9ff0'], [0.55, '#a9dcff'], [1, '#ffe9c4']]);
  const hero = S.actor('hero', Object.values(S.brand.characters)[0] ?? {});
  return { shots: [
    { from: 0, name: 'opening', draw(t) {
      world.visible = clouds.visible = true; S.light({ from: [8, 14, 12], bg: sky, fog: ['#cfe6f5', 40, 110] });
      hero.pose(t, [0, 0, 0], { expr: 'happy', armR: 'wave', handR: 'open', talk: S.speak(t) });
      return { ...shots.around(t, 0, S.dur, { at: [0, 0, 0], dist: 7, closer: 2 }), focus: 6, blur: 0.4 };
    } },
  ] };
};
