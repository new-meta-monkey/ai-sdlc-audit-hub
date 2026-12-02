# AI-SDLC Audit Hub v3.2

Central telemetry and config hub for the **Enterprise AI-SDLC Software Factory v3.2**. It consolidates every developer's governed runs into one verified, tamper-evident record and gives leadership a live view of delivery, cost and tool quality.

Companion repo: [ai-sdlc-plugin](https://github.com/new-meta-monkey/ai-sdlc-plugin) (control plane and dev runtime).

## What it does

- **30-minute consolidation** — a scheduled GitHub Action pulls each developer's telemetry from `sync/<project>/<dev>` branches, verifies every SHA-256 chain, and commits the rollup to `main`.
- **Tamper-evident ledger** — sealed `metrics.json` files per run, with a guard workflow that blocks deleting telemetry or editing sealed metrics without `[ADMIN-REPAIR]`.
- **7-tab executive dashboard** — Executive Overview (with a clickable Ticket Trace Drawer), Cost and ROI by model/skill/phase, Delivery Start to End, Tool Improvement Analytics, Agile Sprints and WIP, Standalone Skills, and Multi-Project Config Studio.
- **Config Studio** — onboard projects and change mid-run variables (delivery mode, governance profile, autonomy level, sprint length, hourly rate). Saving bumps `configVersion`; developers pull the new config automatically on their next `SessionStart`.
- **Quarterly sharding** — telemetry rolls up into `dashboard/data/quarters/<YYYY-QN>.json` so history stays fast to load.

## What's inside

- `.github/workflows/consolidate-sync.yml` — scheduled consolidation and GitHub Pages publish (Node 24 runtimes).
- `.github/workflows/pr-telemetry-guard.yml` — blocks telemetry deletion and sealed-metric edits.
- `org-config.json` — locked gates, blended hourly rate, privacy toggle.
- `model-pricing.json` — late-2026 Claude, Codex and Copilot token rates.
- `pipeline-phases.json` — schema-driven phase registry, including the optional `BACKEND_TESTING` phase.
- `projects/orders-platform/` — starter project config, shared `CONSTRAINTS.md`, `GLOSSARY.md`, `contracts/`, and a native agile store (`backlog.json`, `sprints.json`, `ticket-map.json`).
- `scripts/` — `verify-hub.mjs` (strict SHA-256 verification), `aggregate-telemetry.mjs` (multi-level rollup and quarterly shards), `serve-dashboard.mjs` (zero-dependency local server with Config Studio API).
- `dashboard/index.html` — the 7-tab dashboard.

## Setup (one time, about 10 minutes)

1. Clone this repo and replace the org placeholders (`new-meta-monkey` is already set) in `org-config.json`, `.github/CODEOWNERS` and `projects/orders-platform/project-config.json`. Rename the `orders-platform` folder to your project slug.
2. Verify schemas locally and push to `main` (cron schedules only run from the default branch):
   ```bash
   node scripts/verify-hub.mjs --strict true
   git push origin main
   ```
3. In GitHub repo settings:
   - **Settings, Actions, General, Workflow permissions:** enable **Read and write permissions**.
   - **Actions, Periodic Team Telemetry Consolidation:** run the workflow once manually to prime `dashboard/data/summary.json`.
   - **Settings, Pages (optional):** the dashboard runs locally by default and Pages publishing is off (the scheduled consolidation skips the Pages jobs until you opt in). To publish it, set **Source: GitHub Actions** here and add the repository variable `PAGES_ENABLED=true` (Settings, Secrets and variables, Actions, Variables); until then the scheduled consolidation skips the Pages jobs instead of failing on a disabled feature.
   - Protect `main` so developers push only to `sync/<project>/<dev>` branches.

## Running the dashboard locally

No GitHub Pages needed. Any manager or tech lead can run the full dashboard offline with zero dependencies:

```bash
git clone https://github.com/new-meta-monkey/ai-sdlc-audit-hub.git
cd ai-sdlc-audit-hub
git pull origin main
node scripts/serve-dashboard.mjs --port 8080
# Open http://127.0.0.1:8080
```

Click any row in Verified Governed Runs to open the Ticket Trace Drawer: parent ACs, gaps, dependencies, solution and impacted files, Mermaid flow, subtasks with PERT, mid-build prompt additions, and minimal phase traces.

## How telemetry flows

```text
Developer machine (Stop / SessionEnd hooks)
  -> detached sync-daemon push to sync/<project>/<dev>   (15-min debounce)
  -> consolidate-sync.yml every 30 minutes
  -> SHA-256 verification, rollup, quarterly shards
  -> main branch + GitHub Pages dashboard
```

## Weekly tool improvement ritual (15 minutes every Friday)

1. Open dashboard Tab 4 (Tool Improvement Analytics) or run `/ai-sdlc:retro`.
2. Inspect the top remediation causes and add one concrete rule to `projects/<project>/CONSTRAINTS.md`.
3. Inspect the warn-override heatmap: silence noisy rules or promote recurring manual fixes to auto-fix.
4. Check prompt cache hit ratio (target 65% or higher), spec-gap ratio and model misallocations.

## Docs

Full setup and usage details live in the plugin repo:

- [Master Setup and Orchestration Guide](https://github.com/new-meta-monkey/ai-sdlc-plugin/blob/main/docs/AI-SDLC_v3.2_Master_Setup___Orchestration_Guide.md)
- [Layer-by-Layer Setup and Usage Guide](https://github.com/new-meta-monkey/ai-sdlc-plugin/blob/main/docs/AI-SDLC-v3.2-Setup-and-Usage-Guide.md)

## Version

**v3.2.0**
