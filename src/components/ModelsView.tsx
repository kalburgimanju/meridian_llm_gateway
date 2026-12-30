import { useState } from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import type {
  EvalRun,
  GatewayState,
  ModelApprovalStatus,
  TaskType,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import {
  formatLatency,
  formatRelativeTime,
  formatUsd,
  taskLabel,
} from '../lib/format.ts';

interface ModelsViewProps {
  state: GatewayState;
  onRefreshState: () => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'error') => void;
}

export function ModelsView({ state, onRefreshState, onNotify }: ModelsViewProps) {
  const [evalTask, setEvalTask] = useState<TaskType>('code_generation');
  const currentRule = state.routingRules.find((r) => r.task === evalTask);
  const [candidateId, setCandidateId] = useState<string>('gemini-helium');
  const [runningEval, setRunningEval] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [expandedEvalId, setExpandedEvalId] = useState<string | null>(
    state.evalRuns[0]?.id ?? null
  );

  async function handleStatusChange(modelId: string, status: ModelApprovalStatus) {
    try {
      await api.updateModelStatus(modelId, status);
      await onRefreshState();
      onNotify(`Updated approval status for ${modelId} to ${status}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update model status.', 'error');
    }
  }

  async function handleRunEval() {
    const baselineId = currentRule?.primaryModelId ?? state.models[0].id;
    if (baselineId === candidateId) {
      onNotify('Choose a candidate model different from the current primary.', 'error');
      return;
    }
    setRunningEval(true);
    try {
      const res = await api.runEval({
        task: evalTask,
        baselineModelId: baselineId,
        candidateModelId: candidateId,
      });
      setExpandedEvalId(res.evalRun.id);
      await onRefreshState();
      onNotify(
        `Eval ${res.evalRun.id} completed (${res.evalRun.verdict.toUpperCase()} recommendation).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Eval run failed.', 'error');
    } finally {
      setRunningEval(false);
    }
  }

  async function handlePromote(evalRun: EvalRun) {
    setPromotingId(evalRun.id);
    try {
      await api.promoteEval(evalRun.id);
      await onRefreshState();
      onNotify(
        `Promoted ${evalRun.candidateModelVersion} as primary for ${taskLabel(evalRun.task)}. All 15 teams updated.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to promote model.', 'error');
    } finally {
      setPromotingId(null);
    }
  }

  function usageCount(modelId: string): number {
    return state.routingRules.filter((r) => r.primaryModelId === modelId).length;
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Approved Models & Evals
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Switching models is a config change backed by an eval run—no SDK migrations or coordinated releases across 15 teams.
        </p>
      </div>

      {/* Eval & Promotion Workflow */}
      <section className="border border-slate-200 bg-white rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Run Side-by-Side Model Eval</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Compare the task&apos;s current primary model against a candidate on quality, latency, and projected monthly savings across all 15 teams.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Task Family</span>
            <select
              value={evalTask}
              onChange={(e) => setEvalTask(e.target.value as TaskType)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              {state.routingRules.map((r) => (
                <option key={r.task} value={r.task}>
                  {taskLabel(r.task)}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="text-xs font-medium text-slate-700">Current Primary (Baseline)</span>
            <div className="mt-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-700 truncate">
              {currentRule?.primaryModelId}
            </div>
          </div>
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Candidate Model</span>
            <select
              value={candidateId}
              onChange={(e) => setCandidateId(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
            >
              {state.models
                .filter((m) => m.id !== currentRule?.primaryModelId && m.status !== 'deprecated')
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} ({m.providerName})
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleRunEval}
            disabled={runningEval}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {runningEval ? 'Running Eval...' : 'Run Eval Suite'}
          </button>
        </div>
      </section>

      {/* Eval Run History & Promotion */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Evaluation Runs</h2>
        <div className="space-y-3">
          {state.evalRuns.map((run) => {
            const expanded = expandedEvalId === run.id;
            const verdictColor =
              run.verdict === 'promote'
                ? 'text-[#15803D]'
                : run.verdict === 'review'
                  ? 'text-[#B45309]'
                  : 'text-[#B91C1C]';
            return (
              <div key={run.id} className="border border-slate-200 bg-white rounded-lg overflow-hidden">
                <div className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-mono font-semibold text-slate-900">{run.id}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-medium text-slate-800">{taskLabel(run.task)}</span>
                      <span className="text-slate-300">·</span>
                      <span className={`font-semibold ${verdictColor}`}>
                        {run.status === 'promoted'
                          ? 'Promoted to Production'
                          : run.verdict === 'promote'
                            ? 'Recommended: Promote'
                            : run.verdict === 'review'
                              ? 'Review Trade-offs'
                              : 'Hold'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500">{formatRelativeTime(run.createdAt)}</span>
                    </div>
                    <div className="mt-1.5 text-xs font-mono text-slate-600">
                      {run.baselineModelVersion} → <strong className="text-slate-900">{run.candidateModelVersion}</strong>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                      <span>
                        Quality: {run.baselineQualityAvg} → <strong className="text-slate-900">{run.candidateQualityAvg}</strong>
                      </span>
                      <span>
                        Latency: {formatLatency(run.baselineLatencyMs)} → <strong className="text-slate-900">{formatLatency(run.candidateLatencyMs)}</strong>
                      </span>
                      <span>
                        Est. savings:{' '}
                        <strong className={run.projectedMonthlySavingsUsd >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'}>
                          {run.projectedMonthlySavingsUsd >= 0
                            ? `${formatUsd(run.projectedMonthlySavingsUsd, 0)}/mo`
                            : `-${formatUsd(Math.abs(run.projectedMonthlySavingsUsd), 0)}/mo`}
                        </strong>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedEvalId(expanded ? null : run.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      {expanded ? 'Hide Cases' : `Inspect ${run.caseResults.length} Cases`}
                    </button>
                    {run.status !== 'promoted' && (
                      <button
                        type="button"
                        onClick={() => handlePromote(run)}
                        disabled={promotingId === run.id}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        {promotingId === run.id ? 'Promoting...' : 'Promote Model'}
                      </button>
                    )}
                  </div>
                </div>
                {expanded && (
                  <div className="border-t border-slate-200 bg-slate-50 divide-y divide-slate-200">
                    {run.caseResults.map((c, idx) => (
                      <div key={idx} className="px-5 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
                        <div className="lg:col-span-3">
                          <div className="font-semibold text-slate-900">{c.caseName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {c.executionSource === 'live_gemini' ? 'Live Gemini eval' : 'Benchmark rubric'}
                          </div>
                        </div>
                        <div className="lg:col-span-4">
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            Baseline · {c.baselineScore}/100 · {formatLatency(c.baselineLatencyMs)}
                          </div>
                          <p className="mt-1 text-slate-700 leading-relaxed">{c.baselineOutput}</p>
                        </div>
                        <div className="lg:col-span-5">
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            Candidate · {c.candidateScore}/100 · {formatLatency(c.candidateLatencyMs)}
                          </div>
                          <p className="mt-1 text-slate-900 leading-relaxed">{c.candidateOutput}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Approved Model Catalog */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Approved Model Allowlist</h2>
        <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Model & Version</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Provider</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Tier</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">In / Out ($ per 1M)</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Latency</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Context</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Primary Rules</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Catalog Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {state.models.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{m.displayName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{m.version}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {m.providerName}
                      {m.executionMode === 'live_gemini' && (
                        <span className="ml-1.5 text-[11px] text-[#15803D]">· live</span>
                      )}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-600 whitespace-nowrap">
                      {m.tier}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      ${m.inputCostPer1M.toFixed(2)} / ${m.outputCostPer1M.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatLatency(m.medianLatencyMs)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {m.contextWindow}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {usageCount(m.id)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <select
                        value={m.status}
                        onChange={(e) =>
                          handleStatusChange(m.id, e.target.value as ModelApprovalStatus)
                        }
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                      >
                        <option value="approved">Approved</option>
                        <option value="candidate">Candidate</option>
                        <option value="deprecated">Deprecated</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
