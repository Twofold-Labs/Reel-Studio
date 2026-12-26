# AGENTS.md

This repo's instructions for every coding agent live in **[CLAUDE.md](./CLAUDE.md)**. Read it first.

Short version: `node tools/reel.mjs new <brand> <name>` fills in the brand's saved settings and says what is left to ask; `node tools/reel.mjs status <project>` always gives the next step. Get the beat sheet approved (`PROPOSAL.md` + `approved=true`), scaffold, build with the HyperFrames skills while obeying `frame.md` and `playbook/`, run `node tools/reel.mjs check`, then render. Never ask the user about something the brand has saved; never fabricate assets.
