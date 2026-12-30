import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { GatewayState, TraceLog } from '../shared/types.ts';
import {
  formatLatency,
  formatMicroUsd,
  formatRelativeTime,
  taskLabel,
} from '../lib/format.ts';

interface TracesViewProps {
  state: GatewayState;
  onSelectTrace: (trace: TraceLog) => void;
}

export function TracesView({ state, onSelectTrace }: TracesViewProps) {
  const [query, setQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'success' | 'fallback' | 'blocked'>('all');

  const filteredTraces = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.traces.filter((tr) => {
      if (q) {
        const hit =
          tr.traceId.toLowerCase().includes(q) ||
          tr.teamName.toLowerCase().includes(q) ||
          tr.finalModelVersion.toLowerCase().includes(q) ||
          tr.promptPreview.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (outcomeFilter === 'success') return tr.outcome === 'success';
      if (outcomeFilter === 'fallback') return tr.outcome === 'fallback_success';
      if (outcomeFilter === 'blocked')
        return tr.outcome === 'blocked_safety' || tr.outcome === 'blocked_budget' || tr.outcome === 'failed';
      return true;
    });
  }, [state.traces, query, outcomeFilter]);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Trace Logs
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Audit record of every call across all 15 teams with pinned model version, unique Trace ID, safety action, tokens, and USD cost.
        </p>
      </div>

      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Trace ID, team, or model version..."
            className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-300 bg-white w-72 text-slate-900"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start">
          {(
            [
              ['all', `All (${state.traces.length})`],
              ['success', 'Direct'],
              ['fallback', 'Failovers'],
              ['blocked', 'Blocked / Failed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setOutcomeFilter(key)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                outcomeFilter === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Trace ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Team</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Task</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Model Version</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Tokens</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Cost</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Latency</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Safety</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Outcome</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredTraces.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    No traces match your search filter.
                  </td>
                </tr>
              ) : (
                filteredTraces.map((tr) => {
                  const outcomeColor =
                    tr.outcome === 'success'
                      ? 'text-[#15803D]'
                      : tr.outcome === 'fallback_success'
                        ? 'text-[#B45309]'
                        : 'text-[#B91C1C]';
                  const outcomeText =
                    tr.outcome === 'success'
                      ? 'Success'
                      : tr.outcome === 'fallback_success'
                        ? 'Failover OK'
                        : tr.outcome === 'blocked_safety'
                          ? 'Blocked (Safety)'
                          : tr.outcome === 'blocked_budget'
                            ? 'Blocked (Budget)'
                            : 'Failed';
                  return (
                    <tr
                      key={tr.traceId}
                      onClick={() => onSelectTrace(tr)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono text-[11px] font-medium text-[#1D4ED8] whitespace-nowrap">
                        {tr.traceId}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900 whitespace-nowrap">
                        {tr.teamName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {taskLabel(tr.task)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {tr.finalModelVersion}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {tr.totalTokens}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatMicroUsd(tr.costUsd)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatLatency(tr.latencyMs)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {tr.safetyAction === 'clean'
                          ? 'Clean'
                          : tr.safetyAction === 'redacted'
                            ? `Redacted (${tr.piiCount})`
                            : tr.safetyAction === 'blocked'
                              ? 'Blocked'
                              : `Audited (${tr.piiCount})`}
                      </td>
                      <td className={`py-2.5 px-4 font-medium whitespace-nowrap ${outcomeColor}`}>
                        {outcomeText}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-400 whitespace-nowrap tabular-nums">
                        {formatRelativeTime(tr.timestamp)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
