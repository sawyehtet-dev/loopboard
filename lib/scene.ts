// Pure board logic. No Node or DOM imports, so the page, the server and the CLI all share it.
// The board file is a normal Excalidraw scene. Elements Claude makes carry customData.by = "claude".

export type El = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  customData?: { by?: string; kind?: string; path?: string };
  [key: string]: any;
};

export type Scene = { type: "excalidraw"; version: 2; source: string; elements: El[]; appState: Record<string, unknown>; files: Record<string, unknown> };

export const emptyScene = (): Scene => ({
  type: "excalidraw",
  version: 2,
  source: "loopboard",
  elements: [],
  appState: { viewBackgroundColor: "#eef3f8" },
  files: {},
});

// Same element id on both sides: the higher version wins. A tie goes to `incoming`.
// Deletes travel as isDeleted = true, so they merge like any other change.
export function merge(base: readonly El[], incoming: readonly El[]): El[] {
  const out = new Map(base.map((e) => [e.id, e]));
  for (const e of incoming) {
    const cur = out.get(e.id);
    if (!cur || e.version >= cur.version) out.set(e.id, e);
  }
  return [...out.values()];
}

// ---------- building elements (CLI side) ----------

const FONT = 6; // Nunito: a clean font, so Claude's boxes look different from hand-drawn marks
const FONT_SIZE = 20;
const BOX_H = 64;
const rand = () => Math.floor(Math.random() * 2 ** 31);

function base(id: string, type: string, x: number, y: number, width: number, height: number, extra: Partial<El> = {}): El {
  return {
    id, type, x, y, width, height,
    angle: 0, strokeColor: "#17324d", backgroundColor: "transparent", fillStyle: "solid",
    strokeWidth: 2, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null,
    roundness: null, seed: rand(), version: 1, versionNonce: rand(), isDeleted: false,
    boundElements: [], updated: Date.now(), link: null, locked: false,
    customData: { by: "claude" },
    ...extra,
  };
}

// ponytail: text width is estimated, the page re-measures it when it loads the scene.
const textSize = (s: string, size = FONT_SIZE) => {
  const lines = s.split("\n");
  return { w: Math.max(...lines.map((l) => l.length)) * size * 0.58, h: lines.length * size * 1.25 };
};

function text(id: string, s: string, x: number, y: number, extra: Partial<El> = {}): El {
  const { w, h } = textSize(s, extra.fontSize ?? FONT_SIZE);
  return base(id, "text", x, y, w, h, {
    text: s, originalText: s, fontSize: FONT_SIZE, fontFamily: FONT, textAlign: "left",
    verticalAlign: "top", containerId: null, lineHeight: 1.25, autoResize: true, ...extra,
  });
}

export function bump(e: El, changes: Partial<El> = {}): El {
  Object.assign(e, changes, { version: e.version + 1, versionNonce: rand(), updated: Date.now() });
  return e;
}

export const labelId = (boxId: string) => `${boxId}.label`;

export function makeBox(id: string, label: string, x: number, y: number, path?: string): El[] {
  const { w, h } = textSize(label);
  const width = Math.max(160, Math.round(w + 48));
  const box = base(id, "rectangle", x, y, width, BOX_H, {
    backgroundColor: path ? "#cfe8ff" : "#e4ecf4",
    roundness: { type: 3 },
    boundElements: [{ type: "text", id: labelId(id) }],
    customData: { by: "claude", kind: "box", ...(path ? { path } : {}) },
  });
  const t = text(labelId(id), label, x + (width - w) / 2, y + (BOX_H - h) / 2, {
    textAlign: "center", verticalAlign: "middle", containerId: id,
  });
  return [box, t];
}

export function centerLabel(box: El, label: El) {
  const { w, h } = textSize(label.text);
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h };
}

export function makeNote(id: string, s: string, x: number, y: number): El {
  return text(id, s, x, y, { strokeColor: "#8a4b00", customData: { by: "claude", kind: "note" } });
}

const center = (e: El) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });

// Point on the edge of box `e`, on the line from its center toward point `p`, pushed out by `gap`.
function edge(e: El, p: { x: number; y: number }, gap = 8) {
  const c = center(e);
  const dx = p.x - c.x, dy = p.y - c.y;
  const len = Math.hypot(dx, dy) || 1;
  const s = Math.min(dx ? e.width / 2 / Math.abs(dx) : Infinity, dy ? e.height / 2 / Math.abs(dy) : Infinity);
  return { x: c.x + dx * s + (dx / len) * gap, y: c.y + dy * s + (dy / len) * gap };
}

