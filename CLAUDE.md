# reel-studio: operating manual for Claude

You produce many kinds of video (stories, explainers, map videos, brand ads, long documentaries) for many brands. Four separate choices per video: **type** (`types/`), **look** (`looks/`), **brand** (`brands/`), **engine** (picked from the look: HyperFrames for 2D and maps, `engines/3d` for characters and 3D).
**HyperFrames** is installed in `node_modules`, pinned, and brings its own skills. The 3D engine's guide is `engines/3d/README.md`.

**Ask -> record -> test the idea -> script -> voice -> user approves the voice -> propose -> user approves -> one test shot -> build -> check -> render -> deliver.** The voice comes first and the picture is timed to it. Voice, look, length, style, music and captions are **saved in the brand**: use them without asking, and change them for one video whenever the user wants something different.
**Picking up a video in a new session?** `reel status <project>` says the one thing to do next. `reel brand <slug>` shows the brand's settings.
The tooling enforces it: `render` refuses until `brief.yaml` is complete, `PROPOSAL.md` exists with `approved: true`, `story.yaml` passes, and the approved voice still matches the script. **Only set `approved=true` or run `voice-approve` after the user said yes.**

Run everything from the repo root: `node tools/reel.mjs help` (alias: `npm run reel -- <cmd>`).

## Precedence (important)
1. The user's current message → 2. **our `brief.yaml` + approved `PROPOSAL.md`** (what to make) → 3. `frame.md` (the look) → 4. HyperFrames skills (how to author it).
HyperFrames' router (`/hyperframes`) normally interviews the user; **in our projects it must not**: `BRIEF.md` (generated from our intake) is its no-repeat token ("if `BRIEF.md` exists, ask no brief questions").
Never ask the user a question that `questions.yaml` / `brief.yaml` already covers.

## 0. First time on a machine
`npm install` → `node tools/reel.mjs setup` (Chrome Headless Shell + HyperFrames core skills) → `node tools/reel.mjs doctor`. If Chrome is missing nothing can render; say so plainly instead of improvising.

## 1. Start a video (mandatory for every new video)
1. **Extract** what the user already said. Don't re-ask it. Brand unknown? Ask it first (`reel list`). New brand → §2. No idea yet? `reel ideas <brand>` lists scored ones.
2. `node tools/reel.mjs new <brand> <name> [--type=T] [--look=L] [--idea=N] [key=value …]` → `projects/<brand>/<name>/brief.yaml`, filled with the brand's saved settings plus what the user said. It prints the settings in use and `ask_the_user`.
3. **Ask only what is in `ask_the_user`** (normally just the idea), with `AskUserQuestion` or a short list. **Never ask about voice, look, length, music, captions or CTA when the brand has them saved.** Say in one line which settings you are using.
4. **One video can differ in anything.** "This one with a character" on a map channel: `reel answer <project> look=characters_3d` (or `type=story`). Changing type or look works out again everything the user did not choose for this video. Other examples: `audio.voice=bm_george audio.speed=0.95 duration=30`. Ids are in `questions.yaml`. Never change the brand for one video. The idea is a story with people but the brand usually makes something else? Set `type=story` too, not only the look.
5. **The user wants it always?** Save it: `reel brand <slug> key=value …`, or for one kind of video `reel brand <slug> --type=story key=value …`. Order used: this video → brand for this type → brand → the type's habit → our suggestion.
6. A new brand has nothing saved: `ask_the_user` then holds the brand questions once. Ask them (≤ 4 per round), and save the answers in the brand.
7. **Test the idea:** `reel story <project> --new`, fill in `story.yaml` (honest scores, three openings, the payoff line, a source per fact, what is on screen per beat), then `reel story <project>`. For a story, the opening shows a strange act without explaining it, someone doubts it, the reason comes in the second half, and it stops at the peak (`playbook/recipes/true-story.md`). Weak idea? Change it before writing a script.
8. **Narrated video:** write `audio/vo.yaml` (§6), run `reel voice`, send the audio to the user, and lock it with `reel voice-approve` after their yes. That is approval of this reading, not a question about which voice to use.

## 2. Brand: reuse or create
- Exists → read `brands/<slug>/brand.yaml` and **reuse it; don't re-research.**
- New → `node tools/reel.mjs new-brand <slug>`, then fill it from the brand's own site/socials: name, positioning, tagline, services/descriptor, beliefs, process, handle, URL; colours (theme-color meta, CSS variables, logo → `bg`, `surface`, `accent`, `text`, `muted`);
  `style.motion`, `style.visual_language`, `music.style`, `voice.tone`; its video settings with `reel brand <slug> key=value`. Keep it factual: never invent claims, clients, numbers or testimonials.
- Logo: list URLs under `assets:` and run `fetch-assets`. If blocked, ask the user to drop the file in `brands/<slug>/assets/` and set `logo:`. Fonts: Poppins ships in `shared/fonts/`; for another brand font add the `.ttf` there and point `fonts:` at it.

## 3. Assets: generate only when necessary, only with consent → `playbook/assets-policy.md`
Most reels need none (shapes, text, SVG, GSAP). Placeholder logo only if the user chose `generate` (`gen-asset`). **Never fabricate** photos, people, screenshots, client logos or statistics.

## 4. Proposal & approval (mandatory, before building)
Write `projects/<brand>/<name>/PROPOSAL.md` and show the same content in chat: **logline**, a **beat sheet** (`time | on screen | sound`), format/length/style/energy, audio plan (music source + mood, SFX, voiceover/voice/captions), assets plan, CTA.
Start from `playbook/recipes/<recipe>.md`. Ask "Approve, or change anything?". On yes: `node tools/reel.mjs answer <project> approved=true`. A material change later (idea, length, style, audio) → update brief.yaml + PROPOSAL.md and re-confirm.

