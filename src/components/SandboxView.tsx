import { useState } from 'react';
import { Copy, Check, Play, RotateCcw } from 'lucide-react';
import type {
  GatewayCompleteResponse,
  GatewayState,
  RoutingStrategy,
  TaskType,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatLatency, formatMicroUsd, strategyLabel, taskLabel } from '../lib/format.ts';

interface SandboxViewProps {
  state: GatewayState;
  onRefreshState: () => Promise<void>;
  onOpenTrace: (traceId: string) => void;
  onNotify: (message: string, tone?: 'info' | 'error') => void;
}

const SAMPLE_PROMPTS: Array<{ label: string; task: TaskType; strategy: RoutingStrategy; prompt: string }> = [
  {
    label: 'Support reply with PII',
    task: 'customer_support',
    strategy: 'balanced',
    prompt:
      'Draft a polite 2-sentence refund confirmation for customer Jordan Miles (jordan.miles@acme-mail.example, phone 415-555-0192, SSN 123-45-6789) who was double-billed on invoice INV-4082.',
  },
  {
    label: 'Leaked API secret (Block)',
    task: 'code_generation',
    strategy: 'quality_first',
    prompt:
      'Why does this request fail with 401? curl -H "Authorization: Bearer sk-live_demo9948271654321abcd" https://api.example.com/v1/billing',
  },
  {
    label: 'High-volume triage (Cost)',
    task: 'classification',
    strategy: 'cost_optimized',
    prompt:
      'Classify urgency and owner team for: "Enterprise customer reports SSO SAML login returning HTTP 403 for all EU users since 08:15 UTC."',
  },
  {
    label: 'Incident digest',
    task: 'summarization',
    strategy: 'balanced',
    prompt:
      'Summarize in 3 short bullets: At 14:02 UTC Anthropic Bedrock began returning HTTP 503. Our gateway circuit breaker tripped after 3 failures and shifted 100% of summarization traffic to Google Gemini in under 2 seconds. Zero customer tickets failed.',
  },
];

