---
name: loopboard
description: Draw and read the shared Loopboard board (.board/main.json) that the user also edits in the browser. Use when the user says board, map, loopboard, "draw the project", "look at the board", "I circled", "I marked", "see my notes", or asks you to explain or build something they pointed at on the board.
---

# Loopboard

Loopboard is a board you and the user share. The user sees it in the browser and drags, draws and writes on it. You change it with the `loopboard` CLI. Both of you edit the same file: `.board/main.json` in the project folder. The page updates live when you write, and it saves the user's edits back to the file.

Goal: the board is a true, readable map of the project, and the user's marks on it are instructions to you.

## Running it

Run every command from the project root. The tool is installed in `~/.local/share/loopboard`. If the `loopboard` command is not found, run `node ~/.local/share/loopboard/bin/loopboard.ts` instead. It needs Node 24 (it runs TypeScript directly).

- `loopboard serve` starts the page at http://127.0.0.1:4477. It keeps running, so start it in the background. Skip this if the page is already up.
- `loopboard read` prints boxes, links, your notes and the user's marks. `--json` gives the same as JSON.
- `loopboard add <id> <label> --path <file>` adds a box. Leave out `--x/--y` to auto-place it.
- `loopboard move <id> --x N --y N` (or `--dx/--dy`), `rename <id> <label>`, `path <id> <file>`
- `loopboard link <from> <to> --label <text>`, `note <text> --near <id>`, `remove <id>`
- Add `--dry-run` to any change to see it first. Nothing is written.

## Always read first

Run `loopboard read` before every change, and again after the user says they changed something. The user may have moved, renamed, deleted or drawn things since your last look. Use the positions and ids from that read, not from memory.

## Reading the user's marks

`read` lists anything you did not draw under "Your marks". Treat each one as a request:

- `CIRCLE around <box>`: the user wants you to focus here. Explain it, or ask what they want if it is not clear.
- `NOTE "why?" near <box>`: answer the note about that box. A note like "split this" or "remove" is a task.
- `ARROW a -> b`: the user wants a link between those parts. Ask or explain how a should use b, then build it if they agree.
- `NEW BOX "label"`: the user added a part. Ask what it is for, or plan it.
- `REMOVED box <id>`: the user deleted your box. Do not draw it again unless they ask.
- Strokes near a box: a vague mark. Mention it and ask.

Answer in chat, and point at boxes by id. When you handle a mark, say which one. Do not delete the user's marks. They clear them on the page.

## Drawing a project map

1. Read the code first. Pick 5 to 12 parts that matter (screens, services, stores, key modules). Use short ids like `api`, `auth`, `db`.
2. Add one box per part, each with `--path` to its main file or folder (relative to the project root).
3. Link the boxes the way data or calls flow, and give each link a short `--label` like "reads" or "calls".
4. Add a `note` only for something the user must know.
5. Run `loopboard read` and check the result. Tell the user the map is up and what to look at.

For a big change (more than about 5 commands), dry-run the first one, then run the rest.

## Gotchas

- Ids are permanent. A removed id can be added again later, but pick clear ids from the start.
- Box size grows with the label. Keep labels to about 3 words. Put detail in a note.
- `move` makes linked arrows straight again. Arrows the user curved by hand lose their curve.
- The user's own boxes have random ids (like `kD3x...`). Use the id that `read` prints.
- If the page shows "Save failed", the `serve` process stopped. Start it again.
