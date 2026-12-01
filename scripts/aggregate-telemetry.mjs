#!/usr/bin/env node
/**
 * AI-SDLC v3.2 Multi-Level Hub Aggregator:
 *  - Verifies SHA-256 chains
 *  - Preserves full ticketTrace (ACs, Gaps, Deps, Solution + impactedFiles, Mermaid, Subtasks, Mid-Build Additions, Phase Traces)
 *  - Aggregates Tool & Factory Improvement Analytics (remediationCauses, warnOverrides, specGapRatio, cacheHitRatio, modelMisallocation, subagentYield)
 *  - Supports dynamic custom phases & writes quarterly shards
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function verifyLedger(p) {
  if (!fs.existsSync(p)) return { valid: false, entries: 0 };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean);
  let prev = "GENESIS";
  for (const line of lines) {
    const rec = JSON.parse(line);
    const { hash, ...payload } = rec;
    if (payload.prevHash !== prev || sha256(JSON.stringify(payload)) !== hash) return { valid: false, entries: lines.length };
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

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) o[argv[i].slice(2)] = argv[++i];
  return o;
}

function mergeCostMap(target, source) {
  for (const [k, v] of Object.entries(source || {})) {
    if (!target[k]) target[k] = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, turns: 0 };
    target[k].inputTokens += Number(v.inputTokens || 0);
    target[k].outputTokens += Number(v.outputTokens || 0);
    target[k].cacheReadTokens += Number(v.cacheReadTokens || 0);
    target[k].cacheWriteTokens += Number(v.cacheWriteTokens || 0);
    target[k].costUsd = +(target[k].costUsd + Number(v.costUsd || 0)).toFixed(6);
    target[k].turns += Number(v.turns || 0);
  }
}

function quarterKey(iso) {
  const d = iso ? new Date(iso) : new Date();
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const inputDir = opts.input || "./telemetry";
  const outFile = opts.out || "./dashboard/data/summary.json";
  const shardsDir = opts["shards-dir"] || path.join(path.dirname(outFile), "quarters");
  const allFiles = walk(inputDir);

  const runs = [];
  const wipRuns = [];
  const adhocRuns = [];
  let tampered = 0;
  const costByModel = {};
  const costBySkill = {};
  const costByPhase = {};

  // Tool & Factory Improvement Rollups
  const remediationCauses = {};
  const warnOverrideHeatmap = {};
  const subagentYield = {};
  let modelMisallocations = 0;
  let totalGuidanceWaits = 0;
  let cacheHitSum = 0;
  let specGapSum = 0;

  for (const f of allFiles) {
    const base = path.basename(f);
    if (base === "metrics.json") {
      try {
        const m = JSON.parse(fs.readFileSync(f, "utf8"));
        const check = verifyLedger(path.join(path.dirname(f), "audit.jsonl"));
        if (!check.valid) tampered++;
        runs.push({ ...m, auditVerifiedOnHub: check.valid, auditEntryCount: check.entries });
        mergeCostMap(costByModel, m.economics?.byModel);
        mergeCostMap(costBySkill, m.economics?.bySkill);
        mergeCostMap(costByPhase, m.economics?.byPhase);

        const ins = m.toolInsights || {};
        for (const [cause, cnt] of Object.entries(ins.remediationCauses || {})) {
          remediationCauses[cause] = (remediationCauses[cause] || 0) + Number(cnt || 0);
        }
        for (const ov of ins.warnOverrides || []) {
          const rule = ov.rule || "policy-warn";
          warnOverrideHeatmap[rule] = (warnOverrideHeatmap[rule] || 0) + 1;
        }
        for (const [agent, st] of Object.entries(ins.subagentYield || {})) {
          if (!subagentYield[agent]) subagentYield[agent] = { invocations: 0, totalMs: 0 };
          subagentYield[agent].invocations += Number(st.invocations || 0);
          subagentYield[agent].totalMs += Number(st.totalMs || 0);
        }
        if (ins.modelMisallocationFlag) modelMisallocations++;
        totalGuidanceWaits += Number(ins.guidanceWaits || 0);
        cacheHitSum += Number(ins.cacheHitRatioPct || 0);
        specGapSum += Number(ins.specGapRatio || 0);
      } catch (err) {
        console.error(`Skipping invalid metrics file ${f}: ${err.message}`);
      }
    } else if (base === "state.json" && !fs.existsSync(path.join(path.dirname(f), "metrics.json"))) {
      try {
        const st = JSON.parse(fs.readFileSync(f, "utf8"));
        wipRuns.push({
          runId: st.runId,
          org: st.identity?.org,
          project: st.identity?.project,
          developer: st.identity?.developerHandle,
          developerHash: sha256(st.identity?.developerHandle || "dev").slice(0, 10),
          role: st.role || "engineering",
          sprintId: st.sprintId || null,
          autonomyLevel: st.autonomyLevel || "L2-autopilot",
          title: st.title,
          phase: st.phase,
          deliveryStartedAt: st.timeline?.deliveryStartedAt || st.createdAt,
          currentCostUsd: st.costs?.totalCostUsd || 0
        });
      } catch {}
    } else if (f.includes(`${path.sep}adhoc${path.sep}`) && base.endsWith(".json")) {
      try { adhocRuns.push(JSON.parse(fs.readFileSync(f, "utf8"))); } catch {}
    }
  }

  runs.sort((a, b) => new Date(b.timeline?.deliveryEndedAt || 0) - new Date(a.timeline?.deliveryEndedAt || 0));

  const totals = runs.reduce((a, r) => {
    a.runs += 1;
    a.lockedBaseHours += Number(r.estimation?.lockedBaseHours || 0);
    a.scopeDeltaHours += Number(r.estimation?.scopeDeltaHours || 0);
    a.adjustedBaseHours += Number(r.estimation?.adjustedBaseHours ?? r.estimation?.lockedBaseHours ?? 0);
    a.aiHours += Number(r.efficiency?.aiDeliveredHours || 0);
    a.humanHours += Number(r.efficiency?.humanReviewHours || 0);
    a.aiCostUsd += Number(r.economics?.totalAiCostUsd || 0);
    a.netValueUsd += Number(r.economics?.netValueDeliveredUsd || 0);
    a.snykFixed += Number(r.quality?.snyk?.fixedCount || 0);
    a.a11yFixed += Number(r.quality?.a11y?.fixedCount || 0);
    return a;
  }, { runs: 0, lockedBaseHours: 0, scopeDeltaHours: 0, adjustedBaseHours: 0, aiHours: 0, humanHours: 0, aiCostUsd: 0, netValueUsd: 0, snykFixed: 0, a11yFixed: 0 });

  const totalEffort = +(totals.aiHours + totals.humanHours).toFixed(2);
  const timeSaved = +(totals.adjustedBaseHours - totalEffort).toFixed(2);
  const capacityEffPct = totals.adjustedBaseHours > 0 ? +(((totals.adjustedBaseHours - totalEffort) / totals.adjustedBaseHours) * 100).toFixed(2) : 0;

  const summary = {
    schemaVersion: "3.2.0",
    generatedAt: new Date().toISOString(),
    totals: {
      runs: totals.runs,
      lockedBaseHours: +totals.lockedBaseHours.toFixed(2),
      scopeDeltaHours: +totals.scopeDeltaHours.toFixed(2),
      adjustedBaseHours: +totals.adjustedBaseHours.toFixed(2),
      aiHours: +totals.aiHours.toFixed(2),
      humanHours: +totals.humanHours.toFixed(2),
      totalEffortHours: totalEffort,
      timeSavedHours: timeSaved,
      capacityEfficiencyPct: capacityEffPct,
      aiCostUsd: +totals.aiCostUsd.toFixed(4),
      netValueUsd: +totals.netValueUsd.toFixed(2),
      snykFixed: totals.snykFixed,
      a11yFixed: totals.a11yFixed,
      wipCount: wipRuns.length,
      adhocCount: adhocRuns.length,
      tamperedRunsDetected: tampered
    },
    costs: { byModel: costByModel, bySkill: costBySkill, byPhase: costByPhase },
    toolInsights: {
      avgCacheHitRatioPct: runs.length ? +(cacheHitSum / runs.length).toFixed(1) : 0,
      avgSpecGapRatio: runs.length ? +(specGapSum / runs.length).toFixed(2) : 0,
      modelMisallocations,
      totalGuidanceWaits,
      remediationCauses,
      warnOverrideHeatmap,
      subagentYield
    },
    runs,
    wipRuns,
    adhocRuns
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(summary, null, 2) + "\n");

  const byQuarter = {};
  for (const r of runs) {
    const q = quarterKey(r.timeline?.deliveryEndedAt || r.timeline?.deliveryStartedAt);
    if (!byQuarter[q]) byQuarter[q] = [];
    byQuarter[q].push(r);
  }
  fs.mkdirSync(shardsDir, { recursive: true });
  const quarterIndex = [];
  for (const [q, qRuns] of Object.entries(byQuarter).sort()) {
    fs.writeFileSync(path.join(shardsDir, `${q}.json`), JSON.stringify({ quarter: q, count: qRuns.length, runs: qRuns }, null, 2) + "\n");
    quarterIndex.push({ quarter: q, count: qRuns.length, file: `quarters/${q}.json` });
  }
  fs.writeFileSync(path.join(shardsDir, "index.json"), JSON.stringify({ generatedAt: summary.generatedAt, quarters: quarterIndex }, null, 2) + "\n");

  console.log(`Aggregated ${runs.length} governed, ${wipRuns.length} WIP, ${adhocRuns.length} ad-hoc runs -> ${outFile} (${quarterIndex.length} shards, tampered: ${tampered})`);
  if (tampered > 0 && opts["strict-verify"] === "true") process.exit(1);
}

main();
