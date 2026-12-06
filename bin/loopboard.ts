#!/usr/bin/env node
// Loopboard CLI. Run it from your project folder. The board lives in .board/main.json.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  arrowGeometry, bump, centerLabel, diff, formatSummary, labelId, makeArrow, makeArrowLabel,
  makeBox, makeNote, summarize, type El,
} from "../lib/scene.ts";
import { readScene, writeScene } from "../lib/store.ts";

const HELP = `loopboard: a board that you and Claude Code both edit.

  loopboard serve [--port 4477]              open the board page (live, saves to the file)
  loopboard read [--json]                    print boxes, links, notes and the user's marks
  loopboard add <id> <label> [--path file] [--x N --y N]
  loopboard move <id> (--x N --y N | --dx N --dy N)
  loopboard rename <id> <label>
  loopboard path <id> <file>                 link a box to a file in the project
  loopboard link <from> <to> [--label text]
  loopboard note <text> [--near id | --x N --y N]
  loopboard remove <id>                      box (with its label and arrows), link or note

  Every command that changes the board takes --dry-run (show the change, write nothing).
  --file <path> picks another board file (default: .board/main.json).`;

const { values: opt, positionals: pos } = parseArgs({
  allowPositionals: true,
  options: {
    "dry-run": { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" },
    file: { type: "string" }, port: { type: "string" }, path: { type: "string" }, label: { type: "string" },
    near: { type: "string" }, x: { type: "string" }, y: { type: "string" }, dx: { type: "string" }, dy: { type: "string" },
  },
});

const fail = (msg: string): never => {
  console.error(`error: ${msg}`);
  process.exit(1);
};
const num = (name: "x" | "y" | "dx" | "dy") => {
  const v = opt[name];
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) fail(`--${name} must be a number, got "${v}"`);
  return n;
};
const need = (i: number, what: string) => pos[i] ?? fail(`missing ${what}. Run "loopboard --help".`);

const file = resolve(opt.file ?? ".board/main.json");
const [cmd] = pos;

if (!cmd || opt.help) {
  console.log(HELP);
  process.exit(0);
}

