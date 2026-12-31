// Builds the three websites and runs them on this computer: node start.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const SITES = [["marketplace", 8080, "127.0.0.1"], ["southline", 8081, "localhost"], ["quickaxle", 8083, "localhost"]];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".hocon": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8" };

const built = spawnSync(process.execPath, [join(root, "build-all.mjs")], { encoding: "utf8", env: { ...process.env, NETLIFY: "" } });
if (built.status !== 0) {
  console.error(built.stdout, built.stderr);
  process.exit(1);
}

for (const [folder, port, host] of SITES) {
  const base = join(root, "dist", folder);
  createServer(async (request, response) => {
    let path = decodeURIComponent(new URL(request.url, "http://x").pathname);
    path = path.endsWith("/") ? `${path}index.html` : path;
    const file = normalize(join(base, path));
    if (!file.startsWith(base + sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      const headers = { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" };
      if (extname(file) === ".json") {
        headers["Access-Control-Allow-Origin"] = "*"; // Other websites' agents read these.
      }
      if (path === "/runtime/sandbox-worker.js") {
        headers["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
      }
      response.writeHead(200, headers).end(body);
    } catch {
      response.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end("Not found");
    }
  }).listen(port, "127.0.0.1", () => console.log(`${folder}: http://${host}:${port}/`));
}
