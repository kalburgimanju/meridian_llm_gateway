import { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import type {
  GatewayState,
  ProviderConfig,
  RoutingRule,
  RoutingStrategy,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatLatency, formatRelativeTime, strategyLabel, taskLabel } from '../lib/format.ts';

interface RoutingViewProps {
  state: GatewayState;
  onRefreshState: () => Promise<void>;
  onToggleOutage: (provider: ProviderConfig) => Promise<void>;
  busyProviderId: string | null;
  onNotify: (message: string, tone?: 'info' | 'error') => void;
}

export function RoutingView({
  state,
  onRefreshState,
  onToggleOutage,
  busyProviderId,
  onNotify,
}: RoutingViewProps) {
  const [drafts, setDrafts] = useState<Record<string, Partial<RoutingRule>>>({});
  const [savingTask, setSavingTask] = useState<string | null>(null);
  const [editingBreaker, setEditingBreaker] = useState<Record<string, { threshold: number; cooldown: number }>>({});

  const selectableModels = state.models.filter((m) => m.status !== 'deprecated');

  function getRuleValue(rule: RoutingRule): RoutingRule {
    return { ...rule, ...(drafts[rule.task] ?? {}) };
  }

  function updateDraft(task: string, patch: Partial<RoutingRule>) {
    setDrafts((prev) => ({
      ...prev,
      [task]: { ...(prev[task] ?? {}), ...patch },
    }));
  }

  async function handleSaveRule(rule: RoutingRule) {
    const merged = getRuleValue(rule);
    setSavingTask(rule.task);
    try {
      await api.updateRoutingRule(rule.task, {
        strategy: merged.strategy,
        primaryModelId: merged.primaryModelId,
        fallbackModelIds: merged.fallbackModelIds.filter((id) => id !== merged.primaryModelId),
        timeoutMs: Number(merged.timeoutMs),
        maxRetries: Number(merged.maxRetries),
        maxCostPer1KTokens: Number(merged.maxCostPer1KTokens),
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[rule.task];
        return next;
      });
      await onRefreshState();
      onNotify(`Saved routing rule for ${taskLabel(rule.task)}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save routing rule.', 'error');
    } finally {
      setSavingTask(null);
    }
  }

  async function handleResetBreaker(provider: ProviderConfig) {
    try {
      await api.resetProviderBreaker(provider.id);
      await onRefreshState();
      onNotify(`Circuit breaker closed for ${provider.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reset breaker.', 'error');
    }
  }

  async function handleSaveBreaker(provider: ProviderConfig) {
    const ed = editingBreaker[provider.id];
    if (!ed) return;
    try {
      await api.updateBreakerConfig(provider.id, {
        failureThreshold: ed.threshold,
        cooldownSeconds: ed.cooldown,
      });
      setEditingBreaker((prev) => {
        const next = { ...prev };
        delete next[provider.id];
        return next;
      });
      await onRefreshState();
      onNotify(`Updated circuit breaker policy for ${provider.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update breaker policy.', 'error');
    }
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Routing & Resilience
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Configure task-to-model routing, ordered fallback chains, per-attempt timeouts, retry
          counts, and provider circuit breakers.
        </p>
      </div>

      {/* Circuit Breaker Grid */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Provider Circuit Breakers</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            When consecutive failures reach the threshold, traffic fails over immediately without waiting for timeouts.
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-lg divide-y divide-slate-200">
          {state.providers.map((provider) => {
            const isOpen = provider.breakerState === 'open';
            const isHalf = provider.breakerState === 'half_open';
            const ed = editingBreaker[provider.id] ?? {
              threshold: provider.failureThreshold,
              cooldown: provider.cooldownSeconds,
            };
            const isDirty = Boolean(editingBreaker[provider.id]);

            return (
              <div
                key={provider.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-sm font-semibold text-slate-900">{provider.name}</span>
                    <span className="text-slate-300">·</span>
                    <span
                      className={`text-xs font-mono font-semibold ${
                        isOpen
                          ? 'text-[#B91C1C]'
                          : isHalf
                            ? 'text-[#B45309]'
                            : 'text-[#15803D]'
                      }`}
                    >
                      {isOpen ? 'OPEN (Tripped)' : isHalf ? 'HALF-OPEN (Probing)' : 'CLOSED (Healthy)'}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs text-slate-500 font-mono">{provider.region}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                    <span>Latency: {formatLatency(provider.avgLatencyMs)}</span>
                    <span>Error rate: {provider.errorRatePercent}%</span>
                    <span>Uptime: {provider.uptimePercent}%</span>
                    <span>
                      Failures: {provider.consecutiveFailures} / {provider.failureThreshold}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span>Trip at</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={ed.threshold}
                      onChange={(e) =>
                        setEditingBreaker((prev) => ({
                          ...prev,
                          [provider.id]: { ...ed, threshold: Number(e.target.value) || 1 },
                        }))
                      }
                      className="w-14 rounded border border-slate-300 px-2 py-1 text-xs font-mono tabular-nums text-slate-900"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span>Cooldown(s)</span>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={ed.cooldown}
                      onChange={(e) =>
                        setEditingBreaker((prev) => ({
                          ...prev,
                          [provider.id]: { ...ed, cooldown: Number(e.target.value) || 30 },
                        }))
                      }
                      className="w-16 rounded border border-slate-300 px-2 py-1 text-xs font-mono tabular-nums text-slate-900"
                    />
                  </label>
                  {isDirty && (
                    <button
                      type="button"
                      onClick={() => handleSaveBreaker(provider)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Save Policy
                    </button>
                  )}
                  {isOpen && !provider.simulatedOutage && (
                    <button
                      type="button"
                      onClick={() => handleResetBreaker(provider)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Close Breaker
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleOutage(provider)}
                    disabled={busyProviderId === provider.id}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      provider.simulatedOutage
                        ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                        : 'border-red-200 bg-white text-[#B91C1C] hover:bg-red-50'
                    }`}
                  >
                    {busyProviderId === provider.id
                      ? 'Updating...'
                      : provider.simulatedOutage
                        ? 'Restore Provider'
                        : 'Simulate Outage'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Task Routing Rules Matrix */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Task & Cost Routing Rules</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Changes apply immediately across all 15 teams without requiring SDK or code updates.
          </p>
        </div>

        <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Task</th>
                  <th className="py-3 px-4 whitespace-nowrap">Strategy</th>
                  <th className="py-3 px-4 whitespace-nowrap">Primary Model</th>
                  <th className="py-3 px-4 whitespace-nowrap">Fallback Model</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Timeout (ms)</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Retries</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {state.routingRules.map((rule) => {
                  const val = getRuleValue(rule);
                  const isDirty = Boolean(drafts[rule.task]);
                  const fallback1 = val.fallbackModelIds[0] ?? '';
                  return (
                    <tr key={rule.task} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 align-top min-w-[190px]">
                        <div className="font-semibold text-slate-900">{rule.label}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {rule.description}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          Updated {formatRelativeTime(rule.updatedAt)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <select
                          value={val.strategy}
                          onChange={(e) =>
                            updateDraft(rule.task, { strategy: e.target.value as RoutingStrategy })
                          }
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          {(['cost_optimized', 'balanced', 'quality_first'] as RoutingStrategy[]).map(
                            (s) => (
                              <option key={s} value={s}>
                                {strategyLabel(s)}
                              </option>
                            )
                          )}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <select
                          value={val.primaryModelId}
                          onChange={(e) =>
                            updateDraft(rule.task, { primaryModelId: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                        >
                          {selectableModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.displayName}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <select
                          value={fallback1}
                          onChange={(e) => {
                            const picked = e.target.value;
                            const rest = val.fallbackModelIds.slice(1).filter((id) => id !== picked && id !== val.primaryModelId);
                            updateDraft(rule.task, {
                              fallbackModelIds: picked ? [picked, ...rest] : rest,
                            });
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                        >
                          {selectableModels
                            .filter((m) => m.id !== val.primaryModelId)
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.displayName}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        <input
                          type="number"
                          step={500}
                          min={1000}
                          max={60000}
                          value={val.timeoutMs}
                          onChange={(e) =>
                            updateDraft(rule.task, { timeoutMs: Number(e.target.value) || 8000 })
                          }
                          className="w-20 text-right rounded border border-slate-300 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                        />
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        <input
                          type="number"
                          min={0}
                          max={5}
                          value={val.maxRetries}
                          onChange={(e) =>
                            updateDraft(rule.task, { maxRetries: Number(e.target.value) || 0 })
                          }
                          className="w-14 text-right rounded border border-slate-300 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                        />
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        <button
                          type="button"
                          onClick={() => handleSaveRule(rule)}
                          disabled={!isDirty || savingTask === rule.task}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            isDirty
                              ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer'
                              : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                          {savingTask === rule.task ? 'Saving...' : 'Save'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
