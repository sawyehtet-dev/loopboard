// Self-check: runs the real CLI on a temp board, then checks merge and mark reading. Run: npm run check
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { merge, summarize, type El } from "./lib/scene.ts";

const file = join(mkdtempSync(join(tmpdir(), "loopboard-")), ".board", "main.json");
const cli = (...args: string[]) => execFileSync(process.execPath, ["bin/loopboard.ts", ...args, "--file", file], { encoding: "utf8", stdio: "pipe" });
const board = () => JSON.parse(readFileSync(file, "utf8")).elements as El[];
const read = () => summarize(board());

// --dry-run writes nothing
assert.match(cli("add", "api", "API server", "--path", "src/api.ts", "--dry-run"), /Dry run.*\n\+ add box api/s);
assert.equal(existsSync(file), false);

cli("add", "api", "API server", "--path", "src/api.ts");
cli("add", "db", "Database", "--x", "400", "--y", "0");
cli("link", "api", "db", "--label", "reads");
let s = read();
assert.deepEqual(s.boxes.map((b) => b.id), ["api", "db"]);
assert.equal(s.boxes[0].path, "src/api.ts");
assert.deepEqual(s.links.map((l) => [l.from, l.to, l.label]), [["api", "db", "reads"]]);
assert.throws(() => cli("add", "api", "Again"), /already on the board/);

// move drags the label and re-points the arrow
const arrowBefore = board().find((e) => e.id === "api->db")!;
const yBefore = board().find((e) => e.id === "api")!.y;
cli("move", "api", "--dx", "0", "--dy", "200");
const els = board();
assert.equal(els.find((e) => e.id === "api")!.y, yBefore + 200);
assert.ok(els.find((e) => e.id === "api.label")!.y > yBefore + 200);
assert.notDeepEqual(els.find((e) => e.id === "api->db")!.points, arrowBefore.points);

cli("rename", "db", "Postgres");
assert.equal(read().boxes[1].label, "Postgres");

// remove takes the label and the arrow with it, and the id can be used again
cli("remove", "db");
s = read();
assert.deepEqual(s.boxes.map((b) => b.id), ["api"]);
assert.equal(s.links.length, 0);
cli("add", "db", "Database again");
assert.equal(read().boxes.length, 2);

// merge: higher version wins, a tie goes to the incoming side
const a = { id: "a", version: 2, x: 1 } as El, a3 = { id: "a", version: 3, x: 9 } as El;
assert.equal(merge([a3], [a])[0].x, 9);
assert.equal(merge([a], [a3])[0].x, 9);
assert.equal(merge([a], [{ ...a, x: 5 }])[0].x, 5);

// user marks: elements without customData.by = "claude"
const user = (e: Partial<El>) => ({ version: 1, isDeleted: false, width: 0, height: 0, x: 0, y: 0, ...e }) as El;
const api = board().find((e) => e.id === "api")!;
const db = board().find((e) => e.id === "db")!;
const marks = summarize([
  ...board(),
  user({ id: "c1", type: "ellipse", x: api.x - 20, y: api.y - 20, width: api.width + 40, height: api.height + 40 }),
  user({ id: "t1", type: "text", text: "why?", x: db.x, y: db.y + 80, width: 40, height: 25 }),
  user({ id: "ar", type: "arrow", x: db.x + 10, y: db.y + 10, points: [[0, 0], [api.x - db.x, api.y - db.y]] }),
]).marks;
assert.deepEqual(marks.map((m) => [m.kind, m.boxes.join()]), [["circle", "api"], ["note", "db"], ["arrow", "db,api"]]);

console.log("check passed");
