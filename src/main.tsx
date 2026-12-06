import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CaptureUpdateAction, Excalidraw, hashElementsVersion, restoreElements } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import "./style.css";
import { merge, type El } from "../lib/scene.ts";

type Loaded = { elements: readonly El[]; appState: Record<string, unknown>; file: string; projectDir: string };
type Picked = { id: string; label: string; path?: string };

const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const asEls = (x: readonly unknown[]) => x as unknown as El[];

function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [status, setStatus] = useState("Loading board");
  const [picked, setPicked] = useState<Picked | null>(null);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const lastKey = useRef(0); // version hash of what the file holds, so we only save real edits
  const pickedKey = useRef("");
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    fetch("/api/board")
      .then((r) => r.json())
      .then(({ scene, file, projectDir }) => {
        const elements = restoreElements(scene.elements, null, { repairBindings: true });
        lastKey.current = hashElementsVersion(elements);
        setLoaded({ elements: asEls(elements), appState: scene.appState ?? {}, file, projectDir });
        setStatus("Live");
      })
      .catch((e) => setStatus(`Could not load the board: ${e}`));
  }, []);

  // The file changed on disk (Claude ran the CLI): merge it in without a reload.
  useEffect(() => {
    const onUpdate = ({ elements }: { elements: El[] }) => {
      const a = api.current;
      if (!a) return;
      const local = asEls(a.getSceneElementsIncludingDeleted());
      const next = restoreElements(merge(local, elements) as never, local as never, { repairBindings: true });
      lastKey.current = hashElementsVersion(next);
      a.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.NEVER });
      setStatus(`Claude updated the board at ${clock()}`);
    };
    import.meta.hot?.on("board:update", onUpdate);
    return () => import.meta.hot?.off("board:update", onUpdate);
  }, []);

  const save = useCallback(async () => {
    const a = api.current;
    if (!a) return;
    const elements = a.getSceneElementsIncludingDeleted();
    const key = hashElementsVersion(elements);
    if (key === lastKey.current) return;
    lastKey.current = key;
    try {
      const r = await fetch("/api/board", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ elements }),
      });
      if (!r.ok) throw new Error(`${r.status}`);
      setStatus(`Saved your change at ${clock()}`);
    } catch (e) {
      lastKey.current = 0; // try again on the next edit
      setStatus(`Save failed (${e}). Is "loopboard serve" still running?`);
    }
  }, []);

  const onChange = useCallback(
    (elements: readonly unknown[], appState: AppState) => {
      // Show the file path of the selected box (clicking its label counts too).
      const ids = Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]);
      let p: Picked | null = null;
      if (ids.length === 1) {
        const byId = new Map(asEls(elements).map((e) => [e.id, e]));
        let e = byId.get(ids[0]);
        if (e?.type === "text" && e.containerId) e = byId.get(e.containerId);
        if (e && e.type !== "text") {
          const t = (e.boundElements ?? []).map((b: { id: string }) => byId.get(b.id)).find((x: El | undefined) => x?.type === "text");
          p = { id: e.id, label: t?.text ?? "", path: e.customData?.path };
        }
      }
      const k = JSON.stringify(p);
      if (k !== pickedKey.current) {
        pickedKey.current = k;
        setPicked(p);
      }
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(save, 300);
    },
    [save],
  );

  return (
    <div className="shell">
      <header className="bar">
        <strong className="name">Loopboard</strong>
        <span className="file" title={loaded?.file}>{loaded && loaded.file.replace(loaded.projectDir + "/", "")}</span>
        <span className="status">{status}</span>
        <span className="hint">Circle a box, write a note like "why?", or draw an arrow. Claude reads them.</span>
      </header>
      <main className="board">
        {loaded && (
          <Excalidraw
            excalidrawAPI={(a: ExcalidrawImperativeAPI) => (api.current = a)}
            initialData={{ elements: loaded.elements as never, appState: loaded.appState, scrollToContent: true }}
            onChange={onChange}
          />
        )}
        {picked && (
          <aside className="picked">
            <div className="picked-label">{picked.label || "(no label)"}</div>
            <div className="picked-row">id: {picked.id}</div>
            {picked.path ? (
              <div className="picked-row" title={`${loaded?.projectDir}/${picked.path}`}>
                file: <span className="path">{picked.path}</span>
              </div>
            ) : (
              <div className="picked-row muted">No file linked. Ask Claude: loopboard path {picked.id} &lt;file&gt;</div>
            )}
          </aside>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
