# REST API Reference

All endpoints are served by `server.ts` on the same origin as the React SPA (default `http://localhost:3000`). Request and response bodies use `application/json`.

Errors return an appropriate HTTP status (`400`, `404`, `500`) with:

```json
{
  "error": "Human-readable description of what failed."
}
```

---

## State & Reset

### `GET /api/state`
Returns the full `GatewayState` snapshot (providers, models, routing rules, 15 teams, alerts, safety rules, rolling traces, eval runs, and `geminiConfigured`). Automatically transitions any expired non-simulated `open` circuit breakers to `half_open` before returning.

### `POST /api/reset`
Resets `data/gateway-state.json` back to the baseline seed state and returns the fresh `GatewayState`.

---

## Gateway Data Plane

### `POST /api/gateway/complete`
Single unified LLM completion endpoint called by all 15 teams.

**Request Body**
```json
{
  "teamId": "team-support",
  "task": "customer_support",
  "strategy": "balanced",
  "prompt": "Draft a polite refund reply for jordan@example.com.",
  "simulatePrimaryTimeout": false
}
```

| Field | Constraints |
| --- | --- |
| `teamId` | Required non-empty string matching an existing team ID. |
| `task` | One of: `classification`, `extraction`, `summarization`, `customer_support`, `code_generation`. |
| `strategy` | One of: `cost_optimized`, `balanced`, `quality_first`. |
| `prompt` | Required non-empty string, max `8000` characters. |
| `simulatePrimaryTimeout` | Optional boolean; injects a timeout fault on candidate index `0` to test retry/failover. |

**Response (`200 OK`)**
```json
{
  "trace": { "traceId": "tr_a1b2c3d4e5f6", "outcome": "success", "finalModelVersion": "gemini-helium@2026-10", "costUsd": 0.000512, "spans": [] },
  "outputText": "Thank you for contacting us...",
  "safety": { "blocked": false, "totalFindings": 1, "sanitizedText": "Draft a polite refund reply for [EMAIL_REDACTED].", "findings": [] },
  "teamUpdated": { "id": "team-support", "monthlySpendUsd": 2910.4005 },
  "routingExplanation": "Balanced policy followed task routing rule order: ...",
  "alertCreated": null
}
```

**Example**
```bash
curl -X POST http://localhost:3000/api/gateway/complete \
  -H "Content-Type: application/json" \
  -d '{
    "teamId": "team-support",
    "task": "customer_support",
    "strategy": "balanced",
    "prompt": "Reply to alice@example.com confirming invoice #104 refund."
  }'
```

---

## Providers & Circuit Breakers

### `POST /api/providers/:id/outage`
Enables or disables a simulated outage on a provider. Setting `enabled: true` immediately trips `breakerState` to `open`.

```json
{ "enabled": true }
```

Returns `{ "provider": ProviderConfig }`.

### `POST /api/providers/:id/reset`
Clears `simulatedOutage`, resets `consecutiveFailures` to `0`, and closes the circuit breaker (`breakerState: "closed"`). Returns `{ "provider": ProviderConfig }`.

### `PATCH /api/providers/:id/breaker`
Updates circuit breaker policy parameters.

| Field | Constraints |
| --- | --- |
| `failureThreshold` | Optional integer `1`–`10` |
| `cooldownSeconds` | Optional integer `5`–`300` |

Returns `{ "provider": ProviderConfig }`.

---

## Routing Rules

### `PATCH /api/routing/:task`
Updates the routing configuration for a task family across all 15 teams.

| Field | Constraints |
| --- | --- |
| `strategy` | `cost_optimized` \| `balanced` \| `quality_first` |
| `primaryModelId` | Must exist in `models` |
| `fallbackModelIds` | Array of up to 4 existing model IDs (excludes `primaryModelId`) |
| `timeoutMs` | Number `1000`–`60000` |
| `maxRetries` | Number `0`–`5` |
| `maxCostPer1KTokens` | Number `> 0` and `<= 1` |

Returns `{ "rule": RoutingRule }`.

---

## Teams & Budgets

### `PATCH /api/teams/:id/budget`
Updates a team's budget cap and alert settings.

| Field | Constraints |
| --- | --- |
| `monthlyBudgetUsd` | Number `100`–`250000` |
| `alertThresholdPercent` | Number `50`–`100` |
| `hardCapEnabled` | Boolean |

Returns `{ "team": TeamBudget }`.

### `POST /api/alerts/:id/ack`
Marks a budget alert as acknowledged (`acknowledged: true`). Returns `{ "alert": BudgetAlert }`.

---

## Safety & PII Guardrails

### `POST /api/safety/test`
Runs `inspectAndSanitizeText()` against the current active rule set without logging a trace or calling any provider.

```json
{ "text": "Email me at dev@corp.example or SSN 123-45-6789." }
```

Returns `SafetyInspectionResult`.

### `PATCH /api/safety/rules/:id`
Updates an existing safety rule.

| Field | Constraints |
| --- | --- |
| `enabled` | Boolean |
| `action` | `redact` \| `block` \| `audit` |
| `replacement` | String `<= 48` chars (defaults to `[REDACTED]` if empty) |

Returns `{ "rule": SafetyRule }`.

### `POST /api/safety/rules`
Creates a new custom regex policy enforced centrally across all 15 teams.

| Field | Constraints |
| --- | --- |
| `name` | Required string `1`–`60` chars |
| `customPattern` | Required valid regex string `1`–`120` chars |
| `replacement` | Optional string `<= 40` chars (defaults to `[REDACTED]`) |
| `action` | `redact` \| `block` \| `audit` (defaults to `redact`) |

Returns `201 Created` with `{ "rule": SafetyRule }`.

---

## Approved Model Catalog & Evals

### `PATCH /api/models/:id/status`
Updates catalog approval status for a model.

```json
{ "status": "approved" }
```

Valid statuses: `approved`, `candidate`, `deprecated`. Deprecated models are automatically excluded from routing candidate chains.

### `POST /api/evals/run`
Runs the task's evaluation suite comparing a baseline model against a candidate model (calling live Gemini when evaluating a `live_gemini` candidate with `GEMINI_API_KEY` set).

```json
{
  "task": "code_generation",
  "baselineModelId": "claude-sonnet-4",
  "candidateModelId": "gemini-helium"
}
```

Returns `201 Created` with `{ "evalRun": EvalRun }`.

### `POST /api/evals/:id/promote`
Atomically promotes the eval run's candidate model into production routing for its task:
1. Sets the candidate model status to `approved`.
2. Sets `rule.primaryModelId` to the candidate.
3. Places the previous primary model at the front of `rule.fallbackModelIds`.
4. Marks the eval run as `promoted`.

Returns `{ "evalRun": EvalRun, "rule": RoutingRule, "candidate": ApprovedModel }`.
