# How the Entire Project Works

This walkthrough explains how every piece of the codebase connects at runtime—from server boot to a live request flowing through the gateway, failing over during an outage, stripping sensitive data, charging a team budget, and promoting a new model.

---

## 1. Boot & Runtime Architecture

When you run `npm run dev` (or `npm run start`), Node executes `server.ts`:

1. `dotenv/config` loads environment variables (including `GEMINI_API_KEY` if present).
2. Express initializes JSON parsing (`express.json({ limit: '1mb' })`) and registers all `/api/*` control-plane and data-plane routes.
3. `server/store.ts` constructs the singleton `store`:
   - Attempts to load `data/gateway-state.json` (after verifying the resolved path stays inside `data/`).
   - If no valid file exists yet, generates the baseline seed via `buildSeedState()` (15 engineering teams, 4 providers, 7 models, 5 routing rules, 6 safety rules, 3 open budget alerts, 6 historical traces, and 1 sample eval run) and writes it to disk.
4. In development (`NODE_ENV !== 'production'`), Express mounts Vite's middleware (`createViteServer({ server: { middlewareMode: true } })`) so both the React SPA and `/api/*` share port `3000`. In production, Express serves static assets from `dist/` and falls back to `dist/index.html` for SPA navigation.

---

## 2. Backend Module Walkthrough

### `server/store.ts` — Persistent State & Breaker Auto-Recovery

`GatewayStore` holds the in-memory `GatewayState` snapshot and flushes it to `data/gateway-state.json` on every `store.commit()`.

Each call to `store.getState()`:
- Refreshes `geminiConfigured` dynamically by checking `process.env.GEMINI_API_KEY`.
- Checks every provider whose `breakerState === 'open'` and `!provider.simulatedOutage`. If `cooldownSeconds` have elapsed since `openedAt`, it automatically transitions that provider to `half_open` so the next request acts as a single recovery probe.

### `server/pii.ts` — Centralized Safety Engine

Both the live gateway (`POST /api/gateway/complete`) and the interactive tester (`POST /api/safety/test`) call the exact same function: `inspectAndSanitizeText(input, rules)`.

Built-in detectors:
- `builtin_email`: Standard email pattern → `[EMAIL_REDACTED]`
- `builtin_ssn`: US `XXX-XX-XXXX` format → `[SSN_REDACTED]`
- `builtin_credit_card`: 13–19 digit sequences filtered through a real **Luhn checksum** (`isValidLuhn`) to avoid false positives on order IDs → `[CARD_REDACTED]`
- `builtin_phone`: North American phone patterns → `[PHONE_REDACTED]`
- `builtin_secret`: API keys & tokens (`sk-...`, `AIza...`, `ghp_...`, `Bearer ...`) → `[SECRET_REDACTED]` (default action: **`block`**)
- `builtin_ipv4`: IPv4 literals → `[IP_REDACTED]` (default action: **`audit`**)
- `custom_regex`: Admin-added patterns (max 120 chars, safely wrapped in `try/catch`)

When any rule matches with `action: 'block'`, `inspectAndSanitizeText` sets `blocked = true` **and** still replaces the matched secret with `rule.replacement` inside `sanitizedText` so raw credentials are never stored in trace previews.

### `server/gemini.ts` — Server-Side Gemini Client

- Lazily instantiates `GoogleGenAI` from `@google/genai` with `httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }`.
- Uses the Interactions API (`ai.interactions.create`) with `store: false` for stateless requests.
- Wraps every call in `Promise.race` against a `setTimeout` timer sized to the active routing rule's `timeoutMs`, throwing `GatewayTimeoutError` if the provider misses the SLA.
- Reads token usage metadata from the response when available, falling back to `Math.ceil(text.length / 4)` estimation when absent.

### `server/gateway.ts` — Core Execution & Evaluation Engine

Contains two main exports:

#### A. `executeGatewayCompletion(req)`
Executes a strict 5-stage pipeline and appends a `TraceSpan` for every step:

