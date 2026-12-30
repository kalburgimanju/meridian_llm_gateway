# Meridian LLM Gateway Documentation

Meridian LLM Gateway is a unified full-stack control plane and gateway proxy that solves the multi-team LLM problem:

> *Fifteen teams call different LLM providers directly. Nobody knows what it costs, one provider outage takes everyone down, and switching models is a project.*

Every team calls a single endpoint (`POST /api/gateway/complete`), and Meridian handles authentication/budgets, centralized PII stripping, task-and-cost routing, timeouts, retries, circuit breakers, automatic failover, trace logging, and evaluated model switching in one place.

---

## Documentation Index

| Document | What It Covers |
| --- | --- |
| [architecture.md](./architecture.md) | High-level system design, layers, trust boundaries, persistence model, live vs. failover provider design, and production scaling path. |
| [diagrams.md](./diagrams.md) | Visual Mermaid diagrams for system context, request sequences, circuit breaker states, routing logic, PII guardrails, eval promotion, and UI hierarchy. |
| [how-it-works.md](./how-it-works.md) | File-by-file walkthrough of the server and frontend, mapping each of the 7 platform pillars to concrete code and end-to-end request scenarios. |
| [api-reference.md](./api-reference.md) | Complete REST API contract for every endpoint exposed by `server.ts`, including validation rules and `curl` examples. |

---

## The Seven Platform Pillars

| # | Requirement | Where It Lives |
| --- | --- | --- |
| 01 | **One LLM gateway** called by all 15 teams | `POST /api/gateway/complete` in `server.ts` → `executeGatewayCompletion()` in `server/gateway.ts` |
| 02 | **Routing by task and cost** with automatic fallback | `selectCandidateChain()` in `server/gateway.ts`, `src/components/RoutingView.tsx` |
| 03 | **Per-team token & cost tracking** with budgets and alerts | `maybeRecordBudgetAlert()` in `server/gateway.ts`, `src/components/TeamsView.tsx` |
| 04 | **Timeouts, retries, and circuit breakers** | `recordProviderFailure()`, `recordProviderSuccess()`, `callGeminiWithTimeout()` in `server/gateway.ts` & `server/gemini.ts` |
| 05 | **Centralized safety checks** (PII stripping & secret blocking) | `inspectAndSanitizeText()` in `server/pii.ts`, `src/components/SafetyView.tsx` |
| 06 | **Every call logged with model version & Trace ID** | `TraceLog` & `TraceSpan` pipeline in `server/gateway.ts`, `src/components/TracesView.tsx`, `src/components/TraceInspectorDrawer.tsx` |
| 07 | **Approved model catalog + eval-backed switching** | `runModelEvaluation()` in `server/gateway.ts`, `POST /api/evals/:id/promote` in `server.ts`, `src/components/ModelsView.tsx` |

---

## Repository Layout

```text
/
├── server.ts                          # Express entry point, REST API routes, Vite dev middleware / static prod serving
├── server/
│   ├── gateway.ts                     # Core 5-stage gateway pipeline, circuit breakers, cost ledger, eval runner
│   ├── gemini.ts                      # Server-side @google/genai Interactions API client with timeout enforcement
│   ├── pii.ts                         # Centralized PII & credential detector/redactor (email, SSN, Luhn CC, phone, secrets, IPv4, custom regex)
│   └── store.ts                       # Persistent JSON store (data/gateway-state.json) seeded with 15 teams, 4 providers, 7 models
├── data/
│   └── gateway-state.json             # Runtime state snapshot (auto-created on boot, confined to data/)
├── src/
│   ├── main.tsx                       # React root mount
│   ├── App.tsx                        # Workspace shell, sidebar nav, mobile drawer, toast notifications, Trace Inspector host
│   ├── index.css                      # Tailwind v4 tokens, typography, tabular numeral utilities
│   ├── shared/
│   │   └── types.ts                   # Shared TypeScript interfaces used identically by server and client
│   ├── lib/
│   │   ├── api.ts                     # Typed browser fetch wrapper for all /api/* endpoints
│   │   └── format.ts                  # Currency, micro-USD, token, latency, relative-time, and label formatters
│   └── components/
│       ├── OverviewView.tsx           # Executive architecture view, KPI strip, active alerts, 7-pillar index
│       ├── SandboxView.tsx            # Live request runner with PII presets, fault injection, and waterfall spans
│       ├── RoutingView.tsx            # Circuit breaker controls and editable task routing rules matrix
│       ├── TeamsView.tsx              # 15-team cost chart, budget alerts, sortable directory, inline budget editor drawer
│       ├── SafetyView.tsx             # Live PII redaction tester, central rule table, custom regex creator
│       ├── TracesView.tsx             # Searchable, filterable audit ledger of every gateway call
│       ├── TraceInspectorDrawer.tsx   # Slide-over waterfall viewer, sanitized snapshots, and cURL replay snippet
│       └── ModelsView.tsx             # Approved model allowlist, side-by-side eval runner, one-click promotion
├── docs/                              # Project architecture, diagrams, walkthroughs, and API docs
├── index.html                         # HTML shell & Google Fonts (Plus Jakarta Sans, Public Sans, IBM Plex Mono)
├── package.json                       # Scripts: dev (tsx server.ts), build (vite build), start (node server.ts), lint (tsc --noEmit)
└── vite.config.ts                     # Vite + React + Tailwind v4 configuration
```

---

## Running Locally

| Command | Purpose |
| --- | --- |
| `npm run dev` | Starts Express (`server.ts`) on port `3000` with Vite middleware in dev mode. |
| `npm run build` | Builds the React SPA into `dist/`. |
| `npm run start` | Runs `server.ts` serving the built static `dist/` bundle alongside `/api/*`. |
| `npm run lint` | Runs `tsc --noEmit` across the TypeScript codebase. |

### Environment Variables

| Variable | Required | Where Used | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For live Gemini calls | `server/gemini.ts` only | Server-side key for `@google/genai` Interactions API. Never exposed to the browser. |
| `PORT` | Optional | `server.ts` | HTTP port (defaults to `3000`). |
| `NODE_ENV` | Optional | `server.ts` | Uses Vite middleware when not `production`; serves `dist/` in `production`. |
