import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { TraceLog } from '../shared/types.ts';
import { formatLatency, formatMicroUsd, strategyLabel, taskLabel } from '../lib/format.ts';

interface TraceInspectorDrawerProps {
  trace: TraceLog | null;
  onClose: () => void;
}

export function TraceInspectorDrawer({ trace, onClose }: TraceInspectorDrawerProps) {
  const [copiedKey, setCopiedKey] = useState<'id' | 'curl' | null>(null);

  if (!trace) return null;

  const maxSpanEnd = Math.max(
    1,
    ...trace.spans.map((s) => s.startOffsetMs + s.durationMs)
  );

  const curlSnippet = `curl -X POST /api/gateway/complete \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(
    {
      teamId: trace.teamId,
      task: trace.task,
      strategy: trace.strategy,
      prompt: 'Summarize this customer escalation safely.',
    },
    null,
    2
  )}'`;

  function handleCopy(text: string, which: 'id' | 'curl') {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(which);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-200 pb-4 gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-slate-900">
                {trace.traceId}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(trace.traceId, 'id')}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {copiedKey === 'id' ? (
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'id' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {trace.teamName} · {taskLabel(trace.task)} · {strategyLabel(trace.strategy)} ·{' '}
              {new Date(trace.timestamp).toLocaleString()}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Close trace inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-b border-slate-200 pb-5 text-xs">
          <div>
            <div className="text-slate-500">Outcome</div>
            <div
              className={`mt-0.5 font-semibold ${
                trace.outcome === 'success'
                  ? 'text-[#15803D]'
                  : trace.outcome === 'fallback_success'
                    ? 'text-[#B45309]'
                    : 'text-[#B91C1C]'
              }`}
            >
              {trace.outcome === 'success'
                ? 'Success'
                : trace.outcome === 'fallback_success'
                  ? 'Recovered via Failover'
                  : trace.outcome === 'blocked_safety'
                    ? 'Blocked (Safety)'
                    : trace.outcome === 'blocked_budget'
                      ? 'Blocked (Budget)'
                      : 'Failed'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Model Version</div>
            <div className="mt-0.5 font-mono font-medium text-slate-900 break-all">
              {trace.finalModelVersion}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Provider</div>
            <div className="mt-0.5 font-medium text-slate-900">{trace.finalProviderName}</div>
          </div>
          <div>
            <div className="text-slate-500">Tokens (In / Out)</div>
            <div className="mt-0.5 font-mono tabular-nums text-slate-900">
              {trace.inputTokens} / {trace.outputTokens}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Chargeback Cost</div>
            <div className="mt-0.5 font-mono tabular-nums text-slate-900">
              {formatMicroUsd(trace.costUsd)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Latency / Retries</div>
            <div className="mt-0.5 font-mono tabular-nums text-slate-900">
              {formatLatency(trace.latencyMs)} · {trace.retryCount} retries
            </div>
          </div>
        </div>

        {/* Span Waterfall */}
        <div>
          <h3 className="text-xs font-semibold text-slate-900 mb-3">Execution Waterfall</h3>
          <div className="space-y-3">
            {trace.spans.map((span) => {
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
                    <span className="font-medium text-slate-800">{span.label}</span>
                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                      {formatLatency(span.durationMs)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className={`h-full rounded-sm ${barColor}`}
                      style={{
                        marginLeft: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{span.detail}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sanitized Payload & Response */}
        <div className="space-y-3 border-t border-slate-200 pt-5">
          <div>
            <div className="text-xs font-semibold text-slate-800 mb-1.5">
              Sanitized Prompt Snapshot
            </div>
            <pre className="whitespace-pre-wrap text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3">
              {trace.sanitizedPromptPreview || trace.promptPreview}
            </pre>
          </div>
          {trace.responsePreview ? (
            <div>
              <div className="text-xs font-semibold text-slate-800 mb-1.5">Response Preview</div>
              <pre className="whitespace-pre-wrap text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3">
                {trace.responsePreview}
              </pre>
            </div>
          ) : null}
          {trace.errorMessage ? (
            <div>
              <div className="text-xs font-semibold text-[#B91C1C] mb-1.5">Error Detail</div>
              <p className="text-xs text-[#B91C1C] bg-red-50 border border-red-200 rounded-md p-3">
                {trace.errorMessage}
              </p>
            </div>
          ) : null}
        </div>

        {/* Replay Snippet */}
        <div className="border-t border-slate-200 pt-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-800">Single Gateway Replay (cURL)</span>
            <button
              type="button"
              onClick={() => handleCopy(curlSnippet, 'curl')}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              {copiedKey === 'curl' ? (
                <Check className="w-3.5 h-3.5 text-[#15803D]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'curl' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto text-[11px] font-mono bg-[#0F172A] text-slate-100 rounded-md p-3.5 leading-relaxed">
            {curlSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