## 5. Scaffold and hand over to HyperFrames
`node tools/reel.mjs scaffold projects/<brand>/<name>` creates the HyperFrames project (canvas incl. 4:5, vendored GSAP, `assets/brand/` tokens + fonts + logo, **`BRIEF.md`**, **`frame.md`**).
Then author the composition by following the HyperFrames skills (`/hyperframes` → the workflow named in `BRIEF.md`, `/hyperframes-core`, `/hyperframes-animation`…), **building exactly to PROPOSAL.md** and obeying `frame.md` + `playbook/engagement.md`.
Use the tested GSAP patterns in `playbook/engagement.md` (slam, camera path, loop-safe fade). After changing the brief or brand: `node tools/reel.mjs sync <project>`.
Worked examples: `projects/tidy-otter/example-map/` (map video) and `projects/tidy-otter/example-problem-solution/` (brand ad).
**Long documentaries:** scaffold makes one `compositions/chNN.html` per chapter, timed from the voice; `reel render` renders, skips unchanged chapters and joins them (`playbook/recipes/documentary.md`). Never copy an old episode's scripts.
**3D looks:** scaffold creates `film.js` + `film.yaml`; follow `engines/3d/README.md`, not the HyperFrames skills. Build the hardest shot first and look at it (`reel stills`) before the rest. Start from the ready-made moves in `S.shots` (all of them in use: `engines/3d/example.film.js`), keep the camera travelling, and reuse a brand's places from `brands/<slug>/sets/`. Reuse characters from `brand.yaml: characters`; draw new ones as data.

## 6. Audio → `playbook/audio.md`, `playbook/voice.md`
**Every voiceover must sound human: phrase-by-phrase lines with designed pauses and per-line pace (`pause`/`speed` in `audio/vo.yaml`), never one continuous read** (`playbook/voice.md`; applies to all brands). The voice comes from the brand; `reel new` has already put it in the brief. Pace: natural. No words-per-second target; if it sounds rushed or slow, change it.
Each line may also set `tone` (normal excited punch curious hushed serious deadpan worried), `breaths` and `ipa`. `reel voice` fails when a spoken word differs from the script: try fixes with `reel voice-try`. A recording works too (`recording: file.wav`).
3D films: `audio/score.yaml` → `reel score` (music moods and effects placed on spoken words) → `reel mix`.
Kokoro voiceover: `audio/vo.yaml` → `node tools/reel.mjs voice <project>` (real durations + word timestamps) → time scenes and captions from `audio/vo.json`. Music/SFX: HyperFrames `/media-use`, or offline `reel synth` with `audio/cues.json`. Cue every key visual beat. If a model/tool isn't installed, say so, use the offline path for drafts, and tell the user what to install. Never clone a real person's voice without confirmed consent.

## 7. Verify (all before the final render)
- `node tools/reel.mjs check <project>` → fix every ERROR/BLOCK; address or justify warnings. It runs `hyperframes lint` **and** our engagement lint on the composition's real GSAP timeline (hook, dead air, density, type size, CTA, audio, captions, brand tokens, seek-safety, canvas = brief).
- `node tools/reel.mjs validate <project>` (headless Chrome: catches runtime errors) and review frames with HyperFrames' snapshot/inspect tools (`/hyperframes-cli`); **look at them** at the hook, mid, payoff and CTA.
- 3D: `reel check` measures feet, camera, faces and captions. **Look at stills of every shot too**: a check cannot see an ugly or empty picture.
- Voiceover: re-run `voice` after any script edit and ask for approval again.
- After rendering: `reel scan <mp4>` and `reel sheet <mp4>`.

## 8. Render and deliver
`node tools/reel.mjs render <project>` (`--draft` for a fast preview, `--quality=delivery` for the final) → `projects/<brand>/<name>/renders/<name>.mp4`. Report: file path, what happens when (3 lines), audio sources used, anything placeholder, and 1-2 concrete variations to offer.
The Studio (`reel studio`) is **optional** and not needed to render; it starts a long-lived server, so stop it when done.

## 9. Learn
`reel log <project> tokens=… minutes=… verdict="…"`, later `views7=… lesson="…"` (at most three lessons). Read `reel results` before proposing new ideas.

**Shared tools:** when a second project needs a helper, move it into `tools/` with a test in `tools/test/`. Never copy a script between projects.

## Brand vs Content Mode

A brand defines the persistent visual and editorial identity. A project defines the content mode.

Supported content modes:
- short
- long

Do not create separate brands for long-form and short-form content of the same channel.

- Short and long content must **not** share identical pacing rules (see `playbook/content-modes.md`). Long ones are the `documentary` type.
- Brand logo colours may differ from the brand's video colours: use `colors`/`palette` for video and never recolour the logo.

## Conventions
- Never hardcode brand colours/fonts/names/URLs in compositions: use the CSS variables in `assets/brand/tokens.css`. Fonts only from `assets/brand/fonts/`.
- Compositions are seek-safe: paused GSAP timeline registered on `window.__timelines`, local GSAP, no randomness/timers/`onUpdate`/infinite repeats.
- `renders/`, `node_modules/` and generated audio are disposable; `brief.yaml`, `PROPOSAL.md`, `index.html`, `compositions/` are the source of truth.
- The generated `BRIEF.md`, `frame.md` and `assets/brand/*` come from `reel sync`: edit brand.yaml / brief.yaml, not the generated files.
