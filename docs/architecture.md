# System Architecture

Meridian combines a **data plane** (the single request proxy every engineering team calls) and a **control plane** (the React dashboard where platform teams manage routing policies, circuit breakers, budgets, safety guardrails, trace audits, and model evaluations) inside one full-stack TypeScript application.

---

## 1. Architectural Principles

1. **Single Choke Point**: All 15 product teams send requests to one gateway endpoint (`POST /api/gateway/complete`) instead of holding vendor API keys or provider-specific SDKs.
2. **Defense Once, Not Fifteen Times**: Personal data stripping, credential blocking, budget caps, and trace recording run uniformly in the gateway pipeline before any upstream provider is contacted.
3. **Resilience by Default**: Every upstream call is bounded by a per-attempt timeout, bounded retries with backoff, a per-provider circuit breaker (`closed` / `open` / `half_open`), and an ordered fallback chain across approved providers.
4. **Config-Driven Model Switching**: Teams specify a **task** (`classification`, `extraction`, `summarization`, `customer_support`, `code_generation`) and **strategy** (`cost_optimized`, `balanced`, `quality_first`)—never a hardcoded model string. Promoting a new model updates gateway config atomically with zero team deployments.
5. **Auditability & Attribution**: Every call produces a unique Trace ID (`tr_<12 hex>`), pinned model version (`model@YYYY-MM`), exact input/output token counts, USD cost, safety outcome, and step-by-step latency spans.

---

## 2. Layered System Overview

```text
+-------------------------------------------------------------------------+
|                            15 Engineering Teams                         |
|  Support AI · Search · Billing · Fraud · Docs · Sales · Legal · +8 more |
+------------------------------------+------------------------------------+
                                     |
                                     |  HTTPS  POST /api/gateway/complete
                                     v
+-------------------------------------------------------------------------+
|                     Meridian Control & Data Plane                       |
|                            (Express · server.ts)                        |
|                                                                         |
|  +---------------------------+      +--------------------------------+  |
|  |   React SPA Control Plane |<---->|   REST Config & Audit API      |  |
|  |   (src/components/*)      | JSON |   (/api/state, /api/routing,   |  |
|  |   Vite + Tailwind v4      |      |    /api/teams, /api/safety,    |  |
|  +---------------------------+      |    /api/providers, /api/evals) |  |
|                                     +---------------+----------------+  |
|                                                     |                   |
|                                                     v                   |
|  +-------------------------------------------------------------------+  |
|  |                  Gateway Execution Engine (server/gateway.ts)     |  |
|  |                                                                   |  |
|  |  [1] Team Auth & Budget Gate  -->  [2] Central PII & Secret Guard |  |
|  |                                           (server/pii.ts)         |  |
|  |                                                  |                |  |
|  |  [3] Task & Cost Router  <-----------------------+                |  |
|  |          |                                                        |  |
|  |          v                                                        |  |
|  |  [4] Timeout + Retry + Circuit Breaker + Provider Fallback Loop   |  |
|  |          |                                                        |  |
|  |          v                                                        |  |
|  |  [5] Token Metering, Cost Chargeback, Alerting & Trace Commit     |  |
|  +------------------------------------+------------------------------+  |
|                                       |                                 |
|                                       v                                 |
|  +-------------------------------------------------------------------+  |
|  |                Persistent Store (server/store.ts)                 |  |
|  |            data/gateway-state.json (path-confined)                |  |
|  +-------------------------------------------------------------------+  |
+-------------------+-----------------------------------+-----------------+
                    |                                   |
        Live SDK    |                                   | Failover Pool
   (@google/genai)  v                                   v (Sandbox / Outage Test)
+------------------------------+      +-----------------------------------+
|        Google Gemini         |      |   External Approved Providers     |
|  - gemini-3.5-flash-lite     |      |   - Anthropic (Bedrock)           |
|  - gemini-helium             |      |   - OpenAI (Azure)                |
|  - gemini-4-hydrogen         |      |   - Mistral (Vertex) [deprecated] |
+------------------------------+      +-----------------------------------+
```

---

## 3. Component Responsibilities

### Frontend Layer (`src/`)

- **Shared Contract (`src/shared/types.ts`)**: Single source of truth for domain types (`ProviderConfig`, `ApprovedModel`, `RoutingRule`, `TeamBudget`, `BudgetAlert`, `SafetyRule`, `SafetyInspectionResult`, `TraceLog`, `TraceSpan`, `EvalRun`, `GatewayState`). Imported by both server and client so request/response shapes stay strictly type-checked.
- **API Client (`src/lib/api.ts`)**: Thin typed `fetch` wrapper mapping UI actions to `/api/*` endpoints with consistent JSON error extraction.
- **Shell (`src/App.tsx`)**: Owns top-level `GatewayState`, periodic refresh after mutations, responsive sidebar + mobile drawer, ephemeral toast feedback, and the global `TraceInspectorDrawer`.
- **Views (`src/components/*`)**: Each of the 7 sidebar sections corresponds to one operational concern, keeping the control plane crisp and single-elevation without nested card clutter.

### Backend Layer (`server.ts` & `server/`)

