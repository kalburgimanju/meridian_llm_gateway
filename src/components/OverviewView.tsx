import { ArrowRight, CheckCircle2, AlertTriangle, ShieldAlert } from 'lucide-react';
import type { GatewayState, ProviderConfig } from '../shared/types.ts';
import { formatCompactTokens, formatNumber, formatRelativeTime, formatUsd } from '../lib/format.ts';

export type NavSection =
  | 'overview'
  | 'sandbox'
  | 'routing'
  | 'teams'
  | 'safety'
  | 'traces'
  | 'models';

interface OverviewViewProps {
  state: GatewayState;
  onNavigate: (section: NavSection) => void;
  onToggleOutage: (provider: ProviderConfig) => Promise<void>;
  onAckAlert: (alertId: string) => Promise<void>;
  busyProviderId: string | null;
}

const PILLARS: Array<{
  num: string;
  title: string;
  summary: string;
  section: NavSection;
  cta: string;
}> = [
  {
    num: '01',
    title: 'Single LLM Gateway',
    summary: 'All 15 teams call one internal endpoint with team-scoped keys instead of managing four separate provider SDKs.',
    section: 'sandbox',
    cta: 'Open sandbox',
  },
  {
    num: '02',
    title: 'Task & Cost Routing',
    summary: 'Classification and extraction route to economy models; complex tasks use flagship models with ordered fallback chains.',
    section: 'routing',
    cta: 'Edit rules',
  },
  {
    num: '03',
    title: 'Per-Team Token Budgets',
    summary: 'Real-time input/output token ledger, USD chargeback, 80% warning alerts, and optional 100% hard caps per team.',
    section: 'teams',
    cta: 'View 15 teams',
  },
  {
    num: '04',
    title: 'Timeouts, Retries & Breakers',
    summary: 'Per-provider circuit breakers trip open on repeated faults so one vendor outage never cascades across the org.',
    section: 'routing',
    cta: 'Test failover',
  },
  {
    num: '05',
    title: 'Centralized PII Safety',
    summary: 'Emails, SSNs, Luhn-verified cards, phones, and leaked secrets are redacted or blocked once before leaving the VPC.',
    section: 'safety',
    cta: 'Test redactor',
  },
  {
    num: '06',
    title: 'Trace IDs & Model Versions',
    summary: 'Every request commits a unique trace ID, exact pinned model version, latency waterfall, and payload audit preview.',
    section: 'traces',
    cta: 'Inspect traces',
  },
  {
    num: '07',
    title: 'Approved Catalog & Evals',
    summary: 'Switching models across all 15 teams is a benchmarked eval run plus one config promotion—zero team redeploys.',
    section: 'models',
    cta: 'Run eval',
  },
];

