import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  DollarSign,
  GitBranch,
  Layers,
  LayoutDashboard,
  Menu,
  RotateCcw,
  Shield,
  Terminal,
  X,
} from 'lucide-react';
import type { GatewayState, ProviderConfig, TraceLog } from './shared/types.ts';
import { api } from './lib/api.ts';
import { OverviewView, type NavSection } from './components/OverviewView.tsx';
import { SandboxView } from './components/SandboxView.tsx';
import { RoutingView } from './components/RoutingView.tsx';
import { TeamsView } from './components/TeamsView.tsx';
import { SafetyView } from './components/SafetyView.tsx';
import { TracesView } from './components/TracesView.tsx';
import { ModelsView } from './components/ModelsView.tsx';
import { TraceInspectorDrawer } from './components/TraceInspectorDrawer.tsx';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'sandbox', label: 'Gateway Sandbox', icon: Terminal },
  { id: 'routing', label: 'Routing & Resilience', icon: GitBranch },
  { id: 'teams', label: 'Teams & Budgets', icon: DollarSign },
  { id: 'safety', label: 'Safety & PII', icon: Shield },
  { id: 'traces', label: 'Trace Logs', icon: Activity },
  { id: 'models', label: 'Models & Evals', icon: Layers },
];

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [state, setState] = useState<GatewayState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);
  const [selectedTrace, setSelectedTrace] = useState<TraceLog | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);

  const notify = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4200);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const next = await api.getState();
      setState(next);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load gateway state.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  async function handleToggleOutage(provider: ProviderConfig) {
    setBusyProviderId(provider.id);
    try {
      const nextEnabled = !provider.simulatedOutage;
      await api.setProviderOutage(provider.id, nextEnabled);
      await refreshState();
      notify(
        nextEnabled
          ? `${provider.name} outage simulated — circuit breaker tripped OPEN. Traffic will fail over.`
          : `${provider.name} restored — circuit breaker CLOSED.`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to toggle provider outage.', 'error');
    } finally {
      setBusyProviderId(null);
    }
  }

  async function handleAckAlert(alertId: string) {
    try {
      await api.ackAlert(alertId);
      await refreshState();
      notify('Budget alert acknowledged.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to acknowledge alert.', 'error');
    }
  }

  async function handleResetDemo() {
    try {
      const fresh = await api.resetAll();
      setState(fresh);
      setSelectedTrace(null);
      notify('Reset gateway state to baseline configuration.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reset failed.', 'error');
    }
  }

  function handleOpenTraceById(traceId: string) {
    if (!state) return;
    const found = state.traces.find((t) => t.traceId === traceId);
    if (found) setSelectedTrace(found);
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === section) ?? NAV_ITEMS[0];
  const unackAlertCount = state?.alerts.filter((a) => !a.acknowledged).length ?? 0;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 border-r border-slate-200 bg-white sticky top-0 h-screen">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <button
            type="button"
            onClick={() => setSection('overview')}
            className="text-base font-bold tracking-tight font-display text-slate-900 whitespace-nowrap cursor-pointer"
          >
            Meridian
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto" aria-label="Gateway Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0 text-slate-500" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'teams' && unackAlertCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-[#B91C1C] tabular-nums">
                    {unackAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-1.5">
          <div className="px-3 py-1 text-[11px] text-slate-500">
            15 teams · 4 providers
          </div>
          <button
            type="button"
            onClick={handleResetDemo}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-md cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Baseline State
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-slate-900/35"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 bg-white h-full border-r border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold tracking-tight font-display text-slate-900">
                Meridian
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-500"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium cursor-pointer ${
                      active ? 'bg-slate-100 text-slate-900' : 'text-slate-600'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-slate-500" />
                      {item.label}
                    </span>
                    {item.id === 'teams' && unackAlertCount > 0 && (
                      <span className="font-mono text-[11px] font-semibold text-[#B91C1C]">
                        {unackAlertCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  handleResetDemo();
                  setMobileMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Baseline State
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 whitespace-nowrap">
              <span className="font-medium text-slate-400 hidden sm:inline">Meridian</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSection('sandbox')}
            className="px-4 py-1.5 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test Gateway
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {loading ? (
            <div className="space-y-6">
              <div className="h-10 w-80 bg-slate-200/70 rounded animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : loadError || !state ? (
            <div className="border border-red-200 bg-white rounded-lg p-6 max-w-lg">
              <h2 className="text-sm font-semibold text-[#B91C1C]">
                Could not connect to gateway server
              </h2>
              <p className="mt-1 text-xs text-slate-600">{loadError || 'Unknown error.'}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  refreshState();
                }}
                className="mt-4 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : section === 'overview' ? (
            <OverviewView
              state={state}
              onNavigate={setSection}
              onToggleOutage={handleToggleOutage}
              onAckAlert={handleAckAlert}
              busyProviderId={busyProviderId}
            />
          ) : section === 'sandbox' ? (
            <SandboxView
              state={state}
              onRefreshState={refreshState}
              onOpenTrace={handleOpenTraceById}
              onNotify={notify}
            />
          ) : section === 'routing' ? (
            <RoutingView
              state={state}
              onRefreshState={refreshState}
              onToggleOutage={handleToggleOutage}
              busyProviderId={busyProviderId}
              onNotify={notify}
            />
          ) : section === 'teams' ? (
            <TeamsView
              state={state}
              onRefreshState={refreshState}
              onAckAlert={handleAckAlert}
              onNotify={notify}
            />
          ) : section === 'safety' ? (
            <SafetyView
              state={state}
              onRefreshState={refreshState}
              onNotify={notify}
            />
          ) : section === 'traces' ? (
            <TracesView state={state} onSelectTrace={setSelectedTrace} />
          ) : (
            <ModelsView
              state={state}
              onRefreshState={refreshState}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Trace Inspector Slide-Over */}
      <TraceInspectorDrawer
        trace={selectedTrace}
        onClose={() => setSelectedTrace(null)}
      />

      {/* Ephemeral Action Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-md border text-xs font-medium shadow-md ${
            toast.tone === 'error'
              ? 'bg-white border-red-300 text-[#B91C1C]'
              : 'bg-[#0F172A] border-slate-800 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