| Module | Responsibility |
| --- | --- |
| `server.ts` | Configures Express JSON parsing (`1mb` limit), input validation on every REST route, mounts Vite middleware in dev (`NODE_ENV !== 'production'`), and serves `dist/` in production. |
| `server/gateway.ts` | Orchestrates the 5-stage completion pipeline, circuit breaker transitions, candidate model ranking, cost computation, budget alert generation, trace logging (capped at latest 200 traces), and model evaluation suite (`runModelEvaluation`). |
| `server/gemini.ts` | Initializes and caches the server-side `GoogleGenAI` client (`httpOptions.headers['User-Agent'] = 'aistudio-build'`) and wraps `ai.interactions.create({ store: false })` inside a strict `Promise.race` timeout guard. |
| `server/pii.ts` | Runs central pattern scanning across emails, US SSNs, Luhn-verified credit cards, North American phone numbers, API/Bearer tokens, IPv4 addresses, and admin-defined regex rules. Masks matched values even when blocking so raw secrets never enter trace snapshots. |
| `server/store.ts` | Loads and persists `GatewayState` to `data/gateway-state.json`, verifies path confinement within `data/`, seeds realistic initial data for 15 teams / 4 providers / 7 models, and auto-transitions expired `open` circuit breakers into `half_open` on read. |

---

## 4. Trust Boundaries & Security Design

1. **Zero Client Secret Exposure**: `GEMINI_API_KEY` is read exclusively inside `server/gemini.ts` via `process.env`. The browser only receives a boolean flag (`geminiConfigured`) and never imports `@google/genai`.
2. **Stateless Upstream Calls**: `server/gemini.ts` passes `store: false` to `ai.interactions.create` so user prompts are not retained on the provider side.
3. **Central Pre-Dispatch Sanitization**: All safety rules run **before** candidate model invocation. When a rule with `action: "block"` triggers (e.g., `API Keys & Bearer Tokens`), the gateway immediately stops, masks the matched token in `sanitizedPromptPreview`, logs a `blocked_safety` trace, and makes **zero** upstream provider calls.
4. **Input & Regex Bounds**:
   - Prompt payloads are limited to `8,000` characters at the HTTP layer and `12,000` characters inside `inspectAndSanitizeText`.
   - Custom regex rules are restricted to `<= 120` characters and validated inside `try/catch` before saving.
   - Numeric config mutations (budget USD, threshold %, timeout ms, retries, circuit thresholds) are strictly range-checked in `server.ts`.
5. **Filesystem Confinement**: `ensureSafeStatePath()` in `server/store.ts` resolves `data/gateway-state.json` and verifies it strictly starts with `${DATA_DIR}${path.sep}`.

---

## 5. Live Execution vs. Failover Sandbox

To stay transparent and immediately testable without requiring paid third-party API keys for four vendors:

- **Google Gemini models** (`gemini-3.5-flash-lite`, `gemini-helium`, `gemini-4-hydrogen`) execute **live** against the Gemini Interactions API whenever `GEMINI_API_KEY` is configured and no outage/timeout fault is injected. If the Gemini API returns a real error (such as 403/429/timeout), that real error is recorded honestly in the trace span and propagated—never replaced with fabricated model text.
- **External third-party providers** (`anthropic-bedrock`, `openai-azure`, `mistral-vertex`) run through the exact same circuit-breaker, retry, cost-accounting, and trace-span engine using deterministic failover responses so you can simulate multi-vendor outages and watch traffic shift seamlessly across providers.
- Every `TraceLog` explicitly stamps `executionSource` as `live_gemini`, `simulated_fault_test`, `simulated_provider`, or `gateway_policy` so operators always know the origin of a response.

---

## 6. Persistence Model

Runtime state lives in a single JSON document (`data/gateway-state.json`):

```text
GatewayState
 ├── providers[]        # 4 provider configs + live circuit breaker state
 ├── models[]           # 7 catalog models with pricing, latency, version, approval status
 ├── routingRules[]     # 5 task routing rules (primary, fallback chain, strategy, timeout, retries)
 ├── teams[]            # 15 team ledgers (budget, spend, hardCap, alert threshold, token counts)
 ├── alerts[]           # Unacknowledged & acknowledged budget threshold/cap alerts
 ├── safetyRules[]      # 6 built-in + N custom regex safety rules
 ├── traces[]           # Rolling buffer of the 200 most recent TraceLog entries with spans
 ├── evalRuns[]         # Rolling buffer of the 40 most recent EvalRun benchmarks
 └── geminiConfigured   # Computed dynamically at read time from process.env.GEMINI_API_KEY
```

### Production Evolution Path

For high-throughput multi-instance enterprise deployment, the interfaces in `src/shared/types.ts` map directly onto production infrastructure without changing the team-facing contract:

| Current Implementation | Production Upgrade |
| --- | --- |
| `data/gateway-state.json` | **PostgreSQL** for teams, budgets, routing rules, catalog, alerts, and evals; **ClickHouse / BigQuery** for high-volume trace retention. |
| In-memory provider breaker state | **Redis** shared sliding-window counters so circuit breakers trip consistently across all gateway replicas. |
| Team ID lookup in request body | Signed team API keys verified via SHA-256 hash lookup (`gw_<team>_...`) plus mTLS / OIDC workload identity. |
| Synchronous `POST /api/gateway/complete` | Add SSE streaming passthrough (`Accept: text/event-stream`), async webhook logging, and per-team token-bucket rate limiting. |
| Built-in regex PII engine | Pair regex/Luhn checks with a low-latency NER classifier for unstructured names, addresses, and domain-specific entities. |
| Local `EVAL_SUITES` benchmarks | Versioned golden datasets stored in object storage, automated CI eval gates, and canary traffic splitting (e.g., 5% → 25% → 100%). |