// Straight arrow geometry between two boxes, or between a box and a loose end point.
export function arrowGeometry(from: El | { x: number; y: number }, to: El | { x: number; y: number }) {
  const isBox = (v: any): v is El => "width" in v;
  const fromC = isBox(from) ? center(from) : from;
  const toC = isBox(to) ? center(to) : to;
  const a = isBox(from) ? edge(from, toC) : from;
  const b = isBox(to) ? edge(to, fromC) : to;
  return { x: a.x, y: a.y, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y), points: [[0, 0], [b.x - a.x, b.y - a.y]] };
}

export function makeArrow(id: string, from: El, to: El): El {
  return base(id, "arrow", 0, 0, 0, 0, {
    ...arrowGeometry(from, to),
    roundness: { type: 2 }, startArrowhead: null, endArrowhead: "arrow", elbowed: false,
    lastCommittedPoint: null,
    startBinding: { elementId: from.id, focus: 0, gap: 8 },
    endBinding: { elementId: to.id, focus: 0, gap: 8 },
    customData: { by: "claude", kind: "link" },
  });
}

export function makeArrowLabel(arrow: El, s: string): El {
  const mid = { x: arrow.x + arrow.points[1][0] / 2, y: arrow.y + arrow.points[1][1] / 2 };
  const { w, h } = textSize(s, 16);
  return text(labelId(arrow.id), s, mid.x - w / 2, mid.y - h / 2, {
    fontSize: 16, textAlign: "center", verticalAlign: "middle", containerId: arrow.id,
  });
}

// ---------- reading the board (what Claude sees) ----------

const live = (els: readonly El[]) => els.filter((e) => !e.isDeleted);
const byClaude = (e: El) => e.customData?.by === "claude";

function bbox(e: El) {
  if (Array.isArray(e.points) && e.points.length) {
    const xs = e.points.map((p: number[]) => e.x + p[0]);
    const ys = e.points.map((p: number[]) => e.y + p[1]);
    return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  }
  return { x1: e.x, y1: e.y, x2: e.x + e.width, y2: e.y + e.height };
}

const inside = (p: { x: number; y: number }, b: ReturnType<typeof bbox>) => p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2;

export type Box = { id: string; label: string; x: number; y: number; width: number; height: number; path?: string; byClaude: boolean };
export type Mark = { kind: "circle" | "note" | "arrow" | "stroke" | "shape" | "removed"; text?: string; boxes: string[]; id: string };
export type Summary = {
  boxes: Box[];
  links: { id: string; from: string; to: string; label?: string; byClaude: boolean }[];
  notes: { id: string; text: string; near?: string }[];
  marks: Mark[];
};

// Turns raw Excalidraw elements into boxes, links, Claude's notes and the user's marks.
export function summarize(all: readonly El[]): Summary {
  const els = live(all);
  const byId = new Map(els.map((e) => [e.id, e]));
  const labelOf = (e: El) => {
    const t = (e.boundElements ?? []).map((b: any) => byId.get(b.id)).find((t: El | undefined) => t?.type === "text");
    return t?.text as string | undefined;
  };
  // A box is any rectangle, diamond or ellipse with a label inside, or any shape Claude made as a box.
  const isBox = (e: El) => e.customData?.kind === "box" || (["rectangle", "diamond", "ellipse"].includes(e.type) && labelOf(e) !== undefined);
  const boxEls = els.filter(isBox);
  const boxes: Box[] = boxEls.map((e) => ({
    id: e.id, label: labelOf(e) ?? "", x: Math.round(e.x), y: Math.round(e.y),
    width: Math.round(e.width), height: Math.round(e.height), path: e.customData?.path, byClaude: byClaude(e),
  }));
  const nearest = (p: { x: number; y: number }, max = Infinity) => {
    let best: El | undefined, bestD = max;
    for (const b of boxEls) {
      const d = Math.hypot(center(b).x - p.x, center(b).y - p.y);
      if (d < bestD) { best = b; bestD = d; }
    }
    return best?.id;
  };
  const ends = (e: El) => {
    const pts = e.points as number[][];
    const p0 = { x: e.x + pts[0][0], y: e.y + pts[0][1] };
    const p1 = { x: e.x + pts[pts.length - 1][0], y: e.y + pts[pts.length - 1][1] };
    return [e.startBinding?.elementId ?? nearest(p0, 120) ?? "(empty space)", e.endBinding?.elementId ?? nearest(p1, 120) ?? "(empty space)"];
  };

  const links: Summary["links"] = [];
  const notes: Summary["notes"] = [];
  const marks: Mark[] = [];
  for (const e of els) {
    if (isBox(e)) {
      if (!byClaude(e)) marks.push({ kind: "shape", id: e.id, text: labelOf(e), boxes: [e.id] });
      continue;
    }
    if (e.type === "text" && e.containerId) continue; // a label, shown with its box or arrow
    if (e.type === "arrow") {
      const [from, to] = ends(e);
      const label = labelOf(e);
      links.push({ id: e.id, from, to, label, byClaude: byClaude(e) });
      if (!byClaude(e)) marks.push({ kind: "arrow", id: e.id, text: label, boxes: [from, to] });
      continue;
    }
    if (e.type === "text") {
      const near = nearest(center(e));
      if (byClaude(e)) notes.push({ id: e.id, text: e.text, near });
      else marks.push({ kind: "note", id: e.id, text: e.text, boxes: near ? [near] : [] });
      continue;
    }
    if (byClaude(e)) continue;
    // A user ellipse, freehand loop or plain shape: which box centers does it enclose?
    const b = bbox(e);
    const enclosed = boxEls.filter((x) => inside(center(x), b)).map((x) => x.id);
    if (enclosed.length && ["ellipse", "freedraw", "rectangle", "diamond", "line"].includes(e.type)) {
      marks.push({ kind: "circle", id: e.id, boxes: enclosed });
    } else {
      const near = nearest(center(e));
      marks.push({ kind: "stroke", id: e.id, text: e.type, boxes: near ? [near] : [] });
    }
  }
  // Boxes Claude drew that the user deleted on the page.
  for (const e of all) {
    if (e.isDeleted && byClaude(e) && e.customData?.kind === "box") marks.push({ kind: "removed", id: e.id, boxes: [e.id] });
  }
  return { boxes, links, notes, marks };
}

