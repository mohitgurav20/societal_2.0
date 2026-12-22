# LifeLine AI — Agentic Emergency Blood, ICU Bed & Oxygen Finder

**Group 17 · 1BSOP308 Societal Project · Dept. of CSE, BMSIT&M**

LifeLine AI replaces sequential, stressful manual phone calls during medical emergencies with four cooperating AI agents coordinated by an Orchestrator:

1. **Voice Agent** — Extracts resource need (`icu_bed`, `blood`, `oxygen`), blood group, units, Bengaluru locality coordinates, and urgency from spoken or typed requests.
2. **Calling Agent** — Dials 20+ simulated hospitals, blood banks, and oxygen suppliers simultaneously in parallel with per-call timeouts, automatic busy-line retries, and full call transcripts.
3. **Ranking Agent** — Filters confirmed available facilities and ranks them using A* shortest travel-time routing over a North & Central Bengaluru arterial road graph.
4. **Coordination Agent** — Atomically holds the selected bed/units, simulates the family-to-facility call bridge and SMS notifications, and tracks transfer stages through closure.

## Project Structure

```text
societal_2.0/
├── server/                 # Node.js + Express + TypeScript backend
│   ├── src/agents/         # Voice, Calling, Ranking, Coordination, Orchestrator
│   ├── src/data/           # 29 Bengaluru facilities & A* arterial road graph
│   ├── src/receivers/      # Stateful simulated receiver pool w/ ground truth
│   ├── src/routes/         # REST + SSE streaming API
│   ├── src/validation/     # 6-check automated validation suite + CLI
│   └── tests/              # node:test unit & integration tests
└── web/                    # React 19 + Vite + Tailwind v4 command center UI
    └── src/components/     # Interactive A* RouteMap & dashboards
```

## Quick Start

```bash
npm install
npm test
npm run validate
npm run build
```

Run in development (two terminals):

```bash
# Terminal 1: Backend API + SSE server on http://localhost:3001
npm run dev

# Terminal 2: Frontend UI on http://localhost:5173
npm run dev:web
```

Or serve the built frontend directly from the backend:

```bash
npm run build
npm start
```
