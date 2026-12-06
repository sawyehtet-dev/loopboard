# Loopboard

A board that you and Claude Code both draw on.

You see a live Excalidraw board in your browser. Claude changes the same board with a small CLI. The board is a plain JSON file in your project (`.board/main.json`), so nothing is locked in an app.

- Claude draws boxes, links and notes. They show up on your screen right away, with no reload.
- You drag, draw and write on the board. It saves to the file, and Claude reads your changes.
- Your marks are instructions: a circle around a box, a note like "why?", or a new arrow.
- Each box can link to a file in the project. Click a box to see its path.

## Requirements

- Node 24 (the CLI runs TypeScript directly, with no build step)
- Tested on Fedora Linux with Chrome

## Install

```bash
git clone https://github.com/sawyehtet-dev/loopboard ~/.local/share/loopboard
cd ~/.local/share/loopboard && npm install
```

Add a `loopboard` command (`~/.local/bin` must be on your PATH):

```bash
printf '#!/bin/sh\nexec node "$HOME/.local/share/loopboard/bin/loopboard.ts" "$@"\n' > ~/.local/bin/loopboard && chmod +x ~/.local/bin/loopboard
```

Install the Claude Code skill, so Claude knows how to use the board:

```bash
mkdir -p ~/.claude/skills/loopboard && cp ~/.local/share/loopboard/skills/loopboard/SKILL.md ~/.claude/skills/loopboard/
```

## Use

In your project folder:

```bash
loopboard serve
```

Open http://127.0.0.1:4477. Then ask Claude Code: "draw a map of this project on the board". After you mark things up, say "look at the board".

## Commands

```
loopboard serve [--port 4477]              open the board page (live, saves to the file)
loopboard read [--json]                    print boxes, links, notes and your marks
loopboard add <id> <label> [--path file] [--x N --y N]
loopboard move <id> (--x N --y N | --dx N --dy N)
loopboard rename <id> <label>
loopboard path <id> <file>                 link a box to a file in the project
loopboard link <from> <to> [--label text]
loopboard note <text> [--near id | --x N --y N]
loopboard remove <id>
```

Every command that changes the board takes `--dry-run`: it shows the change and writes nothing.

## How it works

- The board file is a normal Excalidraw scene. Elements Claude makes are tagged `customData.by = "claude"`. Everything else counts as your mark.
- Every element has a version number. When the page and the CLI both change the board, the higher version wins for each element, so neither side overwrites the other.
- The page server watches the file and pushes changes to the browser over Vite's dev websocket.

Run the self-check with `npm run check`.

## Limits

- One browser tab at a time. A second tab does not see your saves from the first.
- New boxes go into a simple grid. Pass `--x/--y` for a real layout.
- `move` makes linked arrows straight again.

## License

MIT. The canvas is [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT), used as a package.