if (cmd === "serve") {
  const { serve } = await import("../lib/server.ts");
  await serve(file, Number(opt.port ?? 4477));
} else if (cmd === "read") {
  const s = summarize(readScene(file).elements);
  console.log(opt.json ? JSON.stringify(s, null, 2) : `Board: ${file}\n${formatSummary(s)}`);
} else {
  // Every change starts from a fresh read of the file, because the user may have moved things.
  const scene = readScene(file);
  const before = structuredClone(scene.elements);
  const els = scene.elements;
  const live = (id: string) => els.find((e) => e.id === id && !e.isDeleted);
  const get = (id: string) => live(id) ?? fail(`no element "${id}" on the board. Run "loopboard read" to see ids.`);
  const box = (id: string) => {
    const e = get(id);
    if (e.type === "text" || e.type === "arrow" || e.type === "line" || e.type === "freedraw") fail(`"${id}" is a ${e.type}, not a box`);
    return e;
  };
  const changedBoxes = new Set<string>();
  // Add an element. An id that was removed before is reused, with a higher version so merges keep it.
  const put = (e: El): El => {
    const old = els.find((x) => x.id === e.id);
    if (!old) return els.push(e), e;
    return Object.assign(old, e, { version: old.version + 1 });
  };

  if (cmd === "add") {
    const id = need(1, "<id>");
    const label = need(2, "<label>");
    if (!/^[\w.-]+$/.test(id)) fail(`id "${id}" may only use letters, numbers, "_", "-" and "."`);
    if (live(id) || live(labelId(id))) fail(`id "${id}" is already on the board`);
    let x = num("x"), y = num("y");
    if (x === undefined || y === undefined) ({ x, y } = freeSpot(els));
    makeBox(id, label, x, y, opt.path).forEach(put);
  } else if (cmd === "move") {
    const b = box(need(1, "<id>"));
    const [dx, dy, x, y] = [num("dx"), num("dy"), num("x"), num("y")];
    if (x === undefined && y === undefined && dx === undefined && dy === undefined) fail("give --x/--y or --dx/--dy");
    const nx = x ?? b.x + (dx ?? 0), ny = y ?? b.y + (dy ?? 0);
    moveWithLabel(b, nx - b.x, ny - b.y);
    changedBoxes.add(b.id);
  } else if (cmd === "rename") {
    const b = box(need(1, "<id>"));
    const label = need(2, "<label>");
    const t = boundText(b);
    if (t) {
      bump(t, { text: label, originalText: label });
      const width = Math.max(b.width, Math.round(centerLabel(b, t).width + 48));
      if (width !== b.width) { bump(b, { width }); changedBoxes.add(b.id); }
      bump(t, centerLabel(b, t));
    } else {
      // A shape with no label yet: give it one.
      const [, t2] = makeBox(b.id, label, b.x, b.y);
      Object.assign(t2, { containerId: b.id }, centerLabel(b, t2));
      put(t2);
      bump(b, { boundElements: [...(b.boundElements ?? []), { type: "text", id: t2.id }] });
    }
  } else if (cmd === "path") {
    const b = box(need(1, "<id>"));
    bump(b, { customData: { ...b.customData, path: need(2, "<file>") }, backgroundColor: "#cfe8ff" });
  } else if (cmd === "link") {
    const from = box(need(1, "<from>")), to = box(need(2, "<to>"));
    if (from === to) fail("a box cannot link to itself");
    const id = `${from.id}->${to.id}`;
    if (live(id)) fail(`${id} already exists`);
    const a = put(makeArrow(id, from, to));
    for (const b of [from, to]) bump(b, { boundElements: [...(b.boundElements ?? []), { type: "arrow", id }] });
    if (opt.label) a.boundElements = [{ type: "text", id: put(makeArrowLabel(a, opt.label)).id }];
  } else if (cmd === "note") {
    const textArg = need(1, "<text>");
    let x = num("x"), y = num("y");
    if (opt.near) {
      const b = box(opt.near);
      x = b.x; y = b.y + b.height + 16;
    } else if (x === undefined || y === undefined) ({ x, y } = freeSpot(els));
    let n = 1;
    while (els.some((e) => e.id === `note-${n}`)) n++;
    put(makeNote(`note-${n}`, textArg, x, y));
  } else if (cmd === "remove") {
    const e = get(need(1, "<id>"));
    const gone = new Set([e.id]);
    for (const b of e.boundElements ?? []) gone.add(b.id); // its label, and arrows bound to a box
    for (const id of [...gone]) for (const b of live(id)?.boundElements ?? []) if (b.type === "text") gone.add(b.id); // arrow labels
    for (const id of gone) {
      const x = live(id);
      if (x) bump(x, { isDeleted: true });
    }
    // Drop dangling references from the boxes an arrow pointed at.
    for (const x of els) {
      if (x.isDeleted || !x.boundElements?.some((b: { id: string }) => gone.has(b.id))) continue;
      bump(x, { boundElements: x.boundElements.filter((b: { id: string }) => !gone.has(b.id)) });
    }
  } else {
    fail(`unknown command "${cmd}". Run "loopboard --help".`);
  }

  rerouteArrows(changedBoxes);

  const lines = diff(before, els);
  if (!lines.length) {
    console.log("No change.");
  } else if (opt["dry-run"]) {
    console.log(`Dry run, nothing written. This would change ${file}:\n${lines.join("\n")}`);
  } else {
    writeScene(file, scene);
    console.log(`Saved ${file}:\n${lines.join("\n")}`);
  }

  function boundText(e: El) {
    const ref = (e.boundElements ?? []).find((b: { type: string }) => b.type === "text");
    return ref ? live(ref.id) : undefined;
  }

  function moveWithLabel(e: El, dx: number, dy: number) {
    bump(e, { x: e.x + dx, y: e.y + dy });
    const t = boundText(e);
    if (t) bump(t, { x: t.x + dx, y: t.y + dy });
  }

  // Arrows bound to a box that moved or grew: redraw them as straight lines between the boxes.
  function rerouteArrows(ids: Set<string>) {
    for (const a of els) {
      if (a.isDeleted || a.type !== "arrow") continue;
      const s = a.startBinding?.elementId, t = a.endBinding?.elementId;
      if (!ids.has(s) && !ids.has(t)) continue;
      const pts = a.points as number[][];
      const loose = (i: number) => ({ x: a.x + pts[i][0], y: a.y + pts[i][1] });
      const from = (s && live(s)) || loose(0);
      const to = (t && live(t)) || loose(pts.length - 1);
      bump(a, arrowGeometry(from, to));
      const label = boundText(a);
      if (label) bump(label, { x: a.x + a.points[1][0] / 2 - label.width / 2, y: a.y + a.points[1][1] / 2 - label.height / 2 });
    }
  }
}

// Next grid slot (4 columns) that does not overlap anything already on the board.
function freeSpot(els: El[]) {
  const taken = els.filter((e) => !e.isDeleted);
  const hits = (x: number, y: number) =>
    taken.some((e) => x < e.x + e.width + 40 && x + 240 > e.x && y < e.y + e.height + 40 && y + 100 > e.y);
  for (let i = 0; ; i++) {
    const x = 100 + (i % 4) * 280, y = 160 + Math.floor(i / 4) * 140; // start clear of the toolbar
    if (!hits(x, y)) return { x, y };
  }
}
