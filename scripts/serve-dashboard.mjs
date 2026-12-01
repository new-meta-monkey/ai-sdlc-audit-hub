#!/usr/bin/env node
/**
 * Zero-Dependency Local Audit Hub Server + Multi-Project Config Studio API (v3.2).
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HUB_ROOT = path.resolve(__dirname, "..");
const DASH_DIR = path.join(HUB_ROOT, "dashboard");
const PROJECTS_DIR = path.join(HUB_ROOT, "projects");

const args = process.argv.slice(2);
const portIdx = args.indexOf("--port");
const PORT = portIdx !== -1 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 8080;

const MIME = { ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8", ".js": "application/javascript", ".css": "text/css" };
const sanitize = (s, fb = "project") => String(s || fb).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || fb;
const readJson = (p, fb = {}) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : fb);

function listProjectConfigs() {
  const out = {};
  if (!fs.existsSync(PROJECTS_DIR)) return out;
  for (const e of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const f = path.join(PROJECTS_DIR, e.name, "project-config.json");
    if (fs.existsSync(f)) { try { out[e.name] = JSON.parse(fs.readFileSync(f, "utf8")); } catch {} }
  }
  return out;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (url.pathname === "/api/config" && req.method === "GET") {
    const projects = listProjectConfigs();
    const firstKey = Object.keys(projects)[0] || "orders-platform";
    res.writeHead(200, { "Content-Type": MIME[".json"] });
    res.end(JSON.stringify({
      hubMode: true,
      org: readJson(path.join(HUB_ROOT, "org-config.json")),
      pricing: readJson(path.join(HUB_ROOT, "model-pricing.json")),
      phases: readJson(path.join(HUB_ROOT, "pipeline-phases.json")),
      projects,
      activeProject: projects[firstKey] || null
    }));
    return;
  }

  if (url.pathname === "/api/config" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      try {
        const payload = JSON.parse(body);
        const result = { ok: true };
        if (payload.org) {
          const cur = readJson(path.join(HUB_ROOT, "org-config.json"), { configVersion: 0 });
          payload.org.configVersion = Math.max(Number(cur.configVersion || 0), Number(payload.org.configVersion || 0)) + 1;
          payload.org.updatedAt = new Date().toISOString();
          fs.writeFileSync(path.join(HUB_ROOT, "org-config.json"), JSON.stringify(payload.org, null, 2) + "\n");
          result.orgVersion = payload.org.configVersion;
        }
        if (payload.project && payload.project.project) {
          const slug = sanitize(payload.project.project);
          payload.project.project = slug;
          const pDir = path.join(PROJECTS_DIR, slug);
          fs.mkdirSync(path.join(pDir, "contracts"), { recursive: true });
          const cfgFile = path.join(pDir, "project-config.json");
          const cur = readJson(cfgFile, { configVersion: 0 });
          payload.project.configVersion = Math.max(Number(cur.configVersion || 0), Number(payload.project.configVersion || 0)) + 1;
          payload.project.updatedAt = new Date().toISOString();
          fs.writeFileSync(cfgFile, JSON.stringify(payload.project, null, 2) + "\n");
          result.project = slug;
          result.projectVersion = payload.project.configVersion;
        }
        res.writeHead(200, { "Content-Type": MIME[".json"] });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { "Content-Type": MIME[".json"] });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === "/api/reaggregate" && req.method === "POST") {
    const proc = spawnSync(process.execPath, [
      path.join(__dirname, "aggregate-telemetry.mjs"),
      "--input", path.join(HUB_ROOT, "telemetry"),
      "--out", path.join(DASH_DIR, "data", "summary.json"),
      "--shards-dir", path.join(DASH_DIR, "data", "quarters")
    ], { encoding: "utf8" });
    res.writeHead(proc.status === 0 ? 200 : 500, { "Content-Type": MIME[".json"] });
    res.end(JSON.stringify({ ok: proc.status === 0, output: (proc.stdout || proc.stderr || "").trim() }));
    return;
  }

  const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
  const fp = path.resolve(DASH_DIR, rel);
  if (!fp.startsWith(DASH_DIR) || !fs.existsSync(fp)) { res.writeHead(404); res.end("Not found"); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(fp)] || "application/octet-stream" });
  fs.createReadStream(fp).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`AI-SDLC Audit Hub v3.2 Dashboard & Config Studio running at http://127.0.0.1:${PORT}`);
});
