import { useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import type { GatewayState, SafetyAction, SafetyInspectionResult, SafetyRule } from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatNumber } from '../lib/format.ts';

interface SafetyViewProps {
  state: GatewayState;
  onRefreshState: () => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'error') => void;
}

const DEFAULT_SAMPLE =
  'Please escalate ticket for Priya Nair (priya.nair@corp.example, phone 650-555-0148, SSN 900-42-1182, internal node 10.24.18.7).';

export function SafetyView({ state, onRefreshState, onNotify }: SafetyViewProps) {
  const [sampleText, setSampleText] = useState(DEFAULT_SAMPLE);
  const [inspection, setInspection] = useState<SafetyInspectionResult | null>(null);
  const [testing, setTesting] = useState(false);

  const [newName, setNewName] = useState('');
  const [newPattern, setNewPattern] = useState('');
  const [newReplacement, setNewReplacement] = useState('[INTERNAL_ID]');
  const [newAction, setNewAction] = useState<SafetyAction>('redact');
  const [creating, setCreating] = useState(false);

  const totalTriggers = state.safetyRules.reduce((s, r) => s + r.triggersMonth, 0);
  const enabledCount = state.safetyRules.filter((r) => r.enabled).length;

  async function handleRunTest() {
    setTesting(true);
    try {
      const res = await api.testSafety(sampleText);
      setInspection(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Safety test failed.', 'error');
    } finally {
      setTesting(false);
    }
  }

  async function handleToggleRule(rule: SafetyRule) {
    try {
      await api.updateSafetyRule(rule.id, { enabled: !rule.enabled });
      await onRefreshState();
      onNotify(`${rule.name} ${rule.enabled ? 'disabled' : 'enabled'} across all 15 teams.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update rule.', 'error');
    }
  }

  async function handleActionChange(rule: SafetyRule, action: SafetyAction) {
    try {
      await api.updateSafetyRule(rule.id, { action });
      await onRefreshState();
      onNotify(`Set ${rule.name} action to "${action}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update rule action.', 'error');
    }
  }

  async function handleCreateCustomRule(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newPattern.trim()) {
      onNotify('Provide both a rule name and regex pattern.', 'error');
      return;
    }
    setCreating(true);
    try {
      await api.createSafetyRule({
        name: newName,
        customPattern: newPattern,
        replacement: newReplacement,
        action: newAction,
      });
      setNewName('');
      setNewPattern('');
      await onRefreshState();
      onNotify(`Added custom guardrail "${newName}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create rule.', 'error');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Safety & PII Guardrails
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Enforced once inside the gateway before any prompt leaves the network—replacing 15 duplicate team implementations.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600 tabular-nums shrink-0">
          {enabledCount} active rules · {formatNumber(totalTriggers)} matches handled (30d)
        </div>
      </div>

      {/* Live Policy Tester */}
      <section className="border border-slate-200 bg-white rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Live Redaction Tester</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Uses the exact backend inspection engine executed on <span className="font-mono">/api/gateway/complete</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunTest}
            disabled={testing}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {testing ? 'Inspecting...' : 'Run Safety Check'}
          </button>
        </div>

        <textarea
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          rows={3}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 leading-relaxed"
        />

        {inspection && (
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">Sanitized Output Sent to Provider</span>
              <span
                className={`font-medium ${
                  inspection.blocked
                    ? 'text-[#B91C1C]'
                    : inspection.totalFindings > 0
                      ? 'text-[#B45309]'
                      : 'text-[#15803D]'
                }`}
              >
                {inspection.blocked
                  ? 'Blocked before dispatch'
                  : inspection.totalFindings > 0
                    ? `${inspection.totalFindings} finding(s) detected`
                    : 'No sensitive matches'}
              </span>
            </div>
            <pre className="whitespace-pre-wrap text-xs font-mono bg-slate-50 border border-slate-200 rounded-md p-3 text-slate-800">
              {inspection.sanitizedText}
            </pre>
            {inspection.findings.length > 0 && (
              <div className="divide-y divide-slate-100 text-xs">
                {inspection.findings.map((f) => (
                  <div key={f.ruleId} className="py-1.5 flex items-center justify-between">
                    <span className="text-slate-700">
                      {f.ruleName} <span className="text-slate-400">· {f.samples.join(', ')}</span>
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {f.count} match(es) · {f.action}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Active Policy Table */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Central Guardrail Policies</h2>
        <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Policy</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Replacement Token</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Action</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">30d Triggers</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {state.safetyRules.map((rule) => (
                  <tr key={rule.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 min-w-[260px]">
                      <div className="font-semibold text-slate-900">
                        {rule.name}
                        <span className="ml-2 font-normal text-slate-400">· {rule.category}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{rule.description}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {rule.action === 'redact' ? rule.replacement : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        value={rule.action}
                        onChange={(e) => handleActionChange(rule, e.target.value as SafetyAction)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                      >
                        <option value="redact">Redact</option>
                        <option value="block">Block</option>
                        <option value="audit">Audit only</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatNumber(rule.triggersMonth)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleRule(rule)}
                        className={`px-3 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
                          rule.enabled
                            ? 'border-emerald-200 bg-emerald-50 text-[#15803D] hover:bg-emerald-100'
                            : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                        }`}
                      >
                        {rule.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Add Custom Policy Form */}
      <form
        onSubmit={handleCreateCustomRule}
        className="border border-slate-200 bg-white rounded-lg p-5 space-y-4"
      >
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Add Custom Organization Pattern</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            For internal identifiers such as customer account IDs, order codes, or employee numbers.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Policy name (e.g. Account ID)"
            className="rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
          />
          <input
            type="text"
            value={newPattern}
            onChange={(e) => setNewPattern(e.target.value)}
            placeholder="Regex (e.g. ACCT-\d{6})"
            className="rounded-md border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
          />
          <input
            type="text"
            value={newReplacement}
            onChange={(e) => setNewReplacement(e.target.value)}
            placeholder="[ACCT_REDACTED]"
            className="rounded-md border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
          />
          <div className="flex items-center gap-2">
            <select
              value={newAction}
              onChange={(e) => setNewAction(e.target.value as SafetyAction)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="redact">Redact</option>
              <option value="block">Block</option>
              <option value="audit">Audit</option>
            </select>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap flex-1 justify-center"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Rule
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
