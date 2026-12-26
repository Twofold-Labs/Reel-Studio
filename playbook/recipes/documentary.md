# Recipe: documentary (type: documentary)

A long 16:9 video in chapters. The type file has the structure; this is how to work without spending more than needed.

1. **Outline first.** `story.yaml`: the question, three openings, the payoff, one source per fact, what is on screen per beat. Get the outline approved before writing the full script.
2. **One voice file.** `audio/vo.yaml` holds every line. Give each line its chapter: `{ch: 3, text: "..."}`. `reel voice` only remakes lines that changed.
3. **One chapter, one file:** `compositions/ch01.html`, `ch02.html`... Each is a complete HyperFrames composition for its part of the narration and starts at zero. `reel chapters <project>` prints when each one starts and how long it must be.
4. **Build one chapter, look at it, get a yes, then build the rest** from the same parts. Shared pieces (map, characters, captions) go in `assets/` once.
5. **Render:** `reel render <project>` renders every chapter, skips the ones that have not changed, joins them and adds `audio/mix.wav`. Redo one with `--ch=3`.
6. **Check:** `reel scan` on the finished file, and `reel sheet --count=60`. Look for empty openings at the start of chapters.

**Keep people watching:** a new question at the end of every chapter, a change of scene every 5 to 12 seconds, a map or number only when it answers something. Leave the last 8 seconds without talking so the end screen fits.