1. **Auth & Budget Gate (`auth_budget`)**
   - Looks up the calling team and active `RoutingRule` for the requested task.
   - Computes `budgetPct = (monthlySpendUsd / monthlyBudgetUsd) * 100`.
   - If `hardCapEnabled && budgetPct >= 100`, immediately commits a `blocked_budget` trace (`costUsd: 0`) and returns without invoking safety checks or upstream providers.
   - Marks the span `warning` if utilization is at or above `alertThresholdPercent` (default `80%`).

2. **Central PII & Secret Guard (`safety_pii`)**
   - Calls `inspectAndSanitizeText(req.prompt, state.safetyRules)`.
   - Increments `triggersMonth` on matched rules and `piiRedactionsMonth` on the calling team.
   - If `safety.blocked` is `true`, commits a `blocked_safety` trace with the masked preview and stops immediately before any provider call.

3. **Task & Cost Router (`routing`)**
   - Calls `selectCandidateChain(task, strategy)` to build an ordered array of non-deprecated models:
     - `cost_optimized`: Sorts ascending by `inputCostPer1M + outputCostPer1M`.
     - `quality_first`: Sorts descending by `qualityScore`.
     - `balanced`: Follows the rule's explicit `primaryModelId` followed by `fallbackModelIds`.
   - Appends any remaining `approved` models as a last-resort safety net so an empty fallback list never leaves traffic stranded.

4. **Resilient Execution Loop (`provider_call`, `retry`, `fallback`)**
   - Iterates through the candidate chain.
   - **Circuit breaker skip**: If `provider.breakerState === 'open'`, logs a `skipped` span immediately (`2ms`) and jumps straight to the next provider.
   - **Half-open probe**: Limits `attemptsAllowed` to `1` when probing recovery.
   - **Normal retries**: Allows up to `Math.min(2, rule.maxRetries + 1)` attempts with `120ms * attempt` backoff.
   - **Fault injection**: If `simulatePrimaryTimeout` is checked in the Sandbox (`i === 0`) or `provider.simulatedOutage` is `true`, throws a labeled injected fault error to test circuit tripping and failover honestly.
   - **Live vs. External provider**:
     - `executionMode === 'live_gemini'` calls `callGeminiWithTimeout()` against Google Gemini.
     - `executionMode === 'simulated_provider'` returns a clearly labeled failover sandbox response simulating Anthropic/OpenAI latency and token usage.
   - On failure, calls `recordProviderFailure(provider)` which increments `consecutiveFailures` and trips `breakerState` to `open` when the threshold is reached. On success, `recordProviderSuccess(provider, latencyMs)` closes the breaker and updates rolling error rate and latency averages.

5. **Metering, Alerts & Trace Commit (`logging`)**
   - Calculates `costUsd` to 6 decimal places using the **final** model's exact per-1M input/output pricing.
   - Updates the team's `monthlySpendUsd`, `inputTokensMonth`, `outputTokensMonth`, `requestsMonth`, and `failoversSavedMonth` (if `fallbackUsed`).
   - Runs `maybeRecordBudgetAlert(team)` to generate a deduplicated `warning` (at threshold) or `critical` (at 100%) `BudgetAlert`.
   - Prepends the full `TraceLog` (with `traceId`, `finalModelVersion`, `spans`, and sanitized previews) to `state.traces` (keeping the latest 200 entries) and commits to disk.

#### B. `runModelEvaluation({ task, baselineModelId, candidateModelId })`
- Runs the task's evaluation cases from `EVAL_SUITES`.
- When `GEMINI_API_KEY` is configured and the candidate is a `live_gemini` model, it invokes Gemini live for each prompt to capture real output snippets and latency measurements.
- Computes average quality, latency, blended cost per 1M tokens, and `projectedMonthlySavingsUsd` (assuming `280M` blended monthly task tokens across the 15 teams).
- Assigns a verdict:
  - `promote`: candidate quality is within 2 points of baseline and cost is `<=` baseline.
  - `review`: candidate quality is within 4 points of baseline.
  - `hold`: otherwise.
- When an admin clicks **Promote Model**, `POST /api/evals/:id/promote` atomically marks the candidate `approved`, switches `rule.primaryModelId`, pushes the old primary to `fallbackModelIds[0]`, and persists the config change so all 15 teams switch immediately.

---

## 3. Frontend Walkthrough (`src/`)