export function formatSummary(s: Summary): string {
  const out: string[] = [];
  const q = (t?: string) => JSON.stringify(t ?? "");
  out.push(`Boxes (${s.boxes.length}):`);
  for (const b of s.boxes) {
    out.push(`  ${b.id}  ${q(b.label)}  at (${b.x}, ${b.y})  ${b.width}x${b.height}${b.path ? `  path=${b.path}` : ""}${b.byClaude ? "" : "  [drawn by you]"}`);
  }
  out.push(`Links (${s.links.length}):`);
  for (const l of s.links) out.push(`  ${l.from} -> ${l.to}${l.label ? `  ${q(l.label)}` : ""}${l.byClaude ? "" : "  [drawn by you]"}`);
  out.push(`Claude's notes (${s.notes.length}):`);
  for (const n of s.notes) out.push(`  ${n.id}  ${q(n.text)}${n.near ? `  near ${n.near}` : ""}`);
  out.push(`Your marks (${s.marks.length}):`);
  for (const m of s.marks) {
    const at = m.boxes.join(", ");
    if (m.kind === "circle") out.push(`  CIRCLE around ${at}  (id ${m.id})`);
    else if (m.kind === "note") out.push(`  NOTE ${q(m.text)}${at ? ` near ${at}` : ""}  (id ${m.id})`);
    else if (m.kind === "arrow") out.push(`  ARROW ${m.boxes[0]} -> ${m.boxes[1]}${m.text ? `  ${q(m.text)}` : ""}  (id ${m.id})`);
    else if (m.kind === "shape") out.push(`  NEW BOX ${q(m.text)}  (id ${m.id})`);
    else if (m.kind === "removed") out.push(`  REMOVED box ${at}`);
    else out.push(`  ${m.text} stroke${at ? ` near ${at}` : ""}  (id ${m.id})`);
  }
  return out.join("\n");
}

// One line per changed element, for --dry-run and for the save report.
export function diff(before: readonly El[], after: readonly El[]): string[] {
  const old = new Map(before.map((e) => [e.id, e]));
  const desc = (e: El) => `${e.customData?.kind ?? e.type} ${e.id}${e.text ? ` ${JSON.stringify(e.text)}` : ""}`;
  const lines: string[] = [];
  for (const e of after) {
    const o = old.get(e.id);
    if (!o) { lines.push(`+ add ${desc(e)} at (${Math.round(e.x)}, ${Math.round(e.y)})${e.customData?.path ? ` path=${e.customData.path}` : ""}`); continue; }
    if (o.version === e.version) continue;
    if (e.isDeleted && !o.isDeleted) { lines.push(`- remove ${desc(o)}`); continue; }
    const changed = ["x", "y", "width", "height", "text", "points"]
      .filter((k) => JSON.stringify(o[k]) !== JSON.stringify(e[k]))
      .map((k) => (k === "points" ? "points" : `${k}: ${JSON.stringify(typeof o[k] === "number" ? Math.round(o[k]) : o[k])} -> ${JSON.stringify(typeof e[k] === "number" ? Math.round(e[k]) : e[k])}`));
    if (o.customData?.path !== e.customData?.path) changed.push(`path: ${o.customData?.path ?? "none"} -> ${e.customData?.path}`);
    lines.push(`~ change ${desc(o)}${changed.length ? `: ${changed.join(", ")}` : ""}`);
  }
  return lines;
}
