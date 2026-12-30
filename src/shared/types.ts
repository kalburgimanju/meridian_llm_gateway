export type TaskType =
  | 'classification'
  | 'summarization'
  | 'customer_support'
  | 'code_generation'
  | 'extraction';

export type RoutingStrategy = 'cost_optimized' | 'balanced' | 'quality_first';

export type BreakerState = 'closed' | 'open' | 'half_open';

export type SafetyAction = 'redact' | 'block' | 'audit';

export type ModelApprovalStatus = 'approved' | 'candidate' | 'deprecated';

export type ExecutionMode = 'live_gemini' | 'simulated_provider';

export interface ProviderConfig {
  id: string;
  name: string;
  region: string;
  executionMode: ExecutionMode;
  breakerState: BreakerState;
  consecutiveFailures: number;
  failureThreshold: number;
  cooldownSeconds: number;
  openedAt: string | null;
  simulatedOutage: boolean;
  avgLatencyMs: number;
  errorRatePercent: number;
  uptimePercent: number;
  requestsLastHour: number;
}

export interface ApprovedModel {
  id: string;
  displayName: string;
  providerId: string;
  providerName: string;
  version: string;
  tier: 'economy' | 'standard' | 'flagship';
  inputCostPer1M: number;
  outputCostPer1M: number;
  medianLatencyMs: number;
  contextWindow: string;
  status: ModelApprovalStatus;
  qualityScore: number;
  executionMode: ExecutionMode;
  recommendedTasks: TaskType[];
}

export interface RoutingRule {
  task: TaskType;
  label: string;
  description: string;
  strategy: RoutingStrategy;
  primaryModelId: string;
  fallbackModelIds: string[];
  maxCostPer1KTokens: number;
  timeoutMs: number;
  maxRetries: number;
  updatedAt: string;
}

export interface TeamBudget {
  id: string;
  name: string;
  owner: string;
  department: string;
  apiKeyPrefix: string;
  monthlyBudgetUsd: number;
  monthlySpendUsd: number;
  hardCapEnabled: boolean;
  alertThresholdPercent: number;
  inputTokensMonth: number;
  outputTokensMonth: number;
  requestsMonth: number;
  defaultTask: TaskType;
  preferredModelId: string;
  piiRedactionsMonth: number;
  failoversSavedMonth: number;
}

export interface BudgetAlert {
  id: string;
  teamId: string;
  teamName: string;
  severity: 'warning' | 'critical';
  message: string;
  createdAt: string;
  acknowledged: boolean;
}

export interface SafetyRule {
  id: string;
  name: string;
  category: string;
  description: string;
  patternType: 'builtin_email' | 'builtin_ssn' | 'builtin_credit_card' | 'builtin_phone' | 'builtin_secret' | 'builtin_ipv4' | 'custom_regex';
  customPattern?: string;
  replacement: string;
  action: SafetyAction;
  enabled: boolean;
  triggersMonth: number;
}

export interface SafetyFinding {
  ruleId: string;
  ruleName: string;
  category: string;
  action: SafetyAction;
  count: number;
  samples: string[];
}

export interface SafetyInspectionResult {
  originalText: string;
  sanitizedText: string;
  blocked: boolean;
  blockReason: string | null;
  findings: SafetyFinding[];
  totalFindings: number;
}

export interface TraceSpan {
  id: string;
  stage: 'auth_budget' | 'safety_pii' | 'routing' | 'provider_call' | 'retry' | 'fallback' | 'logging';
  label: string;
  detail: string;
  durationMs: number;
  startOffsetMs: number;
  status: 'ok' | 'warning' | 'error' | 'skipped';
  providerId?: string;
  modelVersion?: string;
}

export interface TraceLog {
  traceId: string;
  timestamp: string;
  teamId: string;
  teamName: string;
  task: TaskType;
  strategy: RoutingStrategy;
  primaryModelId: string;
  finalModelId: string;
  finalModelVersion: string;
  finalProviderId: string;
  finalProviderName: string;
  fallbackUsed: boolean;
  retryCount: number;
  breakerTriggered: boolean;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  latencyMs: number;
  safetyAction: 'clean' | 'redacted' | 'blocked' | 'audited';
  piiCount: number;
  outcome: 'success' | 'fallback_success' | 'blocked_safety' | 'blocked_budget' | 'failed';
  errorMessage?: string;
  promptPreview: string;
  sanitizedPromptPreview: string;
  responsePreview: string;
  executionSource: 'live_gemini' | 'simulated_fault_test' | 'simulated_provider' | 'gateway_policy';
  spans: TraceSpan[];
}

export interface EvalCaseResult {
  caseName: string;
  prompt: string;
  baselineOutput: string;
  candidateOutput: string;
  baselineLatencyMs: number;
  candidateLatencyMs: number;
  baselineScore: number;
  candidateScore: number;
  executionSource: 'live_gemini' | 'benchmark';
}

export interface EvalRun {
  id: string;
  createdAt: string;
  task: TaskType;
  baselineModelId: string;
  baselineModelVersion: string;
  candidateModelId: string;
  candidateModelVersion: string;
  sampleCount: number;
  baselineQualityAvg: number;
  candidateQualityAvg: number;
  baselineLatencyMs: number;
  candidateLatencyMs: number;
  baselineCostPer1M: number;
  candidateCostPer1M: number;
  projectedMonthlySavingsUsd: number;
  verdict: 'promote' | 'review' | 'hold';
  status: 'completed' | 'promoted';
  promotedAt?: string;
  caseResults: EvalCaseResult[];
}

export interface GatewayState {
  providers: ProviderConfig[];
  models: ApprovedModel[];
  routingRules: RoutingRule[];
  teams: TeamBudget[];
  alerts: BudgetAlert[];
  safetyRules: SafetyRule[];
  traces: TraceLog[];
  evalRuns: EvalRun[];
  geminiConfigured: boolean;
}

export interface GatewayCompleteRequest {
  teamId: string;
  task: TaskType;
  strategy: RoutingStrategy;
  prompt: string;
  simulatePrimaryTimeout?: boolean;
  dryRunSafetyOnly?: boolean;
}

export interface GatewayCompleteResponse {
  trace: TraceLog;
  outputText: string;
  safety: SafetyInspectionResult;
  teamUpdated: TeamBudget;
  routingExplanation: string;
  alertCreated?: BudgetAlert | null;
}
