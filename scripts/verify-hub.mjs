#!/usr/bin/env node
/**
 * Validates Audit Hub v3.2 configs (org-config, model-pricing, pipeline-phases, project-configs)
 * and verifies SHA-256 chain integrity of every audit.jsonl under telemetry/.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function verifyLedger(fp) {
  const lines = fs.readFileSync(fp, "utf8").trim().split("\n").filter(Boolean);
  let prev = "GENESIS";
  for (let i = 0; i < lines.length; i++) {
    let rec;
    try { rec = JSON.parse(lines[i]); } catch { return { valid: false, reason: `Malformed JSON line ${i + 1}`, entries: i }; }
    const { hash, ...payload } = rec;
    if (payload.prevHash !== prev) return { valid: false, reason: `Broken prevHash at seq ${payload.seq || i + 1}`, entries: i };
    if (sha256(JSON.stringify(payload)) !== hash) return { valid: false, reason: `Tampered SHA-256 hash at seq ${payload.seq || i + 1}`, entries: i };
    prev = hash;
  }
  return { valid: true, entries: lines.length };
}

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

function main() {
  const strict = process.argv.includes("true") || process.argv.includes("--strict");
  const errors = [];

  for (const rel of ["org-config.json", "model-pricing.json", "pipeline-phases.json"]) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) { errors.push(`Missing required Hub config: ${rel}`); continue; }
    try { JSON.parse(fs.readFileSync(full, "utf8")); } catch (err) { errors.push(`Invalid JSON in ${rel}: ${err.message}`); }
  }

  let projectCount = 0;
  const projDir = path.join(ROOT, "projects");
  if (fs.existsSync(projDir)) {
    for (const d of fs.readdirSync(projDir, { withFileTypes: true }).filter((x) => x.isDirectory())) {
      const cfg = path.join(projDir, d.name, "project-config.json");
      if (!fs.existsSync(cfg)) continue;
      try {
        const p = JSON.parse(fs.readFileSync(cfg, "utf8"));
        if (!p.project || !p.deliveryMode) errors.push(`Incomplete project-config.json in projects/${d.name}`);
        projectCount++;
      } catch (err) { errors.push(`Invalid JSON in projects/${d.name}/project-config.json: ${err.message}`); }
    }
  }

  const ledgers = walk(path.join(ROOT, "telemetry")).filter((f) => path.basename(f) === "audit.jsonl");
  let okLedgers = 0;
  for (const l of ledgers) {
    const res = verifyLedger(l);
    if (!res.valid) errors.push(`Chain failed (${path.relative(ROOT, l)}): ${res.reason}`);
    else okLedgers++;
  }

  // Corruption scans: control bytes (flattened escapes) + broken YAML block
  // scalars (orphan lines / tab indentation) across hub text files.
  const TEXT_EXT = new Set([".md", ".mjs", ".js", ".json", ".yml", ".yaml", ".html", ".txt"]);
  for (const f of walk(ROOT)) {
    const ext = path.extname(f).toLowerCase();
    if (!TEXT_EXT.has(ext)) continue;
    const buf = fs.readFileSync(f);
    let line = 1;
    for (let i = 0; i < buf.length; i++) {
      const b = buf[i];
      if (b === 0x0a) line++;
      else if (b < 0x20 && b !== 0x09 && b !== 0x0d) {
        errors.push(`Control byte 0x${b.toString(16).padStart(2, "0")} in ${path.relative(ROOT, f)} line ${line} (corrupted escape)`);
      }
    }
    if (ext === ".yml" || ext === ".yaml") {
      buf.toString("utf8").split("\n").forEach((l, idx) => {
        if (l.startsWith("\t")) {
          errors.push(`Tab indentation in ${path.relative(ROOT, f)} line ${idx + 1} (YAML forbids tabs for indentation)`);
        } else if (l.trim() && l[0] !== " " && l[0] !== "#" && !/^[A-Za-z0-9_-]+:/.test(l) && l.trim() !== "---" && l.trim() !== "...") {
          errors.push(`Orphan line at column 0 in ${path.relative(ROOT, f)} line ${idx + 1} (possible broken block scalar from a flattened \\n escape): "${l.trim().slice(0, 60)}"`);
        }
      });
    }
  }

  console.log(`Hub v3.2 verification: ${projectCount} projects, ${okLedgers}/${ledgers.length} SHA-256 chains valid. Errors: ${errors.length}`);
  if (errors.length > 0) {
    errors.forEach((e) => console.error(` - ${e}`));
    if (strict) process.exit(1);
  }
}

main();
