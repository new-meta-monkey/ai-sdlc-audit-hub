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

  console.log(`Hub v3.2 verification: ${projectCount} projects, ${okLedgers}/${ledgers.length} SHA-256 chains valid. Errors: ${errors.length}`);
  if (errors.length > 0) {
    errors.forEach((e) => console.error(` - ${e}`));
    if (strict) process.exit(1);
  }
}

main();
