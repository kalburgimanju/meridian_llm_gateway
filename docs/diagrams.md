# Architecture & Flow Diagrams

All diagrams below use standard [Mermaid](https://mermaid.js.org/) syntax and match the exact implementation in `server.ts`, `server/*`, and `src/*`.

---

## 1. System Context Diagram

Shows how 15 engineering teams converge on Meridian instead of calling LLM vendors directly.

```mermaid
flowchart LR
    subgraph Teams["15 Engineering Teams"]
        T1["Customer Support AI"]
        T2["Search & Discovery"]
        T3["Billing Operations"]
        T4["Fraud Detection"]
        T5["Core Platform"]
        T6["+10 Product & Ops Teams"]
    end

    subgraph Meridian["Meridian LLM Gateway (server.ts)"]
        API["Single Endpoint\nPOST /api/gateway/complete"]
        PIPE["5-Stage Policy Pipeline\n1. Auth & Budget Cap\n2. Central PII & Secret Guard\n3. Task & Cost Router\n4. Timeout / Retry / Circuit Breaker\n5. Metering & Trace Ledger"]
        STORE[("Gateway Store\ndata/gateway-state.json")]
        UI["Control Plane UI\n(React + Vite)"]
    end

    subgraph Providers["Approved Upstream Providers"]
        G["Google Gemini\n(Live Interactions API)"]
        A["Anthropic (Bedrock)\n(Failover Pool)"]
        O["OpenAI (Azure)\n(Failover Pool)"]
        M["Mistral (Vertex)\n(Deprecated)"]
    end

    T1 & T2 & T3 & T4 & T5 & T6 --> API
    API --> PIPE
    PIPE <--> STORE
    UI <-->|"REST /api/*"| STORE
    UI -->|"Sandbox Tests"| API
    PIPE --> G
    PIPE --> A
    PIPE --> O
    PIPE -. "excluded by router" .-> M
```

---

## 2. End-to-End Request Lifecycle (Sequence Diagram)

Traces every path through `executeGatewayCompletion()` in `server/gateway.ts`.

```mermaid
sequenceDiagram
    autonumber
    actor Team as Team / Sandbox UI
    participant Express as server.ts
    participant GW as server/gateway.ts
    participant PII as server/pii.ts
    participant CB as Circuit Breaker State
    participant Primary as Primary Provider
    participant Fallback as Fallback Provider
    participant Store as server/store.ts

    Team->>Express: POST /api/gateway/complete\n{teamId, task, strategy, prompt}
    Express->>Express: Validate types, enums & prompt <= 8000 chars
    Express->>GW: executeGatewayCompletion(req)

    GW->>Store: Load team, rule, models & safety rules
    alt Hard Cap Enabled & Spend >= 100%
        GW->>Store: Commit trace (outcome: blocked_budget)
        GW-->>Team: Return 200 with blocked_budget trace
    end

    GW->>PII: inspectAndSanitizeText(prompt, safetyRules)
    PII-->>GW: {sanitizedText, findings, blocked}
    alt Policy Action == "block" (e.g., leaked API secret)
        GW->>Store: Commit trace (masked preview, blocked_safety)
        GW-->>Team: Return 200 (zero upstream provider calls)
    end

    GW->>GW: selectCandidateChain(task, strategy)

    loop For each candidate model in ordered chain
        GW->>CB: Check provider.breakerState
        alt Breaker is OPEN
            GW->>GW: Add "skipped" span & move to fallback
        else Breaker is CLOSED or HALF_OPEN
            loop Attempt <= maxRetries (1 probe if HALF_OPEN)
                GW->>Primary: Call model with timeoutMs guard
                alt HTTP 200 OK
                    Primary-->>GW: {text, inputTokens, outputTokens, latencyMs}
                    GW->>CB: recordProviderSuccess() -> CLOSED
                    Note over GW: Break retry & fallback loops
                else Timeout / HTTP 503 / Error
                    GW->>CB: recordProviderFailure()
                    Note over CB: If consecutiveFailures >= threshold\ntrip breaker OPEN
                end
            end
        end
    end

    opt All Primary Attempts Failed
        GW->>Fallback: Execute next healthy approved model
        Fallback-->>GW: {text, inputTokens, outputTokens}
        GW->>CB: recordProviderSuccess(fallback)
    end

    GW->>GW: computeCostUsd(finalModel, inTok, outTok)
    GW->>GW: Update team spend, tokens, failoversSaved
    GW->>GW: maybeRecordBudgetAlert(team) (80% / 100%)
    GW->>Store: Commit TraceLog (tr_<hex>) + spans
    GW-->>Express: GatewayCompleteResponse
    Express-->>Team: JSON {trace, outputText, safety, teamUpdated, routingExplanation}
```

---

## 3. Circuit Breaker State Machine

Implemented per provider across `server/gateway.ts`, `server/store.ts`, and `server.ts`.

```mermaid
stateDiagram-v2
    [*] --> closed

    closed --> closed : Request succeeds\n(reset consecutiveFailures = 0)
    closed --> closed : Failure < failureThreshold\n(increment consecutiveFailures)
    closed --> open : consecutiveFailures >= failureThreshold\nOR Simulate Outage enabled

    open --> open : Incoming request skipped immediately\n(fails over to next healthy provider)
    open --> half_open : cooldownSeconds elapsed\n(checked in store.getState())
    open --> closed : Admin clicks "Close Breaker"\nOR "Restore Provider"

    half_open --> closed : Single probe request succeeds\n(reset failures & errorRate)
    half_open --> open : Single probe request fails\n(re-open & reset openedAt)
```

---

## 4. Task & Cost Routing Decision Flow

How `selectCandidateChain(task, strategy)` builds the ordered execution chain.

```mermaid
flowchart TD
    A["Incoming Request\n(task, strategy)"] --> B["Load RoutingRule for task\n[primaryModelId, ...fallbackModelIds]"]
    B --> C["Filter out models where\nstatus === 'deprecated'"]
    C --> D["Append any remaining\n'approved' models as safety net"]
    D --> E{"strategy?"}

    E -->|"cost_optimized"| F["Sort ascending by\n(inputCostPer1M + outputCostPer1M)"]
    E -->|"quality_first"| G["Sort descending by\nqualityScore"]
    E -->|"balanced"| H["Preserve explicit rule order\nprimary -> fallback 1 -> fallback 2"]

    F --> I["Candidate Chain Returned\nwith routingExplanation"]
    G --> I
    H --> I
```

---

## 5. Centralized PII & Secret Inspection Pipeline

Executed inside `server/pii.ts` both during live completions and in the Safety Tester UI (`POST /api/safety/test`).

```mermaid
flowchart TD
    IN["Raw Input Prompt\n(clamped to 12,000 chars)"] --> LOOP["Iterate Enabled SafetyRule[]"]
    LOOP --> MATCH{"Regex Match Found?"}
    MATCH -->|"No"| NEXT["Next Rule"]
    MATCH -->|"Yes"| CC{"builtin_credit_card?"}
    CC -->|"Yes"| LUHN{"Passes Luhn Checksum?"}
    LUHN -->|"No (false positive)"| NEXT
    LUHN -->|"Yes"| REC["Record SafetyFinding\n(masked sample & count)"]
    CC -->|"No"| REC

    REC --> ACT{"rule.action?"}
    ACT -->|"audit"| NEXT
    ACT -->|"redact"| RED["Replace match with rule.replacement\n(e.g. [EMAIL_REDACTED])"] --> NEXT
    ACT -->|"block"| BLK["Set blocked = true\nSet blockReason\nMask match with rule.replacement\nso secrets never enter logs"] --> NEXT

    NEXT --> MORE{"More rules?"}
    MORE -->|"Yes"| LOOP
    MORE -->|"No"| OUT["Return SafetyInspectionResult\n{originalText, sanitizedText, blocked, findings}"]
```

---

## 6. Approved Model Evaluation & Zero-Deploy Promotion

How switching models across all 15 teams works without coordinated team releases.

```mermaid
flowchart LR
    A["Select Task Family\ne.g. code_generation"] --> B["Baseline = Current Primary\n(e.g. claude-sonnet-4)"]
    A --> C["Candidate Model\n(e.g. gemini-helium)"]
    B & C --> D["POST /api/evals/run\nRun task EVAL_SUITES"]
    D --> E{"Candidate is\nlive_gemini & key set?"}
    E -->|"Yes"| F["Call Gemini API live\nfor candidate latency & output"]
    E -->|"No"| G["Use catalog benchmark\nrubric & median latency"]
    F & G --> H["Compute Averages & Verdict\n- promote (score >= base-2 & cheaper)\n- review (score >= base-4)\n- hold (otherwise)"]
    H --> I["Admin reviews case diffs\n& clicks Promote Model"]
    I --> J["POST /api/evals/:id/promote\n1. Set candidate status = approved\n2. Swap primaryModelId\n3. Move previous primary to fallback[0]\n4. Persist to gateway-state.json"]
    J --> K["All 15 teams instantly route\nto the promoted model version"]
```

---

## 7. Frontend Workspace Hierarchy

```mermaid
flowchart TD
    MAIN["src/main.tsx"] --> APP["src/App.tsx\n(state, active section, toast, drawer)"]
    APP --> NAV["Sidebar / Mobile Drawer\n7 Navigation Sections"]
    APP --> HDR["Top Bar\nBreadcrumb + Test Gateway CTA"]
    APP --> DRAWER["TraceInspectorDrawer.tsx\nWaterfall + Payloads + cURL"]

    APP --> V1["OverviewView.tsx\nTopology, KPIs, Alerts, 7 Pillars"]
    APP --> V2["SandboxView.tsx\nLive POST /api/gateway/complete"]
    APP --> V3["RoutingView.tsx\nCircuit Breakers + Rules Matrix"]
    APP --> V4["TeamsView.tsx\nSpend Chart, Alerts, 15-Team Table"]
    APP --> V5["SafetyView.tsx\nLive Tester, Rules, Custom Regex"]
    APP --> V6["TracesView.tsx\nSearchable Trace Ledger"]
    APP --> V7["ModelsView.tsx\nCatalog + Evals + Promote"]

    V2 & V3 & V4 & V5 & V7 --> CLIENT["src/lib/api.ts"]
    CLIENT --> SRV["Express REST API (/api/*)"]
```
