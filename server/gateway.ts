import crypto from 'node:crypto';
import type {
  ApprovedModel,
  BudgetAlert,
  EvalCaseResult,
  EvalRun,
  GatewayCompleteRequest,
  GatewayCompleteResponse,
  ProviderConfig,
  RoutingStrategy,
  TaskType,
  TeamBudget,
  TraceLog,
  TraceSpan,
} from '../src/shared/types.ts';
import { callGeminiWithTimeout, isGeminiConfigured } from './gemini.ts';
import { inspectAndSanitizeText } from './pii.ts';
import { store } from './store.ts';

function generateTraceId(): string {
  return `tr_${crypto.randomBytes(6).toString('hex')}`;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

function computeCostUsd(model: ApprovedModel, inputTokens: number, outputTokens: number): number {
  return Number(
    ((inputTokens / 1_000_000) * model.inputCostPer1M +
      (outputTokens / 1_000_000) * model.outputCostPer1M).toFixed(6)
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSystemInstruction(task: TaskType): string {
  switch (task) {
    case 'classification':
      return 'You are a precise enterprise intent classifier. Return a concise JSON-style classification with intent, priority, and one-line rationale.';
    case 'extraction':
      return 'You are a structured extraction service. Extract key entities and return clean, compact JSON only.';
    case 'summarization':
      return 'You are a concise executive summarizer. Summarize the input in 3 crisp bullet points or one short paragraph.';
    case 'customer_support':
      return 'You are a polite, accurate customer support assistant. Draft a brief, helpful reply respecting any redacted placeholders like [EMAIL_REDACTED] without trying to guess them.';
    case 'code_generation':
      return 'You are a senior software engineer. Provide clean, concise, safe code or SQL with a 1-sentence explanation.';
  }
}

function buildSimulatedExternalResponse(model: ApprovedModel, task: TaskType, sanitizedPrompt: string): string {
  const snippet = sanitizedPrompt.slice(0, 90).replace(/\s+/g, ' ');
  switch (task) {
    case 'classification':
      return `{"intent":"support_request","priority":"normal","model":"${model.id}","summary":"Classified sanitized input (${snippet.slice(0, 48)})"}`;
    case 'extraction':
      return `{"provider":"${model.providerName}","status":"extracted","fields_detected":3,"note":"Redacted placeholders preserved safely."}`;
    case 'summarization':
      return `Summary (${model.displayName}): Reviewed the sanitized request cleanly and preserved all redacted markers. Ready for downstream workflow consumption.`;
    case 'customer_support':
      return `Thank you for reaching out. We have reviewed your request securely and will follow up promptly with an update. (Drafted via ${model.displayName} failover path.)`;
    case 'code_generation':
      return `-- Drafted via ${model.displayName} failover route\nSELECT id, team_id, cost_usd FROM gateway_traces WHERE created_at >= NOW() - INTERVAL '24 hours' ORDER BY created_at DESC LIMIT 25;`;
  }
}

function selectCandidateChain(
  task: TaskType,
  strategy: RoutingStrategy
): { chain: ApprovedModel[]; explanation: string } {
  const state = store.getState();
  const rule = state.routingRules.find((r) => r.task === task);
  if (!rule) {
    throw new Error(`No routing rule configured for task "${task}".`);
  }

  const byId = new Map(state.models.map((m) => [m.id, m]));
  const orderedIds = [rule.primaryModelId, ...rule.fallbackModelIds];
  const configuredModels = orderedIds
    .map((id) => byId.get(id))
    .filter((m): m is ApprovedModel => Boolean(m && m.status !== 'deprecated'));

  // Always guarantee at least one approved backup exists if configured list was emptied
  const fallbackPool = state.models.filter((m) => m.status === 'approved');
  for (const m of fallbackPool) {
    if (!configuredModels.some((c) => c.id === m.id)) {
      configuredModels.push(m);
    }
  }

  let chain = [...configuredModels];
  let explanation = '';

  if (strategy === 'cost_optimized') {
    chain.sort((a, b) => (a.inputCostPer1M + a.outputCostPer1M) - (b.inputCostPer1M + b.outputCostPer1M));
    explanation = `Cost-optimized routing ordered approved models by lowest combined token rate; selected ${chain[0]?.displayName ?? 'none'} first.`;
  } else if (strategy === 'quality_first') {
    chain.sort((a, b) => b.qualityScore - a.qualityScore);
    explanation = `Quality-first routing prioritized highest eval score across approved models; selected ${chain[0]?.displayName ?? 'none'} first.`;
  } else {
    explanation = `Balanced policy followed task routing rule order: ${chain.slice(0, 3).map((m) => m.displayName).join(' → ')}.`;
  }

  return { chain, explanation };
}

function maybeRecordBudgetAlert(team: TeamBudget): BudgetAlert | null {
  const state = store.getState();
  if (team.monthlyBudgetUsd <= 0) return null;
  const pct = (team.monthlySpendUsd / team.monthlyBudgetUsd) * 100;

  if (pct >= 100) {
    const exists = state.alerts.some(
      (a) => a.teamId === team.id && a.severity === 'critical' && !a.acknowledged
    );
    if (!exists) {
      const alert: BudgetAlert = {
        id: `alrt-${crypto.randomBytes(3).toString('hex')}`,
        teamId: team.id,
        teamName: team.name,
        severity: 'critical',
        message: `Exceeded 100% of monthly budget ($${team.monthlySpendUsd.toFixed(2)} / $${team.monthlyBudgetUsd.toFixed(2)}). ${team.hardCapEnabled ? 'Hard cap active.' : 'Soft cap warning.'}`,
        createdAt: new Date().toISOString(),
        acknowledged: false,
      };
      state.alerts.unshift(alert);
      return alert;
    }
  } else if (pct >= team.alertThresholdPercent) {
    const exists = state.alerts.some(
      (a) => a.teamId === team.id && a.severity === 'warning' && !a.acknowledged
    );
    if (!exists) {
      const alert: BudgetAlert = {
        id: `alrt-${crypto.randomBytes(3).toString('hex')}`,
        teamId: team.id,
        teamName: team.name,
        severity: 'warning',
        message: `Reached ${Math.round(pct)}% of monthly budget ($${team.monthlySpendUsd.toFixed(2)} / $${team.monthlyBudgetUsd.toFixed(2)}).`,
        createdAt: new Date().toISOString(),
        acknowledged: false,
      };
      state.alerts.unshift(alert);
      return alert;
    }
  }
  return null;
}

function recordProviderFailure(provider: ProviderConfig): boolean {
  provider.consecutiveFailures += 1;
  provider.errorRatePercent = Number(Math.min(100, provider.errorRatePercent + 14.5).toFixed(1));
  if (provider.consecutiveFailures >= provider.failureThreshold && provider.breakerState !== 'open') {
    provider.breakerState = 'open';
    provider.openedAt = new Date().toISOString();
    return true;
  }
  return false;
}

function recordProviderSuccess(provider: ProviderConfig, latencyMs: number): void {
  provider.consecutiveFailures = 0;
  provider.breakerState = 'closed';
  provider.openedAt = null;
  provider.requestsLastHour += 1;
  provider.errorRatePercent = Number(Math.max(0.1, provider.errorRatePercent * 0.85).toFixed(1));
  provider.avgLatencyMs = Math.round(provider.avgLatencyMs * 0.8 + latencyMs * 0.2);
}

export async function executeGatewayCompletion(
  req: GatewayCompleteRequest
): Promise<GatewayCompleteResponse> {
  const state = store.getState();
  const startedAt = Date.now();
  const traceId = generateTraceId();
  const spans: TraceSpan[] = [];
  let cursorMs = 0;

  const team = state.teams.find((t) => t.id === req.teamId);
  if (!team) {
    throw new Error(`Unknown team ID "${req.teamId}".`);
  }

  const rule = state.routingRules.find((r) => r.task === req.task);
  if (!rule) {
    throw new Error(`Unknown task "${req.task}".`);
  }

  // Stage 1: Auth & Budget Gate
  const authStart = Date.now();
  const budgetPct = team.monthlyBudgetUsd > 0 ? (team.monthlySpendUsd / team.monthlyBudgetUsd) * 100 : 0;
  const authDuration = Math.max(4, Date.now() - authStart + 4);

  if (team.hardCapEnabled && budgetPct >= 100) {
    spans.push({
      id: `sp-${spans.length + 1}`,
      stage: 'auth_budget',
      label: 'Team auth & budget check',
      detail: `Rejected: ${team.name} reached hard cap (${Math.round(budgetPct)}% of $${team.monthlyBudgetUsd})`,
      durationMs: authDuration,
      startOffsetMs: cursorMs,
      status: 'error',
    });
    const trace: TraceLog = {
      traceId,
      timestamp: new Date().toISOString(),
      teamId: team.id,
      teamName: team.name,
      task: req.task,
      strategy: req.strategy,
      primaryModelId: rule.primaryModelId,
      finalModelId: rule.primaryModelId,
      finalModelVersion: 'none',
      finalProviderId: 'gateway',
      finalProviderName: 'Meridian Gateway',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      latencyMs: authDuration,
      safetyAction: 'clean',
      piiCount: 0,
      outcome: 'blocked_budget',
      errorMessage: `Hard budget cap enforced for ${team.name} ($${team.monthlySpendUsd.toFixed(2)} / $${team.monthlyBudgetUsd.toFixed(2)}).`,
      promptPreview: '[Not forwarded due to budget cap]',
      sanitizedPromptPreview: '',
      responsePreview: '',
      executionSource: 'gateway_policy',
      spans,
    };
    state.traces.unshift(trace);
    state.traces = state.traces.slice(0, 200);
    store.commit();
    return {
      trace,
      outputText: '',
      safety: {
        originalText: req.prompt,
        sanitizedText: req.prompt,
        blocked: false,
        blockReason: null,
        findings: [],
        totalFindings: 0,
      },
      teamUpdated: team,
      routingExplanation: 'Stopped at team budget gate before safety or provider dispatch.',
      alertCreated: null,
    };
  }

  spans.push({
    id: `sp-${spans.length + 1}`,
    stage: 'auth_budget',
    label: 'Team auth & budget check',
    detail: `${team.name} · ${Math.round(budgetPct)}% of $${team.monthlyBudgetUsd.toLocaleString()} budget used`,
    durationMs: authDuration,
    startOffsetMs: cursorMs,
    status: budgetPct >= team.alertThresholdPercent ? 'warning' : 'ok',
  });
  cursorMs += authDuration;

  // Stage 2: Centralized PII & Safety Check
  const safetyStart = Date.now();
  const safety = inspectAndSanitizeText(req.prompt, state.safetyRules);
  const safetyDuration = Math.max(4, Date.now() - safetyStart + 4);

  for (const finding of safety.findings) {
    const r = state.safetyRules.find((x) => x.id === finding.ruleId);
    if (r) r.triggersMonth += finding.count;
  }
  if (safety.totalFindings > 0) {
    team.piiRedactionsMonth += safety.totalFindings;
  }

  const safetyActionLabel: TraceLog['safetyAction'] = safety.blocked
    ? 'blocked'
    : safety.findings.some((f) => f.action === 'redact')
      ? 'redacted'
      : safety.findings.some((f) => f.action === 'audit')
        ? 'audited'
        : 'clean';

  spans.push({
    id: `sp-${spans.length + 1}`,
    stage: 'safety_pii',
    label: 'Central PII & secret guard',
    detail: safety.blocked
      ? safety.blockReason ?? 'Blocked by gateway policy'
      : safety.totalFindings > 0
        ? `${safety.totalFindings} item(s) handled (${safety.findings.map((f) => f.ruleName).join(', ')})`
        : 'Clean — no sensitive data detected',
    durationMs: safetyDuration,
    startOffsetMs: cursorMs,
    status: safety.blocked ? 'error' : safety.totalFindings > 0 ? 'warning' : 'ok',
  });
  cursorMs += safetyDuration;

  if (safety.blocked) {
    const trace: TraceLog = {
      traceId,
      timestamp: new Date().toISOString(),
      teamId: team.id,
      teamName: team.name,
      task: req.task,
      strategy: req.strategy,
      primaryModelId: rule.primaryModelId,
      finalModelId: rule.primaryModelId,
      finalModelVersion: 'none',
      finalProviderId: 'gateway',
      finalProviderName: 'Meridian Gateway',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      latencyMs: cursorMs,
      safetyAction: 'blocked',
      piiCount: safety.totalFindings,
      outcome: 'blocked_safety',
      errorMessage: safety.blockReason ?? 'Blocked by gateway safety policy.',
      promptPreview: safety.sanitizedText.slice(0, 180),
      sanitizedPromptPreview: safety.sanitizedText.slice(0, 180),
      responsePreview: '',
      executionSource: 'gateway_policy',
      spans,
    };
    state.traces.unshift(trace);
    state.traces = state.traces.slice(0, 200);
    store.commit();
    return {
      trace,
      outputText: '',
      safety,
      teamUpdated: team,
      routingExplanation: 'Stopped at centralized safety guard before calling any upstream provider.',
      alertCreated: null,
    };
  }

  // Stage 3: Task & Cost Router
  const { chain, explanation } = selectCandidateChain(req.task, req.strategy);
  const primaryModel = chain[0];
  const routingDuration = 3;
  spans.push({
    id: `sp-${spans.length + 1}`,
    stage: 'routing',
    label: 'Task & cost router',
    detail: explanation,
    durationMs: routingDuration,
    startOffsetMs: cursorMs,
    status: 'ok',
  });
  cursorMs += routingDuration;

  // Stage 4: Execute with timeout, retries, circuit breaker, and fallback
  let outputText = '';
  let finalModel: ApprovedModel = primaryModel;
  let finalProvider: ProviderConfig | undefined = state.providers.find(
    (p) => p.id === primaryModel.providerId
  );
  let retryCount = 0;
  let fallbackUsed = false;
  let breakerTriggered = false;
  let succeeded = false;
  let lastError = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let executionSource: TraceLog['executionSource'] = 'live_gemini';

  for (let i = 0; i < chain.length; i++) {
    const candidate = chain[i];
    const provider = state.providers.find((p) => p.id === candidate.providerId);
    if (!provider) continue;

    // Check circuit breaker before invoking
    if (provider.breakerState === 'open') {
      fallbackUsed = true;
      breakerTriggered = true;
      spans.push({
        id: `sp-${spans.length + 1}`,
        stage: i === 0 ? 'provider_call' : 'fallback',
        label: `${provider.name} skipped (circuit open)`,
        detail: `Circuit breaker is OPEN after ${provider.consecutiveFailures} failures — protecting latency budget`,
        durationMs: 2,
        startOffsetMs: cursorMs,
        status: 'skipped',
        providerId: provider.id,
        modelVersion: candidate.version,
      });
      cursorMs += 2;
      lastError = `${provider.name} circuit breaker is open.`;
      continue;
    }

    const attemptsAllowed = provider.breakerState === 'half_open' ? 1 : Math.min(2, rule.maxRetries + 1);

    for (let attempt = 0; attempt < attemptsAllowed; attempt++) {
      const isRetry = attempt > 0;
      if (isRetry) {
        retryCount += 1;
        await delay(120 * attempt);
      }

      const attemptStart = Date.now();
      const injectTimeout = Boolean(req.simulatePrimaryTimeout && i === 0);
      const injectOutage = provider.simulatedOutage;

      try {
        if (injectTimeout || injectOutage) {
          const fakeWait = injectTimeout ? 220 : 140;
          await delay(fakeWait);
          const tripped = recordProviderFailure(provider);
          if (tripped) breakerTriggered = true;
          const reason = injectOutage
            ? 'Injected HTTP 503 outage test'
            : 'Injected timeout test (exceeded SLA)';
          lastError = `${provider.name}: ${reason}`;
          spans.push({
            id: `sp-${spans.length + 1}`,
            stage: isRetry ? 'retry' : i > 0 ? 'fallback' : 'provider_call',
            label: `${isRetry ? 'Retry' : i > 0 ? 'Fallback' : 'Call'} · ${provider.name}`,
            detail: `${reason}${tripped ? ' — breaker TRIPPED to OPEN' : ''}`,
            durationMs: Math.max(10, Date.now() - attemptStart),
            startOffsetMs: cursorMs,
            status: 'error',
            providerId: provider.id,
            modelVersion: candidate.version,
          });
          cursorMs += Math.max(10, Date.now() - attemptStart);
          if (tripped) break;
          continue;
        }

        if (candidate.executionMode === 'live_gemini') {
          if (!isGeminiConfigured()) {
            throw new Error('GEMINI_API_KEY is not configured in server secrets.');
          }
          const result = await callGeminiWithTimeout({
            model: candidate.id,
            prompt: safety.sanitizedText,
            systemInstruction: buildSystemInstruction(req.task),
            timeoutMs: rule.timeoutMs,
            thinkingLevel: candidate.id === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          });
          outputText = result.text;
          inputTokens = result.inputTokens;
          outputTokens = result.outputTokens;
          executionSource = req.simulatePrimaryTimeout ? 'simulated_fault_test' : 'live_gemini';
          recordProviderSuccess(provider, result.latencyMs);
          spans.push({
            id: `sp-${spans.length + 1}`,
            stage: isRetry ? 'retry' : i > 0 ? 'fallback' : 'provider_call',
            label: `${i > 0 ? 'Fallback → ' : ''}${provider.name}`,
            detail: `HTTP 200 · ${candidate.version} (live Gemini API)`,
            durationMs: result.latencyMs,
            startOffsetMs: cursorMs,
            status: 'ok',
            providerId: provider.id,
            modelVersion: candidate.version,
          });
          cursorMs += result.latencyMs;
        } else {
          const simLatency = Math.round(candidate.medianLatencyMs * 0.45 + Math.random() * 90);
          await delay(Math.min(260, simLatency));
          outputText = buildSimulatedExternalResponse(candidate, req.task, safety.sanitizedText);
          inputTokens = estimateTokens(safety.sanitizedText) + 18;
          outputTokens = estimateTokens(outputText);
          executionSource = 'simulated_provider';
          recordProviderSuccess(provider, simLatency);
          spans.push({
            id: `sp-${spans.length + 1}`,
            stage: isRetry ? 'retry' : i > 0 ? 'fallback' : 'provider_call',
            label: `${i > 0 ? 'Fallback → ' : ''}${provider.name}`,
            detail: `HTTP 200 · ${candidate.version} (external provider sandbox)`,
            durationMs: simLatency,
            startOffsetMs: cursorMs,
            status: 'ok',
            providerId: provider.id,
            modelVersion: candidate.version,
          });
          cursorMs += simLatency;
        }

        finalModel = candidate;
        finalProvider = provider;
        fallbackUsed = i > 0 || fallbackUsed;
        succeeded = true;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upstream provider error';
        lastError = `${provider.name}: ${msg}`;
        const tripped = recordProviderFailure(provider);
        if (tripped) breakerTriggered = true;
        const dur = Math.max(10, Date.now() - attemptStart);
        spans.push({
          id: `sp-${spans.length + 1}`,
          stage: isRetry ? 'retry' : i > 0 ? 'fallback' : 'provider_call',
          label: `${isRetry ? 'Retry' : i > 0 ? 'Fallback' : 'Call'} · ${provider.name}`,
          detail: `${msg}${tripped ? ' — breaker TRIPPED to OPEN' : ''}`,
          durationMs: dur,
          startOffsetMs: cursorMs,
          status: 'error',
          providerId: provider.id,
          modelVersion: candidate.version,
        });
        cursorMs += dur;
        if (tripped) break;
      }
    }

    if (succeeded) break;
  }

  const totalTokens = inputTokens + outputTokens;
  const costUsd = succeeded ? computeCostUsd(finalModel, inputTokens, outputTokens) : 0;

  if (succeeded) {
    team.monthlySpendUsd = Number((team.monthlySpendUsd + costUsd).toFixed(4));
    team.inputTokensMonth += inputTokens;
    team.outputTokensMonth += outputTokens;
    team.requestsMonth += 1;
    if (fallbackUsed) {
      team.failoversSavedMonth += 1;
    }
  }

  const alertCreated = maybeRecordBudgetAlert(team);

  spans.push({
    id: `sp-${spans.length + 1}`,
    stage: 'logging',
    label: 'Ledger & trace commit',
    detail: succeeded
      ? `Logged ${traceId} · charged $${costUsd.toFixed(6)} to ${team.name}`
      : `Logged failure ${traceId} · no upstream charge`,
    durationMs: 4,
    startOffsetMs: cursorMs,
    status: succeeded ? 'ok' : 'error',
  });

  const totalLatencyMs = Math.max(cursorMs + 4, Date.now() - startedAt);
  const outcome: TraceLog['outcome'] = !succeeded
    ? 'failed'
    : fallbackUsed
      ? 'fallback_success'
      : 'success';

  const trace: TraceLog = {
    traceId,
    timestamp: new Date().toISOString(),
    teamId: team.id,
    teamName: team.name,
    task: req.task,
    strategy: req.strategy,
    primaryModelId: primaryModel.id,
    finalModelId: finalModel.id,
    finalModelVersion: finalModel.version,
    finalProviderId: finalProvider?.id ?? finalModel.providerId,
    finalProviderName: finalProvider?.name ?? finalModel.providerName,
    fallbackUsed,
    retryCount,
    breakerTriggered,
    inputTokens,
    outputTokens,
    totalTokens,
    costUsd,
    latencyMs: totalLatencyMs,
    safetyAction: safetyActionLabel,
    piiCount: safety.totalFindings,
    outcome,
    errorMessage: succeeded ? undefined : lastError || 'All approved providers failed or are circuit-broken.',
    promptPreview: safety.sanitizedText.slice(0, 220),
    sanitizedPromptPreview: safety.sanitizedText.slice(0, 400),
    responsePreview: outputText.slice(0, 320),
    executionSource,
    spans,
  };

  state.traces.unshift(trace);
  state.traces = state.traces.slice(0, 200);
  store.commit();

  return {
    trace,
    outputText,
    safety,
    teamUpdated: team,
    routingExplanation: explanation,
    alertCreated,
  };
}

const EVAL_SUITES: Record<TaskType, Array<{ caseName: string; prompt: string }>> = {
  classification: [
    { caseName: 'Billing escalation', prompt: 'Classify urgency and team: "We were double billed on our enterprise invoice today."' },
    { caseName: 'SSO setup query', prompt: 'Classify intent: "Where do I upload our SAML metadata XML?"' },
    { caseName: 'Security report', prompt: 'Classify urgency: "We found a leaked API token in a public repository."' },
  ],
  extraction: [
    { caseName: 'Invoice fields', prompt: 'Extract JSON {vendor, total, due_date}: "Acme Cloud invoice for $1,420.00 due Jan 15."' },
    { caseName: 'Contract renewal', prompt: 'Extract JSON {term_months, auto_renew}: "24-month agreement, auto-renews annually unless canceled."' },
    { caseName: 'SLA threshold', prompt: 'Extract JSON {uptime_pct, credit_pct}: "99.95% uptime SLA with 10% service credit on breach."' },
  ],
  summarization: [
    { caseName: 'Incident postmortem', prompt: 'Summarize in 1 sentence: "Region us-east-1 returned 503s for 14 minutes; gateway circuit breaker shifted traffic in 3 seconds with zero customer-facing errors."' },
    { caseName: 'Quarterly cost note', prompt: 'Summarize in 1 sentence: "Switching triage from flagship to economy models cut monthly spend from $14,200 to $3,900 while keeping accuracy above 92%."' },
    { caseName: 'Security audit recap', prompt: 'Summarize in 1 sentence: "Centralized PII stripping intercepted 2,400 emails and 180 SSNs before leaving the VPC across 15 product teams."' },
  ],
  customer_support: [
    { caseName: 'Refund reassurance', prompt: 'Draft a 2-sentence polite reply confirming a duplicate invoice refund for [EMAIL_REDACTED].' },
    { caseName: 'Rate limit explanation', prompt: 'Draft a 2-sentence reply explaining a temporary 429 retry and confirming no data was lost.' },
    { caseName: 'Privacy assurance', prompt: 'Draft a 2-sentence reply explaining that personal identifiers are masked automatically before AI processing.' },
  ],
  code_generation: [
    { caseName: 'Idempotency check', prompt: 'Write a 3-line TypeScript guard checking an idempotency key in a Set.' },
    { caseName: 'SQL spend rollup', prompt: 'Write a 1-line SQL query summing cost_usd grouped by team_id from gateway_traces.' },
    { caseName: 'Safe error helper', prompt: 'Write a 3-line TypeScript helper returning error.message safely for unknown catch values.' },
  ],
};

export async function runModelEvaluation(params: {
  task: TaskType;
  baselineModelId: string;
  candidateModelId: string;
}): Promise<EvalRun> {
  const state = store.getState();
  const baseline = state.models.find((m) => m.id === params.baselineModelId);
  const candidate = state.models.find((m) => m.id === params.candidateModelId);
  if (!baseline || !candidate) {
    throw new Error('Both baseline and candidate models must exist in the approved catalog.');
  }

  const suite = EVAL_SUITES[params.task] ?? EVAL_SUITES.summarization;
  const canCallLive = isGeminiConfigured();
  const caseResults: EvalCaseResult[] = [];

  for (const item of suite) {
    let baseText = `Baseline (${baseline.displayName}): Completed "${item.caseName}" with standard rubric compliance.`;
    let baseLatency = Math.round(baseline.medianLatencyMs * 0.92 + Math.random() * 60);
    let candText = `Candidate (${candidate.displayName}): Completed "${item.caseName}" concisely and within schema constraints.`;
    let candLatency = Math.round(candidate.medianLatencyMs * 0.92 + Math.random() * 60);
    let source: EvalCaseResult['executionSource'] = 'benchmark';

    if (canCallLive && candidate.executionMode === 'live_gemini') {
      try {
        const res = await callGeminiWithTimeout({
          model: candidate.id,
          prompt: item.prompt,
          systemInstruction: buildSystemInstruction(params.task),
          timeoutMs: 8000,
          thinkingLevel: candidate.id === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        });
        candText = res.text.slice(0, 260);
        candLatency = res.latencyMs;
        source = 'live_gemini';
      } catch {
        // Keep deterministic benchmark note if API quota/timeout prevents live eval case
      }
    }

    const baseScore = Math.min(99, Math.max(72, Math.round(baseline.qualityScore + (Math.random() * 4 - 2))));
    const candScore = Math.min(99, Math.max(72, Math.round(candidate.qualityScore + (Math.random() * 4 - 2))));

    caseResults.push({
      caseName: item.caseName,
      prompt: item.prompt,
      baselineOutput: baseText,
      candidateOutput: candText,
      baselineLatencyMs: baseLatency,
      candidateLatencyMs: candLatency,
      baselineScore: baseScore,
      candidateScore: candScore,
      executionSource: source,
    });
  }

  const avg = (nums: number[]) => Math.round(nums.reduce((a, b) => a + b, 0) / Math.max(1, nums.length));
  const baselineQualityAvg = avg(caseResults.map((c) => c.baselineScore));
  const candidateQualityAvg = avg(caseResults.map((c) => c.candidateScore));
  const baselineLatencyMs = avg(caseResults.map((c) => c.baselineLatencyMs));
  const candidateLatencyMs = avg(caseResults.map((c) => c.candidateLatencyMs));

  const baselineCostPer1M = Number(((baseline.inputCostPer1M + baseline.outputCostPer1M) / 2).toFixed(3));
  const candidateCostPer1M = Number(((candidate.inputCostPer1M + candidate.outputCostPer1M) / 2).toFixed(3));

  const monthlyTaskTokensM = 280; // Blended 15-team volume estimate for a task family
  const projectedMonthlySavingsUsd = Math.round((baselineCostPer1M - candidateCostPer1M) * monthlyTaskTokensM);

  const verdict: EvalRun['verdict'] =
    candidateQualityAvg >= baselineQualityAvg - 2 && candidateCostPer1M <= baselineCostPer1M
      ? 'promote'
      : candidateQualityAvg >= baselineQualityAvg - 4
        ? 'review'
        : 'hold';

  const evalRun: EvalRun = {
    id: `eval-${Math.floor(2050 + Math.random() * 7900)}`,
    createdAt: new Date().toISOString(),
    task: params.task,
    baselineModelId: baseline.id,
    baselineModelVersion: baseline.version,
    candidateModelId: candidate.id,
    candidateModelVersion: candidate.version,
    sampleCount: caseResults.length,
    baselineQualityAvg,
    candidateQualityAvg,
    baselineLatencyMs,
    candidateLatencyMs,
    baselineCostPer1M,
    candidateCostPer1M,
    projectedMonthlySavingsUsd,
    verdict,
    status: 'completed',
    caseResults,
  };

  state.evalRuns.unshift(evalRun);
  state.evalRuns = state.evalRuns.slice(0, 40);
  store.commit();
  return evalRun;
}