| View | Primary User Workflows |
| --- | --- |
| **Overview** (`OverviewView.tsx`) | Live architecture flow diagram reflecting real provider circuit states, org-wide KPI strip (spend vs budget, requests/tokens, availability/failovers saved, PII intercepted), one-click outage simulation button, active budget alert acknowledgements, and links to all 7 pillars. |
| **Gateway Sandbox** (`SandboxView.tsx`) | Pick any of the 15 teams, task, routing strategy, sample prompt preset, and optional primary-timeout injection. Calls `POST /api/gateway/complete` and renders the copyable Trace ID, exact model version, tokens, cost, response/error, PII diff, and proportional span waterfall. |
| **Routing & Resilience** (`RoutingView.tsx`) | Inspect and tune each provider's circuit breaker (`failureThreshold`, `cooldownSeconds`), trip/restore outages, manually close open breakers, and edit every task's strategy, primary model, fallback model, timeout, and retry count. |
| **Teams & Budgets** (`TeamsView.tsx`) | Top-8 spend-vs-budget horizontal bar chart with budget marker line, active alert strip, search & filter (`All`, `At Alert`, `Hard Cap`), sortable 15-team table, and slide-over budget policy editor (monthly budget, alert threshold slider, hard cap toggle). |
| **Safety & PII** (`SafetyView.tsx`) | Live redaction tester calling `POST /api/safety/test`, enable/disable toggles and action switches (`Redact`, `Block`, `Audit`) for every guardrail, and a form to create custom regex policies. |
| **Trace Logs** (`TracesView.tsx`) | Search by Trace ID, team, model version, or sanitized prompt; filter by outcome (`Direct`, `Failovers`, `Blocked / Failed`). Clicking any row opens `TraceInspectorDrawer`. |
| **Trace Inspector** (`TraceInspectorDrawer.tsx`) | Proportional waterfall timeline for every span, sanitized prompt/response snapshots, error details, copyable Trace ID, and ready-to-run `curl` replay snippet. |
| **Models & Evals** (`ModelsView.tsx`) | Trigger side-by-side evals, inspect per-case comparisons, promote winning models into production routing with one click, and manage allowlist status (`Approved`, `Candidate`, `Deprecated`). |

---

## 4. Concrete Scenario Walkthroughs

### Scenario A: Support Agent Pastes Customer PII
1. **Customer Support AI** sends a prompt containing an email, phone number, and SSN.
2. `server/pii.ts` strips all three into `[EMAIL_REDACTED]`, `[PHONE_REDACTED]`, and `[SSN_REDACTED]`.
3. Only the sanitized text reaches Google Gemini (`gemini-helium@2026-10`).
4. The response, redacted preview, token counts, cost, and Trace ID are committed in `data/gateway-state.json`.

### Scenario B: Developer Accidentally Pastes an API Key
1. **Developer Docs** sends a `curl` command containing `Bearer sk-live_...`.
2. `sec-token` (`action: 'block'`) matches immediately.
3. Gateway masks the token to `[SECRET_REDACTED]`, sets `outcome: 'blocked_safety'`, skips provider dispatch (`costUsd: 0`), and logs the event for audit.

### Scenario C: Upstream Provider Goes Down
1. Admin clicks **Simulate Anthropic (Bedrock) Outage** (or injects repeated primary timeouts in Sandbox).
2. The provider's circuit breaker transitions to `OPEN`.
3. Requests for `code_generation` skip Anthropic in `2ms`, route automatically to `gemini-helium`, increment `failoversSavedMonth`, and record `outcome: 'fallback_success'` in the trace ledger.
4. Once restored, the breaker returns to `CLOSED` (or transitions through `HALF-OPEN` after cooldown expiry).

### Scenario D: Switching All 15 Teams to a Cheaper Model
1. Open **Models & Evals**, select `code_generation`, pick `gemini-helium` against `claude-sonnet-4`, and click **Run Eval Suite**.
2. Inspect per-case quality, latency, and estimated monthly savings.
3. Click **Promote Model**. Meridian atomically updates `routingRules` and moves the old primary into the first fallback slot. Every subsequent call from all 15 teams uses the new model immediately.