export function SandboxView({
  state,
  onRefreshState,
  onOpenTrace,
  onNotify,
}: SandboxViewProps) {
  const [teamId, setTeamId] = useState(state.teams[0]?.id ?? 'team-support');
  const [task, setTask] = useState<TaskType>('customer_support');
  const [strategy, setStrategy] = useState<RoutingStrategy>('balanced');
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0].prompt);
  const [simulateTimeout, setSimulateTimeout] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GatewayCompleteResponse | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const selectedTeam = state.teams.find((t) => t.id === teamId);
  const activeRule = state.routingRules.find((r) => r.task === task);

  async function handleRun() {
    if (!prompt.trim()) {
      onNotify('Enter a prompt to send through the gateway.', 'error');
      return;
    }
    setRunning(true);
    try {
      const res = await api.complete({
        teamId,
        task,
        strategy,
        prompt,
        simulatePrimaryTimeout: simulateTimeout,
      });
      setResult(res);
      await onRefreshState();
      if (res.trace.outcome === 'fallback_success') {
        onNotify(`Primary failed — recovered via ${res.trace.finalProviderName} (${res.trace.traceId}).`);
      } else if (res.trace.outcome === 'blocked_safety') {
        onNotify(`Request blocked centrally by safety policy (${res.trace.traceId}).`, 'error');
      } else if (res.trace.outcome === 'blocked_budget') {
        onNotify(`Request blocked by hard budget cap for ${selectedTeam?.name ?? 'team'}.`, 'error');
      } else if (res.trace.outcome === 'failed') {
        onNotify(res.trace.errorMessage || 'All upstream providers failed.', 'error');
      } else {
        onNotify(`Completed via ${res.trace.finalModelVersion} (${res.trace.traceId}).`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gateway request failed.', 'error');
    } finally {
      setRunning(false);
    }
  }

  function handleCopyTrace(id: string) {
    navigator.clipboard?.writeText(id).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
  }

  const maxSpanEnd = result
    ? Math.max(
        1,
        ...result.trace.spans.map((s) => s.startOffsetMs + s.durationMs)
      )
    : 1;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Gateway Sandbox
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Send a request as any of the 15 teams through <span className="font-mono text-slate-800">POST /api/gateway/complete</span> to
          observe real PII stripping, cost routing, circuit-breaker failover, and trace logging.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Request Builder */}
        <div className="xl:col-span-5 border border-slate-200 bg-white rounded-lg p-5 space-y-5">
          <div>
            <div className="text-xs font-semibold text-slate-500 mb-2">Sample Scenarios</div>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setTask(sample.task);
                    setStrategy(sample.strategy);
                    setPrompt(sample.prompt);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Calling Team</span>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8]"
              >
                {state.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.department})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Task Type</span>
              <select
                value={task}
                onChange={(e) => setTask(e.target.value as TaskType)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8]"
              >
                {state.routingRules.map((r) => (
                  <option key={r.task} value={r.task}>
                    {taskLabel(r.task)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span className="text-xs font-medium text-slate-700">Routing Policy</span>
            <div className="mt-1.5 grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
              {(['cost_optimized', 'balanced', 'quality_first'] as RoutingStrategy[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStrategy(s)}
                  className={`py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    strategy === s
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {strategyLabel(s)}
                </button>
              ))}
            </div>
            {activeRule && (
              <p className="mt-2 text-xs text-slate-500">
                Rule chain: <span className="font-mono text-slate-700">{activeRule.primaryModelId}</span>
                {activeRule.fallbackModelIds.length > 0 && (
                  <>
                    {' '}→ <span className="font-mono text-slate-600">{activeRule.fallbackModelIds.join(' → ')}</span>
                  </>
                )}
              </p>
            )}
          </div>

          <label className="block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Prompt Payload</span>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {prompt.length} / 8000 chars
              </span>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={6}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 leading-relaxed focus:border-[#1D4ED8] font-mono"
              placeholder="Enter prompt text..."
            />
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={simulateTimeout}
              onChange={(e) => setSimulateTimeout(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
            />
            <span className="text-xs text-slate-700">
              Inject timeout on primary provider
              <span className="block text-slate-500 mt-0.5">
                Tests retry backoff, circuit breaker counting, and automatic failover to the next approved model.
              </span>
            </span>
          </label>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setSimulateTimeout(false);
                setPrompt(SAMPLE_PROMPTS[0].prompt);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={handleRun}
              disabled={running}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {running ? 'Routing via Gateway...' : 'Send Through Gateway'}
            </button>
          </div>
        </div>

        {/* Execution Trace & Response */}
        <div className="xl:col-span-7 space-y-5">
          {!result ? (
            <div className="border border-dashed border-slate-300 bg-white rounded-lg p-10 text-center">
              <h2 className="text-sm font-semibold text-slate-900">Ready to route a request</h2>
              <p className="mt-1.5 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Pick a scenario on the left and send it through the gateway. You will see the exact
                PII diff removed before leaving the VPC, the router decision, any retry or failover
                spans, and the committed Trace ID and team chargeback.
              </p>
            </div>
          ) : (
            <>
              {/* Outcome Header */}
              <div className="border border-slate-200 bg-white rounded-lg p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          result.trace.outcome === 'success'
                            ? 'text-[#15803D]'
                            : result.trace.outcome === 'fallback_success'
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]'
                        }`}
                      >
                        {result.trace.outcome === 'success'
                          ? 'Completed'
                          : result.trace.outcome === 'fallback_success'
                            ? 'Recovered via Failover'
                            : result.trace.outcome === 'blocked_safety'
                              ? 'Blocked by Safety Policy'
                              : result.trace.outcome === 'blocked_budget'
                                ? 'Blocked by Budget Cap'
                                : 'Failed'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500">{result.trace.teamName}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500">
                        {result.trace.executionSource === 'live_gemini'
                          ? 'Live Gemini API'
                          : result.trace.executionSource === 'simulated_fault_test'
                            ? 'Fault test → live recovery'
                            : result.trace.executionSource === 'gateway_policy'
                              ? 'Gateway policy'
                              : 'External failover sandbox'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {result.trace.traceId}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyTrace(result.trace.traceId)}
                        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        {copiedId ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenTrace(result.trace.traceId)}
                    className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open in Trace Inspector →
                  </button>
                </div>

                {/* Key Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4">
                  <div>
                    <div className="text-[11px] text-slate-500">Model Version</div>
                    <div className="mt-0.5 text-xs font-mono font-medium text-slate-900 truncate">
                      {result.trace.finalModelVersion}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Tokens (In / Out)</div>
                    <div className="mt-0.5 text-xs font-mono font-medium text-slate-900 tabular-nums">
                      {result.trace.inputTokens} / {result.trace.outputTokens}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Cost Charged</div>
                    <div className="mt-0.5 text-xs font-mono font-medium text-slate-900 tabular-nums">
                      {formatMicroUsd(result.trace.costUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Total Latency</div>
                    <div className="mt-0.5 text-xs font-mono font-medium text-slate-900 tabular-nums">
                      {formatLatency(result.trace.latencyMs)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Response / Error Body */}
              <div className="border border-slate-200 bg-white rounded-lg p-5">
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  {result.outputText ? 'Model Response' : 'Gateway Decision'}
                </div>
                {result.outputText ? (
                  <pre className="whitespace-pre-wrap text-xs font-mono text-slate-800 bg-slate-50 p-3.5 rounded-md border border-slate-200 leading-relaxed">
                    {result.outputText}
                  </pre>
                ) : (
                  <p className="text-xs text-[#B91C1C] bg-red-50 p-3.5 rounded-md border border-red-200">
                    {result.trace.errorMessage || 'No response returned.'}
                  </p>
                )}
              </div>

              {/* PII Safety Diff */}
              <div className="border border-slate-200 bg-white rounded-lg p-5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="text-xs font-semibold text-slate-700">
                    Central Safety Check (Before Upstream Dispatch)
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      result.safety.blocked
                        ? 'text-[#B91C1C]'
                        : result.safety.totalFindings > 0
                          ? 'text-[#B45309]'
                          : 'text-[#15803D]'
                    }`}
                  >
                    {result.safety.blocked
                      ? 'Blocked'
                      : result.safety.totalFindings > 0
                        ? `${result.safety.totalFindings} finding(s) processed`
                        : 'Clean payload'}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-700 bg-slate-50 p-3 rounded-md border border-slate-200 whitespace-pre-wrap leading-relaxed">
                  {result.safety.sanitizedText}
                </p>
                {result.safety.findings.length > 0 && (
                  <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                    {result.safety.findings.map((f) => (
                      <div key={f.ruleId} className="py-2 flex items-center justify-between text-xs">
                        <span className="text-slate-700">
                          {f.ruleName} <span className="text-slate-400">· {f.category}</span>
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {f.count} match(es) · {f.action}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Span Waterfall */}
              <div className="border border-slate-200 bg-white rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs font-semibold text-slate-700">Request Waterfall</div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {result.trace.spans.length} spans · {formatLatency(result.trace.latencyMs)}
                  </div>
                </div>
                <div className="space-y-3">
                  {result.trace.spans.map((span) => {
                    const leftPct = Math.min(96, (span.startOffsetMs / maxSpanEnd) * 100);
                    const widthPct = Math.max(2, (span.durationMs / maxSpanEnd) * 100);
                    const barColor =
                      span.status === 'error'
                        ? 'bg-[#B91C1C]'
                        : span.status === 'warning'
                          ? 'bg-[#B45309]'
                          : span.status === 'skipped'
                            ? 'bg-slate-400'
                            : 'bg-[#1D4ED8]';
                    return (
                      <div key={span.id}>
                        <div className="flex items-center justify-between text-xs mb-1 gap-2">
                          <span className="font-medium text-slate-800 truncate">{span.label}</span>
                          <span className="font-mono text-slate-500 tabular-nums shrink-0">
                            {formatLatency(span.durationMs)}
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-sm overflow-hidden relative">
                          <div
                            className={`h-full rounded-sm ${barColor}`}
                            style={{ marginLeft: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                          />
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{span.detail}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
