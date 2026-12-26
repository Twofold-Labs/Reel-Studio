// TODO: replace this example with your shots. Everything must be a pure function of t (seconds). Guide: engines/3d/README.md
export default async (S) => {
  const { ease, mix, sets } = S, world = sets.landscape(S, { trees: 14, flat: 11 }), clouds = sets.clouds(S), sky = S.gradient([[0, '#4f9ff0'], [0.55, '#a9dcff'], [1, '#ffe9c4']]);
  const hero = S.actor('hero', Object.values(S.brand.characters)[0] ?? {});
  return { shots: [
    { from: 0, name: 'opening', draw(t, u) {
      world.visible = clouds.visible = true; S.light({ from: [8, 14, 12], bg: sky, fog: ['#cfe6f5', 40, 110] });
      hero.pose(t, [0, 0, 0], { expr: 'happy', armR: 'wave', handR: 'open', talk: S.speak(t) });
      return { eye: [0, 1.7, mix(7, 6, ease(0, S.dur, t))], look: [0, 1.4, 0], focus: 6.5, blur: 0.4 };
    } },
  ] };
};
