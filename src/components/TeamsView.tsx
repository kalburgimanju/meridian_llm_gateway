import { useMemo, useState } from 'react';
import { CheckCircle2, Search, X } from 'lucide-react';
import type { GatewayState, TeamBudget } from '../shared/types.ts';
import { api } from '../lib/api.ts';
import {
  formatCompactTokens,
  formatNumber,
  formatRelativeTime,
  formatUsd,
  taskLabel,
} from '../lib/format.ts';

interface TeamsViewProps {
  state: GatewayState;
  onRefreshState: () => Promise<void>;
  onAckAlert: (alertId: string) => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'error') => void;
}

type SortKey = 'spend' | 'utilization' | 'tokens' | 'requests' | 'name';

export function TeamsView({
  state,
  onRefreshState,
  onAckAlert,
  onNotify,
}: TeamsViewProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'attention' | 'hard_cap'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('utilization');
  const [editingTeam, setEditingTeam] = useState<TeamBudget | null>(null);
  const [draftBudget, setDraftBudget] = useState(2000);
  const [draftThreshold, setDraftThreshold] = useState(80);
  const [draftHardCap, setDraftHardCap] = useState(false);
  const [saving, setSaving] = useState(false);

  const openAlerts = state.alerts.filter((a) => !a.acknowledged);
  const totalSpend = state.teams.reduce((s, t) => s + t.monthlySpendUsd, 0);
  const totalBudget = state.teams.reduce((s, t) => s + t.monthlyBudgetUsd, 0);
  const teamsOverAlert = state.teams.filter(
    (t) => t.monthlyBudgetUsd > 0 && (t.monthlySpendUsd / t.monthlyBudgetUsd) * 100 >= t.alertThresholdPercent
  ).length;

  const filteredTeams = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...state.teams]
      .filter((t) => {
        if (q) {
          const hit =
            t.name.toLowerCase().includes(q) ||
            t.department.toLowerCase().includes(q) ||
            t.owner.toLowerCase().includes(q);
          if (!hit) return false;
        }
        const pct = t.monthlyBudgetUsd > 0 ? (t.monthlySpendUsd / t.monthlyBudgetUsd) * 100 : 0;
        if (filterMode === 'attention') return pct >= t.alertThresholdPercent;
        if (filterMode === 'hard_cap') return t.hardCapEnabled;
        return true;
      })
      .sort((a, b) => {
        switch (sortKey) {
          case 'spend':
            return b.monthlySpendUsd - a.monthlySpendUsd;
          case 'tokens':
            return (b.inputTokensMonth + b.outputTokensMonth) - (a.inputTokensMonth + a.outputTokensMonth);
          case 'requests':
            return b.requestsMonth - a.requestsMonth;
          case 'name':
            return a.name.localeCompare(b.name);
          case 'utilization':
          default: {
            const pa = a.monthlyBudgetUsd > 0 ? a.monthlySpendUsd / a.monthlyBudgetUsd : 0;
            const pb = b.monthlyBudgetUsd > 0 ? b.monthlySpendUsd / b.monthlyBudgetUsd : 0;
            return pb - pa;
          }
        }
      });
  }, [state.teams, query, filterMode, sortKey]);

  const topChartTeams = useMemo(
    () =>
      [...state.teams]
        .sort((a, b) => b.monthlySpendUsd - a.monthlySpendUsd)
        .slice(0, 8),
    [state.teams]
  );
  const maxBarBudget = Math.max(
    1,
    ...topChartTeams.map((t) => Math.max(t.monthlyBudgetUsd, t.monthlySpendUsd))
  );

  function openEditor(team: TeamBudget) {
    setEditingTeam(team);
    setDraftBudget(team.monthlyBudgetUsd);
    setDraftThreshold(team.alertThresholdPercent);
    setDraftHardCap(team.hardCapEnabled);
  }

  async function handleSaveBudget() {
    if (!editingTeam) return;
    setSaving(true);
    try {
      await api.updateTeamBudget(editingTeam.id, {
        monthlyBudgetUsd: draftBudget,
        alertThresholdPercent: draftThreshold,
        hardCapEnabled: draftHardCap,
      });
      await onRefreshState();
      onNotify(`Updated budget policy for ${editingTeam.name}.`);
      setEditingTeam(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update budget.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Teams & Budgets
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Real-time token metering, USD chargeback, warning thresholds, and hard spend caps across all 15 teams.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums shrink-0">
          <span>
            Spend <strong className="text-slate-900">{formatUsd(totalSpend, 0)}</strong> / {formatUsd(totalBudget, 0)}
          </span>
          <span className="text-slate-300">·</span>
          <span>{teamsOverAlert} at/above alert</span>
        </div>
      </div>

      {/* Top 8 Spend vs Budget Comparison Chart */}
      <section className="border border-slate-200 bg-white rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-900">Highest Spend Teams vs Monthly Budget</h2>
          <div className="flex items-center gap-4 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#1D4ED8] inline-block" /> Nominal
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#B45309] inline-block" /> Alert (&ge;80%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#B91C1C] inline-block" /> Over Budget
            </span>
          </div>
        </div>
        <div className="space-y-3">
          {topChartTeams.map((team) => {
            const pct = team.monthlyBudgetUsd > 0 ? (team.monthlySpendUsd / team.monthlyBudgetUsd) * 100 : 0;
            const spendWidth = Math.min(100, (team.monthlySpendUsd / maxBarBudget) * 100);
            const budgetMarker = Math.min(100, (team.monthlyBudgetUsd / maxBarBudget) * 100);
            const barClass =
              pct >= 100
                ? 'bg-[#B91C1C]'
                : pct >= team.alertThresholdPercent
                  ? 'bg-[#B45309]'
                  : 'bg-[#1D4ED8]';
            return (
              <div key={team.id} className="grid grid-cols-12 gap-3 items-center text-xs">
                <div className="col-span-4 sm:col-span-3 truncate font-medium text-slate-800">
                  {team.name}
                </div>
                <div className="col-span-5 sm:col-span-7 relative h-4 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className={`h-full ${barClass} transition-all`}
                    style={{ width: `${Math.max(1, spendWidth)}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/70"
                    style={{ left: `${budgetMarker}%` }}
                    title={`Budget cap: ${formatUsd(team.monthlyBudgetUsd, 0)}`}
                  />
                </div>
                <div className="col-span-3 sm:col-span-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                  {formatUsd(team.monthlySpendUsd, 0)} / {formatUsd(team.monthlyBudgetUsd, 0)}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Open Alerts Strip */}
      {openAlerts.length > 0 && (
        <section className="border border-slate-200 bg-white rounded-lg divide-y divide-slate-200">
          {openAlerts.map((alert) => (
            <div
              key={alert.id}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
            >
              <div>
                <span className="font-semibold text-slate-900">{alert.teamName}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span
                  className={`font-medium ${
                    alert.severity === 'critical' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                  }`}
                >
                  {alert.severity === 'critical' ? 'Over 100%' : 'Threshold warning'}
                </span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-slate-600">{alert.message}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-slate-400">{formatRelativeTime(alert.createdAt)}</span>
              </div>
              <button
                type="button"
                onClick={() => onAckAlert(alert.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Acknowledge
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team, department, or owner..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-300 bg-white w-64 text-slate-900"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                ['all', `All (${state.teams.length})`],
                ['attention', `At Alert (${teamsOverAlert})`],
                ['hard_cap', 'Hard Cap'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  filterMode === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
          <span>Sort by</span>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          >
            <option value="utilization">Budget Utilization</option>
            <option value="spend">Monthly Spend</option>
            <option value="tokens">Token Volume</option>
            <option value="requests">Request Count</option>
            <option value="name">Team Name</option>
          </select>
        </label>
      </div>

      {/* 15-Team High-Density Table */}
      <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Team</th>
                <th className="py-2.5 px-4 whitespace-nowrap">API Key</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Default Task</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Requests</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Tokens (In/Out)</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Spend / Budget</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Utilization</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Policy</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredTeams.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No teams match your current search or filter.
                  </td>
                </tr>
              ) : (
                filteredTeams.map((team) => {
                  const pct =
                    team.monthlyBudgetUsd > 0
                      ? Math.round((team.monthlySpendUsd / team.monthlyBudgetUsd) * 100)
                      : 0;
                  const statusColor =
                    pct >= 100
                      ? 'text-[#B91C1C] font-semibold'
                      : pct >= team.alertThresholdPercent
                        ? 'text-[#B45309] font-semibold'
                        : 'text-[#15803D]';
                  return (
                    <tr key={team.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{team.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {team.department} · {team.owner}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {team.apiKeyPrefix}…
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {taskLabel(team.defaultTask)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatNumber(team.requestsMonth)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCompactTokens(team.inputTokensMonth)} /{' '}
                        {formatCompactTokens(team.outputTokensMonth)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatUsd(team.monthlySpendUsd)} / {formatUsd(team.monthlyBudgetUsd, 0)}
                      </td>
                      <td className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${statusColor}`}>
                        {pct}%
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {team.hardCapEnabled ? 'Hard cap' : 'Soft alert'} · {team.alertThresholdPercent}%
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditor(team)}
                          className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          Configure
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Budget Editor Drawer */}
      {editingTeam && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30">
          <div className="w-full max-w-md bg-white h-full border-l border-slate-200 p-6 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-5">
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{editingTeam.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {editingTeam.department} · Owner: {editingTeam.owner}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingTeam(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Close budget editor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4 py-3 border-b border-slate-200 text-xs">
                <div>
                  <div className="text-slate-500">Current Spend</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {formatUsd(editingTeam.monthlySpendUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">PII Redactions (30d)</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {formatNumber(editingTeam.piiRedactionsMonth)}
                  </div>
                </div>
              </div>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">Monthly Budget (USD)</span>
                <input
                  type="number"
                  min={100}
                  max={250000}
                  step={100}
                  value={draftBudget}
                  onChange={(e) => setDraftBudget(Number(e.target.value) || 100)}
                  className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  Alert Threshold ({draftThreshold}%)
                </span>
                <input
                  type="range"
                  min={50}
                  max={100}
                  value={draftThreshold}
                  onChange={(e) => setDraftThreshold(Number(e.target.value))}
                  className="mt-2 w-full accent-[#1D4ED8]"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-1">
                  <span>50%</span>
                  <span>80%</span>
                  <span>100%</span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-2">
                <input
                  type="checkbox"
                  checked={draftHardCap}
                  onChange={(e) => setDraftHardCap(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
                />
                <span className="text-xs text-slate-700">
                  Enforce hard cap at 100%
                  <span className="block text-slate-500 mt-0.5">
                    When enabled, the gateway rejects new calls for this team until the budget is raised or the month resets.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingTeam(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveBudget}
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Budget Policy'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
