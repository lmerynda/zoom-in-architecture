---
name: zoom-architecture
description: Map a repository into the zoom-in-architecture viewer from Kiro Crew, and answer architecture questions from a published map (where a feature lives, what a part calls and what calls it). Use in the Architecture app's chats, or when asked to map, re-map or explain the architecture of a repository.
---

# zoom-in-architecture from Kiro Crew

This skill only connects Kiro Crew to zoom-in-architecture. How to map a repository is zoom-in-architecture's own **map-repo** skill, which lives in its checkout and is the one source of truth: read it there, every time, instead of working from memory.

## Settings

The Architecture page keeps two settings in `$KIROCREW_HOME/apps/zoom-architecture/data/config.json` (`~/.kiro/crew` when `KIROCREW_HOME` is unset):

- `checkout`: the zoom-in-architecture folder (it holds `spike/` and `skills/`). Below, `<zoom>` is this folder.
- `viewer_url`: the viewer service, such as `http://localhost:5181`. Below, `<viewer>`.

Read them first. When one you need is missing, tell the user to set it in the page's Settings and stop.

Check the viewer answers with `curl -s <viewer>/models/index.json` (a JSON list). When it does not, ask the user to press **Start viewer** on the Architecture page. Never start or stop it yourself: the page ties it to the app, and it stops with it.

## Mapping a repository

1. Say which repository and folder you will map, and its map name (the folder in kebab case, as map-repo says).
2. Read `<zoom>/skills/map-repo/SKILL.md` in full, then follow it. In it, `<zoom>` is the checkout above, and the viewer is `<viewer>`: pass `--to <viewer>` to `publish` and `pull`, or set `ZOOM_URL=<viewer>` for the commands.
3. The map lives with the project (`docs/architecture/map.json` unless it keeps one elsewhere). Commit it only under that project's own rules and only when the user asks.
4. Report as map-repo's step 8 says, and end with the map's page: `<viewer>/?model=<name>`. The Architecture page lists it on its next refresh.

Never run `publish --watch` from a chat: it does not end. Suggest the user run it in a terminal instead.

## A chat about one map

A chat opened from the Architecture page starts with a line `Map: <name>`. Load that map straight away, without asking:

- **The map** (nodes, their file globs, features, links with evidence): `node <zoom>/spike/scripts/zoom.mjs pull <name> --to <viewer>`. When the viewer does not answer, read `<zoom>/spike/imports/<name>/map.json`, the same file.
- **The model** (every node and file the viewer draws: `elements` with `parent`, `kind` and `metadata.path` for files; `relations` between them): `curl -s <viewer>/models/<name>.json`, or `<zoom>/spike/public/models/<name>.json`. Use it to say which files sit in a node and what references them.
- `pull` also names, on stderr, the commit the map was built from. When the user asks whether the map is current, compare it with the repository's `git log`.

Then answer in at most four bullets and wait.

## Answering architecture questions

- Use the map's words: node titles and feature names, then the files under them.
- Back each claim with the map's evidence (`file:line`) or the file paths the model lists. Read a cited line before you lean on it.
- When the repository is on this machine, `node <zoom>/spike/scripts/zoom.mjs why <repo> <map.json> <file>` shows where a file sits and who uses it, by node.
- Arrows between files come from the code only. The scanner is a pattern scanner, not a compiler: references by reflection, dependency injection by string or generated code can be missing. Say so when that may explain a gap, and never add a relation the map does not have.
- When the map is older than the code in question, say it and offer a re-map; do not re-map unasked.