export function OverviewView({
  state,
  onNavigate,
  onToggleOutage,
  onAckAlert,
  busyProviderId,
}: OverviewViewProps) {
  const totalSpend = state.teams.reduce((sum, t) => sum + t.monthlySpendUsd, 0);
  const totalBudget = state.teams.reduce((sum, t) => sum + t.monthlyBudgetUsd, 0);
  const totalRequests = state.teams.reduce((sum, t) => sum + t.requestsMonth, 0);
  const totalTokens = state.teams.reduce(
    (sum, t) => sum + t.inputTokensMonth + t.outputTokensMonth,
    0
  );
  const totalFailoversSaved = state.teams.reduce((sum, t) => sum + t.failoversSavedMonth, 0);
  const totalRedactions = state.safetyRules.reduce((sum, r) => sum + r.triggersMonth, 0);
  const openAlerts = state.alerts.filter((a) => !a.acknowledged);
  const healthyProviders = state.providers.filter((p) => p.breakerState === 'closed').length;
  const budgetPct = totalBudget > 0 ? Math.round((totalSpend / totalBudget) * 100) : 0;

  const teamGroups = [
    'Customer Support AI · CX',
    'Search & Discovery · Product',
    'Billing Operations · Finance',
    'Fraud Detection · Risk',
    'Sales Copilot · Revenue',
    '+ 10 more engineering teams',
  ];

  const demoProvider = state.providers.find((p) => p.id === 'anthropic-bedrock') ?? state.providers[0];

  return (
    <div className="space-y-8">
      {/* Intro Heading + One Primary Focal Action */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            One gateway for 15 teams and 4 providers
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Centralizes routing, cost chargeback, circuit breakers, PII redaction, trace logging, and
            evaluated model switching behind a single internal API.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onToggleOutage(demoProvider)}
            disabled={busyProviderId === demoProvider.id}
            className={`px-4 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              demoProvider.simulatedOutage
                ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
            }`}
          >
            {busyProviderId === demoProvider.id
              ? 'Updating...'
              : demoProvider.simulatedOutage
                ? `Recover ${demoProvider.name}`
                : `Simulate ${demoProvider.name} Outage`}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sandbox')}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Send Test Request
          </button>
        </div>
      </div>

      {/* Summary KPI Strip (Single Row, Clean Hairlines, No Nested Boxes) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Monthly Spend vs Budget</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatUsd(totalSpend, 0)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            of {formatUsd(totalBudget, 0)} · {budgetPct}% utilized
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Gateway Requests (30d)</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatNumber(totalRequests)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatCompactTokens(totalTokens)} tokens metered
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Provider Availability</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {healthyProviders} / {state.providers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatNumber(totalFailoversSaved)} requests saved by failover
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">PII & Secrets Intercepted</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatNumber(totalRedactions)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Stripped once centrally across 15 teams
          </div>
        </div>
      </div>

      {/* Unified Architecture Flow Diagram */}
      <section className="border border-slate-200 bg-white rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Unified Request Architecture
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every call flows through the same policy pipeline before reaching any approved model provider.
            </p>
          </div>
          <div className="text-xs text-slate-500">
            Endpoint: <span className="font-mono text-slate-700">POST /api/gateway/complete</span>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Column: 15 Teams */}
          <div className="lg:col-span-3 space-y-2">
            <div className="text-xs font-semibold text-slate-500 mb-3">15 Product Teams</div>
            {teamGroups.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => onNavigate('teams')}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 border border-slate-200 rounded-md hover:border-slate-400 hover:text-slate-900 transition-colors cursor-pointer bg-slate-50/70"
              >
                {label}
              </button>
            ))}
          </div>

          {/* Arrow Connector */}
          <div className="hidden lg:flex lg:col-span-1 justify-center text-slate-400">
            <ArrowRight className="w-5 h-5" />
          </div>

          {/* Center Column: Single Meridian Gateway Pipeline */}
          <div className="lg:col-span-4 border border-slate-900 rounded-lg bg-[#0F172A] text-white p-5">
            <div className="text-xs font-medium text-slate-300">Single Control & Data Plane</div>
            <div className="mt-1 text-base font-semibold font-display">Meridian LLM Gateway</div>

            <div className="mt-4 divide-y divide-slate-800 border-t border-slate-800">
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">1. Team key auth & budget cap</span>
                <span className="font-mono text-slate-400">~6ms</span>
              </div>
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">2. PII redaction & secret block</span>
                <span className="font-mono text-slate-400">~5ms</span>
              </div>
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">3. Task & cost router</span>
                <span className="font-mono text-slate-400">~3ms</span>
              </div>
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">4. Timeout, retry & circuit breaker</span>
                <span className="font-mono text-slate-400">active</span>
              </div>
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">5. Trace ID & token cost ledger</span>
                <span className="font-mono text-slate-400">100%</span>
              </div>
            </div>
          </div>

          {/* Arrow Connector */}
          <div className="hidden lg:flex lg:col-span-1 justify-center text-slate-400">
            <ArrowRight className="w-5 h-5" />
          </div>

          {/* Right Column: Live Provider Circuit States */}
          <div className="lg:col-span-3 space-y-2.5">
            <div className="text-xs font-semibold text-slate-500 mb-3">Upstream Providers</div>
            {state.providers.map((provider) => {
              const isOpen = provider.breakerState === 'open';
              const isHalf = provider.breakerState === 'half_open';
              return (
                <div
                  key={provider.id}
                  className={`px-3 py-2.5 rounded-md border text-xs ${
                    isOpen
                      ? 'border-red-300 bg-red-50/70'
                      : isHalf
                        ? 'border-amber-300 bg-amber-50/70'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 truncate">{provider.name}</span>
                    <span
                      className={`font-mono font-medium shrink-0 ${
                        isOpen
                          ? 'text-[#B91C1C]'
                          : isHalf
                            ? 'text-[#B45309]'
                            : 'text-[#15803D]'
                      }`}
                    >
                      {isOpen ? 'OPEN' : isHalf ? 'HALF-OPEN' : 'CLOSED'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                    <span>{provider.executionMode === 'live_gemini' ? 'live api' : 'failover pool'}</span>
                    <span>{provider.avgLatencyMs}ms avg</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Active Budget Alerts */}
      {openAlerts.length > 0 && (
        <section className="border border-slate-200 bg-white rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Active Budget Alerts ({openAlerts.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('teams')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Manage budgets
            </button>
          </div>
          <div className="divide-y divide-slate-200">
            {openAlerts.slice(0, 3).map((alert) => (
              <div
                key={alert.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  {alert.severity === 'critical' ? (
                    <ShieldAlert className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-medium text-slate-900">
                      {alert.teamName}
                      <span className="text-slate-400 font-normal mx-1.5">·</span>
                      <span
                        className={
                          alert.severity === 'critical' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                        }
                      >
                        {alert.severity === 'critical' ? 'Critical' : 'Warning'}
                      </span>
                      <span className="text-slate-400 font-normal mx-1.5">·</span>
                      <span className="text-slate-500 font-normal">
                        {formatRelativeTime(alert.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">{alert.message}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAckAlert(alert.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Acknowledge
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Seven Architectural Requirements Matrix */}
      <section>
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">Platform Design Coverage</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Each capability below is wired to live gateway state and configurable from the sidebar.
          </p>
        </div>
        <div className="border border-slate-200 bg-white rounded-lg divide-y divide-slate-200">
          {PILLARS.map((pillar) => (
            <div
              key={pillar.num}
              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/70 transition-colors"
            >
              <div className="flex items-start gap-4 max-w-3xl">
                <span className="font-mono text-xs text-slate-400 tabular-nums pt-0.5 shrink-0">
                  {pillar.num}.
                </span>
                <div>
                  <div className="text-sm font-semibold text-slate-900">{pillar.title}</div>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{pillar.summary}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(pillar.section)}
                className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
              >
                {pillar.cta} →
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
