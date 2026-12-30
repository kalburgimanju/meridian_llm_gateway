import type {
  EvalRun,
  GatewayCompleteRequest,
  GatewayCompleteResponse,
  GatewayState,
  ModelApprovalStatus,
  ProviderConfig,
  RoutingRule,
  SafetyAction,
  SafetyInspectionResult,
  SafetyRule,
  TeamBudget,
} from '../shared/types.ts';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getState: () => requestJson<GatewayState>('/api/state'),

  complete: (body: GatewayCompleteRequest) =>
    requestJson<GatewayCompleteResponse>('/api/gateway/complete', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  setProviderOutage: (providerId: string, enabled: boolean) =>
    requestJson<{ provider: ProviderConfig }>(`/api/providers/${providerId}/outage`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  resetProviderBreaker: (providerId: string) =>
    requestJson<{ provider: ProviderConfig }>(`/api/providers/${providerId}/reset`, {
      method: 'POST',
    }),

  updateBreakerConfig: (
    providerId: string,
    body: { failureThreshold?: number; cooldownSeconds?: number }
  ) =>
    requestJson<{ provider: ProviderConfig }>(`/api/providers/${providerId}/breaker`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateRoutingRule: (task: string, body: Partial<RoutingRule>) =>
    requestJson<{ rule: RoutingRule }>(`/api/routing/${task}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateTeamBudget: (
    teamId: string,
    body: { monthlyBudgetUsd?: number; hardCapEnabled?: boolean; alertThresholdPercent?: number }
  ) =>
    requestJson<{ team: TeamBudget }>(`/api/teams/${teamId}/budget`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  ackAlert: (alertId: string) =>
    requestJson(`/api/alerts/${alertId}/ack`, { method: 'POST' }),

  testSafety: (text: string) =>
    requestJson<SafetyInspectionResult>('/api/safety/test', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  updateSafetyRule: (
    ruleId: string,
    body: { enabled?: boolean; action?: SafetyAction; replacement?: string }
  ) =>
    requestJson<{ rule: SafetyRule }>(`/api/safety/rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createSafetyRule: (body: {
    name: string;
    customPattern: string;
    replacement: string;
    action: SafetyAction;
  }) =>
    requestJson<{ rule: SafetyRule }>('/api/safety/rules', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateModelStatus: (modelId: string, status: ModelApprovalStatus) =>
    requestJson(`/api/models/${modelId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  runEval: (body: { task: string; baselineModelId: string; candidateModelId: string }) =>
    requestJson<{ evalRun: EvalRun }>('/api/evals/run', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  promoteEval: (evalId: string) =>
    requestJson(`/api/evals/${evalId}/promote`, { method: 'POST' }),

  resetAll: () => requestJson<GatewayState>('/api/reset', { method: 'POST' }),
};
