# Reel Studio

Make many kinds of video from a plain-English idea: true stories with moving characters, explainers, map videos, brand ads and long documentaries. Free, local, and built to be driven by [Claude Code](https://claude.com/claude-code) or by hand.

You describe the video. Your brand remembers its voice, look, length and music, so Reel Studio only asks what is new. It tests the idea, makes the voice first, builds the picture to fit it, checks the result by measuring it, and renders an MP4.

## Four choices per video

| Choice | Ready now | Lives in |
|---|---|---|
| **Type**: structure, pacing, rules | story, explainer, map-video, brand-ad, documentary | `types/` |
| **Look**: how it is drawn | flat_2d, maps, characters_3d, realistic_3d | `looks/` |
| **Brand**: colours, fonts, voice, characters, usual settings | your own, plus the made-up example Tidy Otter | `brands/` |
| **Engine**: picked from the look | [HyperFrames](https://www.npmjs.com/package/hyperframes) for 2D, our own [3D engine](./engines/3d/README.md) | `engines/` |

A new type, look or brand is one small file. The other three do not change.

## How it works

```
idea -> story check -> script -> voice -> you approve the voice -> one test shot -> draft -> checks -> you approve -> final
```

Nothing renders until the questions are answered, the plan is approved, and the voice you approved still matches the script. Silent videos skip the voice steps.

## Quick start

| Need | Why |
|---|---|
| Node.js 22+ | the `reel` command and both engines |
| ffmpeg and ffprobe on `PATH` | video and audio |
| Python 3 with `numpy` and `soundfile` | music, effects, the blank-frame scan |
| `kokoro-onnx` for Python *(optional)* | generated voice. You can also use your own recording |

```bash
npm install
node tools/reel.mjs setup     # downloads Chrome Headless Shell and the HyperFrames skills
node tools/reel.mjs doctor    # shows what is installed and what is missing
```

**Render an example to check your machine**

```bash
node tools/reel.mjs check  projects/tidy-otter/example-map
node tools/reel.mjs render projects/tidy-otter/example-map --draft
```

The MP4 appears in `projects/tidy-otter/example-map/renders/`. `example-problem-solution` is a second example, a flat brand ad. If something fails, run `doctor`: the usual cause is Chrome or ffmpeg missing.

## Make your own

**With Claude Code (recommended):** open this folder and describe the video, for example *"a 40-second true story about the man who sold the Eiffel Tower"*. Claude reads [CLAUDE.md](./CLAUDE.md) and runs every step with you.

**By hand:** `node tools/reel.mjs help` lists every command.

```bash
node tools/reel.mjs new-brand my-brand                      # once: then fill in brands/my-brand/brand.yaml
node tools/reel.mjs brand my-brand type=story look=characters_3d audio.voice=am_fenrir   # settings for every video
node tools/reel.mjs cast my-brand                            # 3D looks: draws a sheet of each character in brand.yaml
node tools/reel.mjs new my-brand my-video idea="..."        # starts with the brand's settings
node tools/reel.mjs status projects/my-brand/my-video       # any time: the next thing to do
node tools/reel.mjs story  projects/my-brand/my-video --new # score the idea, write three openings, list sources
# write audio/vo.yaml (playbook/voice.md), then:
node tools/reel.mjs voice  projects/my-brand/my-video       # speaks it and checks every word
node tools/reel.mjs voice-approve projects/my-brand/my-video
# write PROPOSAL.md, then:
node tools/reel.mjs answer projects/my-brand/my-video approved=true
node tools/reel.mjs scaffold projects/my-brand/my-video     # then build film.js (3D) or index.html (HyperFrames)
node tools/reel.mjs score  projects/my-brand/my-video       # music and effects timed to the words
node tools/reel.mjs mix    projects/my-brand/my-video
node tools/reel.mjs check  projects/my-brand/my-video
node tools/reel.mjs render projects/my-brand/my-video --draft
```

**Settings live in the brand, and any video can differ.** A map channel can make one video with a character:

```bash
node tools/reel.mjs brand  my-maps type=map-video look=maps audio.voice=af_heart      # every video
node tools/reel.mjs brand  my-maps --type=story look=characters_3d duration=50        # only its stories
node tools/reel.mjs new    my-maps lost-island --type=story audio.voice=bm_george     # only this video
node tools/reel.mjs answer projects/my-maps/lost-island duration=40                   # change your mind later
```

**Ideas:** `reel ideas my-brand` keeps a scored list; `reel new my-brand my-video --idea=3` starts one.

**Long videos:** the `documentary` type splits the picture into chapters. Each is checked and rendered on its own, and unchanged ones are kept ([recipe](./playbook/recipes/documentary.md)).

**Your own voice:** set `recording: my-voice.wav` in `audio/vo.yaml`. Word times, captions and checks work the same way.

## What the checks measure

| 2D | 3D | Finished file |
|---|---|---|
| hook, gaps, text size, text amount, safe zones, brand colours, sound | sliding feet, camera jerks, cut-off or covered faces, blocked camera, stalled shots, captions under app buttons | blank, frozen and flashing frames, length, loudness |

## Repo layout

```
CLAUDE.md                  operating manual for Claude Code (AGENTS.md points to it)
questions.yaml             the intake questions
types/  looks/             what kind of video, and how it is drawn
engines/3d/                the 3D engine: characters, places, ready-made shots, renderer; example.film.js shows them all
brands/<slug>/brand.yaml   one brand: colours, fonts, voice, characters, usual settings (ideas.yaml: its ideas)
projects/<brand>/<name>/   one video: brief.yaml, story.yaml, PROPOSAL.md, audio/, film.js or index.html, renders/
playbook/                  guides for voice, sound, engagement, formats, and recipes
shared/fonts/              fonts (all SIL OFL)
tools/                     the `reel` command, voice, sound, map borders, checks and tests
```

## Formats

| Key | Canvas | For |
|---|---|---|
| `reel_9x16` | 1080x1920 | Reels, Stories, Shorts |
| `feed_4x5` | 1080x1350 | Instagram feed |
| `square_1x1` | 1080x1080 | square posts |
| `web_720` | 1280x720 | muted website loops |
| `wide_16x9` | 1920x1080 | YouTube long-form |

Safe zones for each are in [playbook/formats.md](./playbook/formats.md).

## Your own brands and projects

`brands/<slug>/` and `projects/<brand>/<name>/` are **ignored by Git**, so your work is never published by accident. That also means Git does not back them up. Only `brands/_template/`, Tidy Otter and its `example-*` projects are public.

## Tests

```bash
npm test        # word matching, timing, captions, sound, story rules, brand settings, 3D engine and its checks (about 40 s)
```

## Known limits

- Kokoro cannot whisper, laugh or cry. Phrasing, pauses and small pitch changes make it better, not human. A recording is always better.
- 3D characters are drawings that face the camera. They cannot be filmed from behind.
- HyperFrames moves fast, so its version is pinned. Upgrade deliberately and re-run `check`.

## Licence and credits

MIT, see [LICENSE](./LICENSE). Tidy Otter is made up for the examples. [HyperFrames](https://www.npmjs.com/package/hyperframes) renders the 2D looks, [three.js](https://threejs.org) the 3D ones, [GSAP](https://gsap.com) animates (check its licence before commercial use), [Kokoro](https://github.com/hexgrad/kokoro) speaks. Map borders: [Natural Earth](https://www.naturalearthdata.com), public domain. Fonts: SIL Open Font License.
