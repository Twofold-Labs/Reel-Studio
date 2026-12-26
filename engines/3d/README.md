# 3D engine: drawn characters in a 3D world

Used when a project's look is `characters_3d` or `realistic_3d`. A film is one file, `film.js`. Every frame is worked out from the time `t` alone, so any moment can be drawn, checked or re-rendered on its own.

```js
export default async (S) => {
  const { ease, mix, walk, sets } = S;
  const town = sets.street(S, { night: true }), hero = S.actor('hero', S.brand.characters.otto);
  return { shots: [
    { from: 0, name: 'opening', draw(t, u, since) {            // u: 0..1 through the shot, since: seconds since it began
      town.visible = true;                                     // places start hidden in every shot
      S.light({ from: [6, 12, 8], bg: S.gradient([[0, '#12183a'], [1, '#5b4a7a']]), fog: ['#2a2750', 20, 80] });
      hero.pose(t, [0, 0, 0], { expr: 'shock', armR: 'point', handR: 'point', talk: S.speak(t) });
      return { eye: [0, 1.6, mix(6, 5, u)], look: [0, 1.5, 0], focus: 5, blur: 0.4 };
    } },
    { from: S.at('pen'), name: 'the pen', draw(t) { /* starts when the narrator says "pen" */ } },
  ] };
};
```

## Time
`S.at('word')`, `S.at('word', 1)` (second time), `S.at('word', 0, 3)` (in line 3), `S.line(3).s` / `.e`, `S.dur`, `S.level(t)` (voice loudness 0..1). Helpers: `lin ease out pop bump kick mix clamp seeded path`.

## Characters
A character is data: `S.actor(name, sheet, { size: 2.35 })`. Put sheets in `brand.yaml` under `characters:` so every video can reuse them, then run `reel cast <brand>` and look: it draws each one from every side, with every expression and pose.

| Part | Options |
|---|---|
| `outfit` | coat, trench, suit, spacesuit, uniform, tee, robe, armor (`body.metal`) |
| `hair.style` | short, tidy, messy, long, bun, tuft, receding, bald, none |
| `hat` | none, headband, cap, beanie, comms, crown, helmet, tophat, fur (`hatColor`, `hatBand`; `plume` on a helmet) |
| `face` | nose (round, big), beard, mustache, glasses (colours), blush, brow |
| `body` | coat, coat2, trim, pants, skin, mitt, shoe, tie, stripe |
| other | `girth`, `curl` |

`actor.pose(t, [x, y, z], pose, { tint, scale, flip, yaw, ground, shadow })`

| Pose | Values |
|---|---|
| `expr` | calm happy laugh proud shock scared worried angry think flat sad smug awe oops, or `['calm', 'shock', 0.6]` to blend |
| `armL` `armR` | down hip out up wave point chest chin head shrug phone front forward cheer, or `[x, y]` from the shoulder |
| `handL` `handR` | rest open point thumb hold fist pinch |
| `propL` `propR` | `{ draw(g), back(g), grip, upright }`: drawn in the hand |
| `turn` `look` `tilt` `nod` `headX` `headY` | head and eyes |
| `lean` `crouch` `squash` `bob` `air` | body. `air` lifts the shadow from the feet |
| `talk` | `S.speak(t)`: mouth shapes from the spoken words |
| `gait` | result of `walk(t, { from: [x, z], to: [x, z], t0, t1 })`: planted feet never slide |
| `bubble` `scarf` `sweat` `noLegs` `front` | extras |
| `background: true` | the checks ignore this person's face |

## Camera: keep it travelling
A still camera with cuts looks like slides. Give every shot a journey: over, past, into or away from something, with things close to the lens so the world rushes by.
- `travel(t, [[time, { eye, look, fov, roll, focus }], ...])` passes smoothly through every key without stopping. Start keys a little before the shot and end them a little after, so joined shots are already moving. `{ settle: 0 }` keeps full speed at both ends.
- `orbit([x, y, z], { angle, dist, height })` gives a view on a circle round a point, for use as a key.
- `join: 'dissolve'` or `join: 'whip'` on a shot blends it with the one before (`over`: seconds, `dir: [1, 0]`: direction of a whip). Without `join` it is a cut. The earlier shot keeps running underneath, so carry the movement across: leave a room backwards, arrive backwards.
- `near: true` in the returned camera tells the check that something is meant to come at the lens.
- `reel check` reports **movement**. Story films want 4 or more; it names the stillest shots.

## Ready-made shots: `S.shots`
Start from these, then adjust. `example.film.js` uses every one; draw it with `node tools/test/example.mjs <folder>` and look. Each camera move is `(t, start, end, {...})` and returns the camera: `return { ...S.shots.pullBack(t, 0, 3, { at: [0, 1.4, 0], from: [0.3, 1.7, 3], far: 52 }), focus: 14 }`.

| Move | Use it for |
|---|---|
| `fly({ through: [points], target })` | gliding through a room, along a street, low over the ground |
| `pullBack({ at, from, far })` | showing how tiny someone is |
| `pushIn({ at, from, close })` | arriving at one detail |
| `rushIn(t, start, hit, end, { at, from })` | charging at something and being thrown back |
| `around({ at, dist, turn })` | people talking or reacting, without a still camera |
| `follow(t, a, b, gait.pos)` | someone walking |
| `vertigo({ at })` | the moment someone understands |
| `hole(S)` then `hole.show(camera)` | looking through a hole, a pipe, a keyhole |
| `put(object, throwAt(since, { from, to }))` | something flies at the lens |
| `put(object, bounce(since, { from, to }))` | something small drops and rolls |

## Places, light, camera
`sets.landscape`, `room`, `street`, `sea`, `ship`, `clouds`, `controlRoom` (screens, desks, clock, windows), `switches` (a wall of controls), `space` (stars and planets), and `sets.group(S)` for your own. `S.add(group, geometry, colour, [x,y,z], outline)` adds an outlined mesh. `S.glow(colour)` for lights and screens. `S.many` for crowds and debris.
Places a brand uses again go in `brands/<slug>/sets/<name>.js` as `export default (S) => { ... return { places, props } }`. Any film of that brand loads them with `import place from '/brand/sets/<name>.js'`.
`S.crowd(60)` makes many different people as flat pictures: call `put` for each one every frame, then `done`. Add it to `particles` in the film's result so it clears between shots.
A shot returns its camera: `eye, look, fov, roll, focus` (metres or a point), `blur, shake, caption: false, captionY, smooth: false` (allow a deliberate whip). `S.post` holds `flash, dark, warm, sat, vig`. `S.big(html, k)` and `S.overlay` put text or drawings on top.

## Settings
`film.yaml` holds caption size, position and highlighted words, the field of view and the music level.

## Work in this order
1. Voice finished and approved. 2. `reel stills <project> 12.4` on the hardest shot. 3. All shots, one contact sheet per ten seconds. 4. `reel score`, `reel mix`. 5. `reel check`. 6. `reel render --draft`, watch it. 7. Final render. A stopped render continues where it was.

## Limits
- Characters are flat drawings that face the camera, so a camera cannot circle behind them. `S.at` names a missing word straight away.
- The renderer uses the graphics card through Chrome. Set `REEL_SOFTWARE=1` if frames come out black.

**Thumbnail.** Add `thumb: { t: 0, draw(t) { ... } }` next to `shots` in the film's result: same rules as a shot, no captions. `reel thumb <project>` writes it to `renders/thumbnail.png`.
