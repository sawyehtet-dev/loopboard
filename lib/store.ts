import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { emptyScene, type Scene } from "./scene.ts";

export const serialize = (s: Scene) => JSON.stringify(s, null, 2) + "\n";

export function readScene(file: string): Scene {
  if (!existsSync(file)) return emptyScene();
  const s = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(s.elements)) throw new Error(`${file} is not a board file (no "elements" array)`);
  return { ...emptyScene(), ...s };
}

// Write to a temp file, then rename, so the page never reads a half-written board.
export function writeScene(file: string, s: Scene): string {
  mkdirSync(dirname(file), { recursive: true });
  const text = serialize(s);
  const tmp = join(dirname(file), `.${basename(file)}.tmp`);
  writeFileSync(tmp, text);
  renameSync(tmp, file);
  return text;
}
