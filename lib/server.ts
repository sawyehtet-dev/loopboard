import { existsSync, readFileSync, watch } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { merge, type El } from "./scene.ts";
import { readScene, serialize, writeScene } from "./store.ts";

// Serves the board file to the page and pushes file changes to it over Vite's dev websocket.
function boardPlugin(file: string, projectDir: string): Plugin {
  let lastText = existsSync(file) ? readFileSync(file, "utf8") : "";
  return {
    name: "loopboard",
    configureServer(server) {
      if (!existsSync(file)) lastText = writeScene(file, readScene(file));

      server.middlewares.use("/api/board", (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (req.method === "GET") return send(200, { scene: readScene(file), file, projectDir });
        // JSON content type forces a CORS preflight, so other websites cannot write the board.
        if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return send(405, { error: "POST application/json only" });
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          let incoming: El[];
          try {
            incoming = JSON.parse(body).elements;
            if (!Array.isArray(incoming) || !incoming.every((e) => typeof e?.id === "string" && typeof e?.version === "number")) throw 0;
          } catch {
            return send(400, { error: "body must be {elements: [...]} with id and version on each element" });
          }
          // Merge, never overwrite: a change Claude made a moment ago survives the page's save.
          try {
            const disk = existsSync(file) ? readFileSync(file, "utf8") : "";
            const unseen = disk !== lastText; // Claude wrote since our last look and the page has not got it yet
            const scene = readScene(file);
            scene.elements = merge(scene.elements, incoming);
            const text = serialize(scene);
            lastText = text === disk ? disk : writeScene(file, scene);
            if (unseen) push(scene.elements);
            send(200, { ok: true });
          } catch (e) {
            // A broken file on disk (bad hand edit): keep it untouched and report.
            send(500, { error: String(e) });
          }
        });
      });

      const push = (elements: El[]) => {
        server.ws.send({ type: "custom", event: "board:update", data: { elements } });
        server.config.logger.info(`board changed on disk, sent to page (${elements.length} elements)`, { timestamp: true });
      };

      // fs.watch on the folder (not the file) also sees the rename that writeScene does.
      // ponytail: our own writes are skipped by text compare, so a second open tab misses them. Broadcast always if you need many tabs.
      let timer: NodeJS.Timeout | undefined;
      watch(dirname(file), (_event, name) => {
        if (name !== basename(file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!existsSync(file)) return;
          const text = readFileSync(file, "utf8");
          if (text === lastText) return;
          try {
            const scene = JSON.parse(text);
            lastText = text;
            push(scene.elements);
          } catch {
            // Half-edited by hand? Wait for the next save.
          }
        }, 40);
      });
    },
  };
}

export async function serve(file: string, port: number) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "info",
    publicDir: resolve(root, "node_modules/@excalidraw/excalidraw/dist/prod"), // its fonts/ folder, served at /fonts
    define: { "process.env.IS_PREACT": JSON.stringify("false") }, // Excalidraw needs this under Vite
    plugins: [react(), boardPlugin(file, process.cwd())],
    server: { port, strictPort: true, host: "127.0.0.1" },
  });
  await server.listen();
  console.log(`Loopboard: http://127.0.0.1:${port}/  board file: ${file}`);
}
