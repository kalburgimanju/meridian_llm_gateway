import fs from 'node:fs';
import path from 'node:path';
import type {
  ApprovedModel,
  BudgetAlert,
  EvalRun,
  GatewayState,
  ProviderConfig,
  RoutingRule,
  SafetyRule,
  TeamBudget,
  TraceLog,
} from '../src/shared/types.ts';
import { isGeminiConfigured } from './gemini.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'gateway-state.json');

function ensureSafeStatePath(): string {
  const normalizedBase = DATA_DIR.endsWith(path.sep) ? DATA_DIR : DATA_DIR + path.sep;
  if (!STATE_FILE.startsWith(normalizedBase)) {
    throw new Error('Invalid state persistence path.');
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  return STATE_FILE;
}

function buildSeedState(): GatewayState {
  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

  const providers: ProviderConfig[] = [
    {
      id: 'google-gemini',
      name: 'Google Gemini',
      region: 'us-central1',
      executionMode: 'live_gemini',
      breakerState: 'closed',
      consecutiveFailures: 0,
      failureThreshold: 3,
      cooldownSeconds: 30,
      openedAt: null,
      simulatedOutage: false,
      avgLatencyMs: 390,
      errorRatePercent: 0.2,
      uptimePercent: 99.98,
      requestsLastHour: 4820,
    },
    {
      id: 'anthropic-bedrock',
      name: 'Anthropic (Bedrock)',
      region: 'us-east-1',
      executionMode: 'simulated_provider',
      breakerState: 'closed',
      consecutiveFailures: 0,
      failureThreshold: 3,
      cooldownSeconds: 45,
      openedAt: null,
      simulatedOutage: false,
      avgLatencyMs: 640,
      errorRatePercent: 0.6,
      uptimePercent: 99.91,
      requestsLastHour: 2940,
    },
    {
      id: 'openai-azure',
      name: 'OpenAI (Azure)',
      region: 'eastus2',
      executionMode: 'simulated_provider',
      breakerState: 'closed',
      consecutiveFailures: 0,
      failureThreshold: 3,
      cooldownSeconds: 45,
      openedAt: null,
      simulatedOutage: false,
      avgLatencyMs: 710,
      errorRatePercent: 0.9,
      uptimePercent: 99.84,
      requestsLastHour: 1850,
    },
    {
      id: 'mistral-vertex',
      name: 'Mistral (Vertex)',
      region: 'europe-west4',
      executionMode: 'simulated_provider',
      breakerState: 'closed',
      consecutiveFailures: 0,
      failureThreshold: 4,
      cooldownSeconds: 30,
      openedAt: null,
      simulatedOutage: false,
      avgLatencyMs: 420,
      errorRatePercent: 0.4,
      uptimePercent: 99.93,
      requestsLastHour: 980,
    },
  ];

  const models: ApprovedModel[] = [
    {
      id: 'gemini-3.5-flash-lite',
      displayName: 'Gemini 3.5 Flash-Lite',
      providerId: 'google-gemini',
      providerName: 'Google Gemini',
      version: 'gemini-3.5-flash-lite@2026-09',
      tier: 'economy',
      inputCostPer1M: 0.1,
      outputCostPer1M: 0.4,
      medianLatencyMs: 260,
      contextWindow: '1M',
      status: 'approved',
      qualityScore: 86,
      executionMode: 'live_gemini',
      recommendedTasks: ['classification', 'extraction', 'summarization'],
    },
    {
      id: 'gemini-helium',
      displayName: 'Gemini Helium',
      providerId: 'google-gemini',
      providerName: 'Google Gemini',
      version: 'gemini-helium@2026-10',
      tier: 'standard',
      inputCostPer1M: 0.35,
      outputCostPer1M: 1.5,
      medianLatencyMs: 440,
      contextWindow: '2M',
      status: 'approved',
      qualityScore: 93,
      executionMode: 'live_gemini',
      recommendedTasks: ['customer_support', 'summarization', 'code_generation', 'extraction'],
    },
    {
      id: 'gemini-4-hydrogen',
      displayName: 'Gemini 4 Hydrogen',
      providerId: 'google-gemini',
      providerName: 'Google Gemini',
      version: 'gemini-4-hydrogen@2026-11',
      tier: 'flagship',
      inputCostPer1M: 1.25,
      outputCostPer1M: 5.0,
      medianLatencyMs: 820,
      contextWindow: '2M',
      status: 'candidate',
      qualityScore: 96,
      executionMode: 'live_gemini',
      recommendedTasks: ['code_generation', 'customer_support'],
    },
    {
      id: 'claude-sonnet-4',
      displayName: 'Claude Sonnet 4',
      providerId: 'anthropic-bedrock',
      providerName: 'Anthropic (Bedrock)',
      version: 'claude-sonnet-4@2026-08',
      tier: 'flagship',
      inputCostPer1M: 3.0,
      outputCostPer1M: 15.0,
      medianLatencyMs: 690,
      contextWindow: '200K',
      status: 'approved',
      qualityScore: 95,
      executionMode: 'simulated_provider',
      recommendedTasks: ['code_generation', 'customer_support', 'summarization'],
    },
    {
      id: 'gpt-4o-mini',
      displayName: 'GPT-4o mini',
      providerId: 'openai-azure',
      providerName: 'OpenAI (Azure)',
      version: 'gpt-4o-mini@2026-07',
      tier: 'economy',
      inputCostPer1M: 0.15,
      outputCostPer1M: 0.6,
      medianLatencyMs: 380,
      contextWindow: '128K',
      status: 'approved',
      qualityScore: 84,
      executionMode: 'simulated_provider',
      recommendedTasks: ['classification', 'extraction'],
    },
    {
      id: 'gpt-4.1',
      displayName: 'GPT-4.1',
      providerId: 'openai-azure',
      providerName: 'OpenAI (Azure)',
      version: 'gpt-4.1@2026-06',
      tier: 'flagship',
      inputCostPer1M: 2.5,
      outputCostPer1M: 10.0,
      medianLatencyMs: 780,
      contextWindow: '128K',
      status: 'approved',
      qualityScore: 94,
      executionMode: 'simulated_provider',
      recommendedTasks: ['code_generation', 'customer_support'],
    },
    {
      id: 'mistral-small-3',
      displayName: 'Mistral Small 3',
      providerId: 'mistral-vertex',
      providerName: 'Mistral (Vertex)',
      version: 'mistral-small-3@2026-05',
      tier: 'economy',
      inputCostPer1M: 0.18,
      outputCostPer1M: 0.55,
      medianLatencyMs: 350,
      contextWindow: '128K',
      status: 'deprecated',
      qualityScore: 79,
      executionMode: 'simulated_provider',
      recommendedTasks: ['classification'],
    },
  ];

  const routingRules: RoutingRule[] = [
    {
      task: 'classification',
      label: 'Intent Classification',
      description: 'High-volume ticket routing, triage, and sentiment labels.',
      strategy: 'cost_optimized',
      primaryModelId: 'gemini-3.5-flash-lite',
      fallbackModelIds: ['gpt-4o-mini', 'gemini-helium'],
      maxCostPer1KTokens: 0.001,
      timeoutMs: 6000,
      maxRetries: 2,
      updatedAt: minsAgo(140),
    },
    {
      task: 'extraction',
      label: 'Structured Extraction',
      description: 'JSON parsing of invoices, forms, and support payloads.',
      strategy: 'cost_optimized',
      primaryModelId: 'gemini-3.5-flash-lite',
      fallbackModelIds: ['gemini-helium', 'gpt-4o-mini'],
      maxCostPer1KTokens: 0.002,
      timeoutMs: 8000,
      maxRetries: 2,
      updatedAt: minsAgo(220),
    },
    {
      task: 'summarization',
      label: 'Document Summarization',
      description: 'Briefings, PR digests, incident notes, and call recaps.',
      strategy: 'balanced',
      primaryModelId: 'gemini-helium',
      fallbackModelIds: ['claude-sonnet-4', 'gemini-3.5-flash-lite'],
      maxCostPer1KTokens: 0.005,
      timeoutMs: 12000,
      maxRetries: 2,
      updatedAt: minsAgo(90),
    },
    {
      task: 'customer_support',
      label: 'Customer Support Drafts',
      description: 'Policy-grounded ticket replies with mandatory PII stripping.',
      strategy: 'balanced',
      primaryModelId: 'gemini-helium',
      fallbackModelIds: ['claude-sonnet-4', 'gpt-4.1'],
      maxCostPer1KTokens: 0.008,
      timeoutMs: 12000,
      maxRetries: 2,
      updatedAt: minsAgo(60),
    },
    {
      task: 'code_generation',
      label: 'Code & SQL Generation',
      description: 'Developer assistants, migration helpers, and query review.',
      strategy: 'quality_first',
      primaryModelId: 'claude-sonnet-4',
      fallbackModelIds: ['gemini-helium', 'gpt-4.1'],
      maxCostPer1KTokens: 0.02,
      timeoutMs: 15000,
      maxRetries: 2,
      updatedAt: minsAgo(35),
    },
  ];

  const teams: TeamBudget[] = [
    { id: 'team-support', name: 'Customer Support AI', owner: 'Maya Lin', department: 'CX', apiKeyPrefix: 'gw_sup_8k2p', monthlyBudgetUsd: 3200, monthlySpendUsd: 2910.4, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 612_400_000, outputTokensMonth: 198_200_000, requestsMonth: 184_200, defaultTask: 'customer_support', preferredModelId: 'gemini-helium', piiRedactionsMonth: 4120, failoversSavedMonth: 118 },
    { id: 'team-search', name: 'Search & Discovery', owner: 'Devon Brooks', department: 'Product', apiKeyPrefix: 'gw_src_3m9v', monthlyBudgetUsd: 2800, monthlySpendUsd: 1640.85, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 482_000_000, outputTokensMonth: 124_500_000, requestsMonth: 392_400, defaultTask: 'classification', preferredModelId: 'gemini-3.5-flash-lite', piiRedactionsMonth: 620, failoversSavedMonth: 214 },
    { id: 'team-billing', name: 'Billing Operations', owner: 'Priya Nair', department: 'Finance', apiKeyPrefix: 'gw_bil_5q4r', monthlyBudgetUsd: 1500, monthlySpendUsd: 1265.2, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 210_800_000, outputTokensMonth: 74_100_000, requestsMonth: 96_800, defaultTask: 'extraction', preferredModelId: 'gemini-3.5-flash-lite', piiRedactionsMonth: 2890, failoversSavedMonth: 52 },
    { id: 'team-fraud', name: 'Fraud Detection', owner: 'Tomasz Nowak', department: 'Risk', apiKeyPrefix: 'gw_frd_9t1w', monthlyBudgetUsd: 2400, monthlySpendUsd: 1890.6, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 338_400_000, outputTokensMonth: 86_200_000, requestsMonth: 218_500, defaultTask: 'classification', preferredModelId: 'gemini-3.5-flash-lite', piiRedactionsMonth: 3440, failoversSavedMonth: 94 },
    { id: 'team-docs', name: 'Developer Docs', owner: 'Hannah Cho', department: 'DevEx', apiKeyPrefix: 'gw_doc_2w7n', monthlyBudgetUsd: 1200, monthlySpendUsd: 785.3, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 98_500_000, outputTokensMonth: 48_900_000, requestsMonth: 42_100, defaultTask: 'code_generation', preferredModelId: 'claude-sonnet-4', piiRedactionsMonth: 180, failoversSavedMonth: 27 },
    { id: 'team-sales', name: 'Sales Copilot', owner: 'Carlos Mendez', department: 'Revenue', apiKeyPrefix: 'gw_sls_6c3d', monthlyBudgetUsd: 2600, monthlySpendUsd: 2642.15, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 410_200_000, outputTokensMonth: 152_800_000, requestsMonth: 112_400, defaultTask: 'summarization', preferredModelId: 'gemini-helium', piiRedactionsMonth: 1940, failoversSavedMonth: 76 },
    { id: 'team-onboarding', name: 'Onboarding Flow', owner: 'Claire Bennett', department: 'Growth', apiKeyPrefix: 'gw_onb_4f8j', monthlyBudgetUsd: 900, monthlySpendUsd: 492.7, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 118_400_000, outputTokensMonth: 39_100_000, requestsMonth: 68_300, defaultTask: 'customer_support', preferredModelId: 'gemini-helium', piiRedactionsMonth: 910, failoversSavedMonth: 33 },
    { id: 'team-legal', name: 'Legal Review', owner: 'David Okafor', department: 'Legal', apiKeyPrefix: 'gw_lgl_1a6y', monthlyBudgetUsd: 1800, monthlySpendUsd: 1412.9, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 162_000_000, outputTokensMonth: 61_200_000, requestsMonth: 24_600, defaultTask: 'summarization', preferredModelId: 'claude-sonnet-4', piiRedactionsMonth: 1560, failoversSavedMonth: 18 },
    { id: 'team-data', name: 'Data Pipeline Ops', owner: 'Kenji Sato', department: 'Data', apiKeyPrefix: 'gw_dat_7h5k', monthlyBudgetUsd: 2100, monthlySpendUsd: 1128.45, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 294_000_000, outputTokensMonth: 82_400_000, requestsMonth: 154_200, defaultTask: 'code_generation', preferredModelId: 'gemini-helium', piiRedactionsMonth: 410, failoversSavedMonth: 65 },
    { id: 'team-marketing', name: 'Marketing Content', owner: 'Sofia Rossi', department: 'Brand', apiKeyPrefix: 'gw_mkt_8z2m', monthlyBudgetUsd: 1400, monthlySpendUsd: 842.1, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 128_000_000, outputTokensMonth: 68_000_000, requestsMonth: 53_900, defaultTask: 'summarization', preferredModelId: 'gemini-helium', piiRedactionsMonth: 240, failoversSavedMonth: 29 },
    { id: 'team-mobile', name: 'Mobile Assistant', owner: 'Amir Hassan', department: 'Mobile', apiKeyPrefix: 'gw_mob_5v9s', monthlyBudgetUsd: 1900, monthlySpendUsd: 1295.8, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 244_000_000, outputTokensMonth: 92_000_000, requestsMonth: 164_000, defaultTask: 'classification', preferredModelId: 'gemini-3.5-flash-lite', piiRedactionsMonth: 1180, failoversSavedMonth: 81 },
    { id: 'team-trust', name: 'Trust & Safety', owner: 'Rachel Kim', department: 'Security', apiKeyPrefix: 'gw_tns_3p4x', monthlyBudgetUsd: 2200, monthlySpendUsd: 1588.35, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 356_000_000, outputTokensMonth: 64_000_000, requestsMonth: 204_800, defaultTask: 'classification', preferredModelId: 'gemini-3.5-flash-lite', piiRedactionsMonth: 5320, failoversSavedMonth: 109 },
    { id: 'team-hr', name: 'HR Helpdesk', owner: 'Nadia Patel', department: 'People', apiKeyPrefix: 'gw_hrh_6b1l', monthlyBudgetUsd: 800, monthlySpendUsd: 412.6, hardCapEnabled: true, alertThresholdPercent: 80, inputTokensMonth: 74_000_000, outputTokensMonth: 29_000_000, requestsMonth: 28_700, defaultTask: 'customer_support', preferredModelId: 'gemini-helium', piiRedactionsMonth: 2210, failoversSavedMonth: 14 },
    { id: 'team-supply', name: 'Supply Chain', owner: 'Lucas Weber', department: 'Operations', apiKeyPrefix: 'gw_sup_0g7q', monthlyBudgetUsd: 1300, monthlySpendUsd: 734.95, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 146_000_000, outputTokensMonth: 41_000_000, requestsMonth: 64_100, defaultTask: 'extraction', preferredModelId: 'gemini-3.5-flash-lite', piiRedactionsMonth: 310, failoversSavedMonth: 41 },
    { id: 'team-platform', name: 'Core Platform', owner: 'Eli Goldberg', department: 'Infra', apiKeyPrefix: 'gw_plt_9x8c', monthlyBudgetUsd: 1700, monthlySpendUsd: 968.5, hardCapEnabled: false, alertThresholdPercent: 80, inputTokensMonth: 184_000_000, outputTokensMonth: 71_000_000, requestsMonth: 89_400, defaultTask: 'code_generation', preferredModelId: 'claude-sonnet-4', piiRedactionsMonth: 520, failoversSavedMonth: 48 },
  ];

  const alerts: BudgetAlert[] = [
    {
      id: 'alrt-101',
      teamId: 'team-sales',
      teamName: 'Sales Copilot',
      severity: 'critical',
      message: 'Exceeded 100% of monthly budget ($2,642.15 / $2,600.00). Soft cap active — downgrade routing recommended.',
      createdAt: minsAgo(18),
      acknowledged: false,
    },
    {
      id: 'alrt-102',
      teamId: 'team-support',
      teamName: 'Customer Support AI',
      severity: 'warning',
      message: 'Reached 91% of monthly budget ($2,910.40 / $3,200.00). Threshold alert at 80%.',
      createdAt: minsAgo(85),
      acknowledged: false,
    },
    {
      id: 'alrt-103',
      teamId: 'team-billing',
      teamName: 'Billing Operations',
      severity: 'warning',
      message: 'Reached 84% of monthly budget ($1,265.20 / $1,500.00). Hard cap enabled at 100%.',
      createdAt: minsAgo(240),
      acknowledged: false,
    },
  ];

  const safetyRules: SafetyRule[] = [
    {
      id: 'pii-email',
      name: 'Email Addresses',
      category: 'Personal Data',
      description: 'Masks user and employee email addresses prior to upstream provider dispatch.',
      patternType: 'builtin_email',
      replacement: '[EMAIL_REDACTED]',
      action: 'redact',
      enabled: true,
      triggersMonth: 11420,
    },
    {
      id: 'pii-ssn',
      name: 'US Social Security Numbers',
      category: 'Regulated ID',
      description: 'Detects XXX-XX-XXXX sequences and prevents regulated identity numbers from leaving the VPC.',
      patternType: 'builtin_ssn',
      replacement: '[SSN_REDACTED]',
      action: 'redact',
      enabled: true,
      triggersMonth: 1842,
    },
    {
      id: 'pii-cc',
      name: 'Payment Card Numbers',
      category: 'Financial Data',
      description: 'Validates candidate card numbers using Luhn checksum before blocking or redacting.',
      patternType: 'builtin_credit_card',
      replacement: '[CARD_REDACTED]',
      action: 'redact',
      enabled: true,
      triggersMonth: 964,
    },
    {
      id: 'pii-phone',
      name: 'Phone Numbers',
      category: 'Personal Data',
      description: 'Redacts North American phone formats inside support and sales transcripts.',
      patternType: 'builtin_phone',
      replacement: '[PHONE_REDACTED]',
      action: 'redact',
      enabled: true,
      triggersMonth: 8740,
    },
    {
      id: 'sec-token',
      name: 'API Keys & Bearer Tokens',
      category: 'Credentials',
      description: 'Blocks prompts containing accidental provider keys, GitHub tokens, or Bearer credentials.',
      patternType: 'builtin_secret',
      replacement: '[SECRET_REDACTED]',
      action: 'block',
      enabled: true,
      triggersMonth: 147,
    },
    {
      id: 'net-ip',
      name: 'Internal IPv4 Addresses',
      category: 'Infrastructure',
      description: 'Logs occurrences of IPv4 literals in stack traces for security review without blocking.',
      patternType: 'builtin_ipv4',
      replacement: '[IP_REDACTED]',
      action: 'audit',
      enabled: true,
      triggersMonth: 2637,
    },
  ];

  const traces: TraceLog[] = [
    {
      traceId: 'tr_94f8a21c07b1',
      timestamp: minsAgo(3),
      teamId: 'team-support',
      teamName: 'Customer Support AI',
      task: 'customer_support',
      strategy: 'balanced',
      primaryModelId: 'gemini-helium',
      finalModelId: 'gemini-helium',
      finalModelVersion: 'gemini-helium@2026-10',
      finalProviderId: 'google-gemini',
      finalProviderName: 'Google Gemini',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 642,
      outputTokens: 218,
      totalTokens: 860,
      costUsd: 0.000552,
      latencyMs: 412,
      safetyAction: 'redacted',
      piiCount: 2,
      outcome: 'success',
      promptPreview: 'Draft refund reply for [EMAIL_REDACTED], phone [PHONE_REDACTED] regarding duplicate invoice.',
      sanitizedPromptPreview: 'Draft refund reply for [EMAIL_REDACTED], phone [PHONE_REDACTED] regarding duplicate invoice.',
      responsePreview: 'Thank you for flagging the duplicate invoice. We have queued a refund to your original payment method within 3-5 business days.',
      executionSource: 'live_gemini',
      spans: [
        { id: 'sp-1', stage: 'auth_budget', label: 'Team auth & budget check', detail: 'Customer Support AI (91% of $3,200 budget)', durationMs: 8, startOffsetMs: 0, status: 'warning' },
        { id: 'sp-2', stage: 'safety_pii', label: 'Central PII redaction', detail: 'Redacted 1 email, 1 phone number', durationMs: 6, startOffsetMs: 8, status: 'warning' },
        { id: 'sp-3', stage: 'routing', label: 'Cost & task router', detail: 'Balanced policy selected gemini-helium', durationMs: 4, startOffsetMs: 14, status: 'ok' },
        { id: 'sp-4', stage: 'provider_call', label: 'Google Gemini', detail: 'HTTP 200 · gemini-helium@2026-10', durationMs: 389, startOffsetMs: 18, status: 'ok', providerId: 'google-gemini', modelVersion: 'gemini-helium@2026-10' },
        { id: 'sp-5', stage: 'logging', label: 'Ledger & trace commit', detail: 'Charged $0.000552 to team-support', durationMs: 5, startOffsetMs: 407, status: 'ok' },
      ],
    },
    {
      traceId: 'tr_94f8a21b92e4',
      timestamp: minsAgo(9),
      teamId: 'team-platform',
      teamName: 'Core Platform',
      task: 'code_generation',
      strategy: 'quality_first',
      primaryModelId: 'claude-sonnet-4',
      finalModelId: 'gemini-helium',
      finalModelVersion: 'gemini-helium@2026-10',
      finalProviderId: 'google-gemini',
      finalProviderName: 'Google Gemini',
      fallbackUsed: true,
      retryCount: 1,
      breakerTriggered: false,
      inputTokens: 1180,
      outputTokens: 462,
      totalTokens: 1642,
      costUsd: 0.001106,
      latencyMs: 1384,
      safetyAction: 'clean',
      piiCount: 0,
      outcome: 'fallback_success',
      promptPreview: 'Generate a PostgreSQL partial index migration for active tenant webhooks.',
      sanitizedPromptPreview: 'Generate a PostgreSQL partial index migration for active tenant webhooks.',
      responsePreview: 'CREATE INDEX CONCURRENTLY idx_webhooks_active ON webhooks (tenant_id, updated_at) WHERE status = \'active\';',
      executionSource: 'simulated_provider',
      spans: [
        { id: 'sp-1', stage: 'auth_budget', label: 'Team auth & budget check', detail: 'Core Platform (57% of $1,700 budget)', durationMs: 7, startOffsetMs: 0, status: 'ok' },
        { id: 'sp-2', stage: 'safety_pii', label: 'Central PII redaction', detail: '0 findings', durationMs: 4, startOffsetMs: 7, status: 'ok' },
        { id: 'sp-3', stage: 'routing', label: 'Cost & task router', detail: 'Primary claude-sonnet-4 → fallback gemini-helium', durationMs: 3, startOffsetMs: 11, status: 'ok' },
        { id: 'sp-4', stage: 'provider_call', label: 'Anthropic (Bedrock) attempt 1', detail: 'HTTP 503 upstream overload', durationMs: 420, startOffsetMs: 14, status: 'error', providerId: 'anthropic-bedrock', modelVersion: 'claude-sonnet-4@2026-08' },
        { id: 'sp-5', stage: 'retry', label: 'Retry after 250ms backoff', detail: 'HTTP 503 upstream overload', durationMs: 485, startOffsetMs: 434, status: 'error', providerId: 'anthropic-bedrock', modelVersion: 'claude-sonnet-4@2026-08' },
        { id: 'sp-6', stage: 'fallback', label: 'Fallback → Google Gemini', detail: 'HTTP 200 · recovered transparently', durationMs: 460, startOffsetMs: 919, status: 'ok', providerId: 'google-gemini', modelVersion: 'gemini-helium@2026-10' },
        { id: 'sp-7', stage: 'logging', label: 'Ledger & trace commit', detail: 'Saved failover event & charged $0.001106', durationMs: 5, startOffsetMs: 1379, status: 'ok' },
      ],
    },
    {
      traceId: 'tr_94f8a218c40f',
      timestamp: minsAgo(16),
      teamId: 'team-docs',
      teamName: 'Developer Docs',
      task: 'code_generation',
      strategy: 'quality_first',
      primaryModelId: 'claude-sonnet-4',
      finalModelId: 'claude-sonnet-4',
      finalModelVersion: 'claude-sonnet-4@2026-08',
      finalProviderId: 'anthropic-bedrock',
      finalProviderName: 'Anthropic (Bedrock)',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 920,
      outputTokens: 310,
      totalTokens: 1230,
      costUsd: 0.00741,
      latencyMs: 685,
      safetyAction: 'blocked',
      piiCount: 1,
      outcome: 'blocked_safety',
      errorMessage: 'Blocked by gateway safety policy "API Keys & Bearer Tokens" (1 match detected).',
      promptPreview: 'Explain why this curl call failed: Authorization: Bearer [SECRET_REDACTED]',
      sanitizedPromptPreview: 'Explain why this curl call failed: Authorization: Bearer [SECRET_REDACTED]',
      responsePreview: '',
      executionSource: 'gateway_policy',
      spans: [
        { id: 'sp-1', stage: 'auth_budget', label: 'Team auth & budget check', detail: 'Developer Docs (65% of $1,200 budget)', durationMs: 6, startOffsetMs: 0, status: 'ok' },
        { id: 'sp-2', stage: 'safety_pii', label: 'Central PII & secret block', detail: 'Blocked 1 credential token before provider dispatch', durationMs: 5, startOffsetMs: 6, status: 'error' },
        { id: 'sp-3', stage: 'logging', label: 'Ledger & trace commit', detail: 'No provider call issued · $0.000000', durationMs: 4, startOffsetMs: 11, status: 'ok' },
      ],
    },
    {
      traceId: 'tr_94f8a215a012',
      timestamp: minsAgo(24),
      teamId: 'team-billing',
      teamName: 'Billing Operations',
      task: 'extraction',
      strategy: 'cost_optimized',
      primaryModelId: 'gemini-3.5-flash-lite',
      finalModelId: 'gemini-3.5-flash-lite',
      finalModelVersion: 'gemini-3.5-flash-lite@2026-09',
      finalProviderId: 'google-gemini',
      finalProviderName: 'Google Gemini',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 1410,
      outputTokens: 194,
      totalTokens: 1604,
      costUsd: 0.000219,
      latencyMs: 254,
      safetyAction: 'redacted',
      piiCount: 1,
      outcome: 'success',
      promptPreview: 'Extract line items and tax from invoice referencing card [CARD_REDACTED].',
      sanitizedPromptPreview: 'Extract line items and tax from invoice referencing card [CARD_REDACTED].',
      responsePreview: '{"invoice_total": 482.50, "tax_usd": 38.60, "line_items": 4}',
      executionSource: 'live_gemini',
      spans: [
        { id: 'sp-1', stage: 'auth_budget', label: 'Team auth & budget check', detail: 'Billing Operations (84% of $1,500 budget)', durationMs: 6, startOffsetMs: 0, status: 'warning' },
        { id: 'sp-2', stage: 'safety_pii', label: 'Central PII redaction', detail: 'Redacted 1 Luhn-verified payment card', durationMs: 5, startOffsetMs: 6, status: 'warning' },
        { id: 'sp-3', stage: 'routing', label: 'Cost & task router', detail: 'Lowest-cost approved model selected', durationMs: 3, startOffsetMs: 11, status: 'ok' },
        { id: 'sp-4', stage: 'provider_call', label: 'Google Gemini', detail: 'HTTP 200 · gemini-3.5-flash-lite@2026-09', durationMs: 236, startOffsetMs: 14, status: 'ok', providerId: 'google-gemini', modelVersion: 'gemini-3.5-flash-lite@2026-09' },
        { id: 'sp-5', stage: 'logging', label: 'Ledger & trace commit', detail: 'Charged $0.000219', durationMs: 4, startOffsetMs: 250, status: 'ok' },
      ],
    },
    {
      traceId: 'tr_94f8a212e873',
      timestamp: minsAgo(38),
      teamId: 'team-search',
      teamName: 'Search & Discovery',
      task: 'classification',
      strategy: 'cost_optimized',
      primaryModelId: 'gemini-3.5-flash-lite',
      finalModelId: 'gemini-3.5-flash-lite',
      finalModelVersion: 'gemini-3.5-flash-lite@2026-09',
      finalProviderId: 'google-gemini',
      finalProviderName: 'Google Gemini',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 312,
      outputTokens: 28,
      totalTokens: 340,
      costUsd: 0.000042,
      latencyMs: 214,
      safetyAction: 'clean',
      piiCount: 0,
      outcome: 'success',
      promptPreview: 'Classify query intent: "annual enterprise SSO invoice pdf"',
      sanitizedPromptPreview: 'Classify query intent: "annual enterprise SSO invoice pdf"',
      responsePreview: '{"intent": "billing_documentation", "confidence": 0.96}',
      executionSource: 'live_gemini',
      spans: [
        { id: 'sp-1', stage: 'auth_budget', label: 'Team auth & budget check', detail: 'Search & Discovery (59% of $2,800 budget)', durationMs: 5, startOffsetMs: 0, status: 'ok' },
        { id: 'sp-2', stage: 'safety_pii', label: 'Central PII redaction', detail: '0 findings', durationMs: 3, startOffsetMs: 5, status: 'ok' },
        { id: 'sp-3', stage: 'routing', label: 'Cost & task router', detail: 'Economy tier selected for classification', durationMs: 3, startOffsetMs: 8, status: 'ok' },
        { id: 'sp-4', stage: 'provider_call', label: 'Google Gemini', detail: 'HTTP 200 · gemini-3.5-flash-lite@2026-09', durationMs: 199, startOffsetMs: 11, status: 'ok', providerId: 'google-gemini', modelVersion: 'gemini-3.5-flash-lite@2026-09' },
        { id: 'sp-5', stage: 'logging', label: 'Ledger & trace commit', detail: 'Charged $0.000042', durationMs: 4, startOffsetMs: 210, status: 'ok' },
      ],
    },
    {
      traceId: 'tr_94f8a20b5d99',
      timestamp: minsAgo(52),
      teamId: 'team-sales',
      teamName: 'Sales Copilot',
      task: 'summarization',
      strategy: 'balanced',
      primaryModelId: 'gemini-helium',
      finalModelId: 'gemini-helium',
      finalModelVersion: 'gemini-helium@2026-10',
      finalProviderId: 'google-gemini',
      finalProviderName: 'Google Gemini',
      fallbackUsed: false,
      retryCount: 0,
      breakerTriggered: false,
      inputTokens: 1940,
      outputTokens: 320,
      totalTokens: 2260,
      costUsd: 0.001159,
      latencyMs: 518,
      safetyAction: 'redacted',
      piiCount: 1,
      outcome: 'success',
      promptPreview: 'Summarize discovery call with VP Ops ([EMAIL_REDACTED]) on regional latency SLAs.',
      sanitizedPromptPreview: 'Summarize discovery call with VP Ops ([EMAIL_REDACTED]) on regional latency SLAs.',
      responsePreview: 'Key priorities: EU data residency, sub-500ms p95 classification routing, and hard per-department spend caps.',
      executionSource: 'live_gemini',
      spans: [
        { id: 'sp-1', stage: 'auth_budget', label: 'Team auth & budget check', detail: 'Sales Copilot over budget (soft cap allows request)', durationMs: 6, startOffsetMs: 0, status: 'warning' },
        { id: 'sp-2', stage: 'safety_pii', label: 'Central PII redaction', detail: 'Redacted 1 email address', durationMs: 4, startOffsetMs: 6, status: 'warning' },
        { id: 'sp-3', stage: 'routing', label: 'Cost & task router', detail: 'Balanced policy selected gemini-helium', durationMs: 4, startOffsetMs: 10, status: 'ok' },
        { id: 'sp-4', stage: 'provider_call', label: 'Google Gemini', detail: 'HTTP 200 · gemini-helium@2026-10', durationMs: 499, startOffsetMs: 14, status: 'ok', providerId: 'google-gemini', modelVersion: 'gemini-helium@2026-10' },
        { id: 'sp-5', stage: 'logging', label: 'Ledger & trace commit', detail: 'Charged $0.001159', durationMs: 5, startOffsetMs: 513, status: 'ok' },
      ],
    },
  ];

  const evalRuns: EvalRun[] = [
    {
      id: 'eval-2041',
      createdAt: minsAgo(190),
      task: 'code_generation',
      baselineModelId: 'claude-sonnet-4',
      baselineModelVersion: 'claude-sonnet-4@2026-08',
      candidateModelId: 'gemini-helium',
      candidateModelVersion: 'gemini-helium@2026-10',
      sampleCount: 4,
      baselineQualityAvg: 94,
      candidateQualityAvg: 93,
      baselineLatencyMs: 690,
      candidateLatencyMs: 440,
      baselineCostPer1M: 9.0,
      candidateCostPer1M: 0.925,
      projectedMonthlySavingsUsd: 1620,
      verdict: 'promote',
      status: 'completed',
      caseResults: [
        {
          caseName: 'SQL partial index migration',
          prompt: 'Write a safe concurrent PostgreSQL index for active webhooks.',
          baselineOutput: 'Generated CONCURRENTLY partial index with rollback comment.',
          candidateOutput: 'Generated CONCURRENTLY partial index, lock_timeout guard, and verification query.',
          baselineLatencyMs: 710,
          candidateLatencyMs: 430,
          baselineScore: 95,
          candidateScore: 94,
          executionSource: 'benchmark',
        },
        {
          caseName: 'Idempotent webhook handler',
          prompt: 'Create a TypeScript helper that deduplicates retry events.',
          baselineOutput: 'Uses Map with TTL cleanup and explicit return types.',
          candidateOutput: 'Uses Map with atomic reservation and structured status response.',
          baselineLatencyMs: 680,
          candidateLatencyMs: 455,
          baselineScore: 94,
          candidateScore: 93,
          executionSource: 'benchmark',
        },
        {
          caseName: 'CSV formula neutralization',
          prompt: 'Sanitize spreadsheet exports against formula injection.',
          baselineOutput: 'Prefixes cells starting with =, +, -, @ with a single quote.',
          candidateOutput: 'Prefixes risky leading chars including tab/CR and quotes commas.',
          baselineLatencyMs: 660,
          candidateLatencyMs: 420,
          baselineScore: 93,
          candidateScore: 92,
          executionSource: 'benchmark',
        },
        {
          caseName: 'Rate limiter token bucket',
          prompt: 'Implement a refillable per-team token bucket class.',
          baselineOutput: 'Calculates elapsed refill cleanly with burst capacity cap.',
          candidateOutput: 'Calculates elapsed refill cleanly and exposes retryAfterMs.',
          baselineLatencyMs: 710,
          candidateLatencyMs: 455,
          baselineScore: 94,
          candidateScore: 93,
          executionSource: 'benchmark',
        },
      ],
    },
  ];

  return {
    providers,
    models,
    routingRules,
    teams,
    alerts,
    safetyRules,
    traces,
    evalRuns,
    geminiConfigured: isGeminiConfigured(),
  };
}

class GatewayStore {
  private state: GatewayState;

  constructor() {
    this.state = this.load();
  }

  private load(): GatewayState {
    try {
      const file = ensureSafeStatePath();
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const parsed = JSON.parse(raw) as GatewayState;
        if (parsed && Array.isArray(parsed.teams) && Array.isArray(parsed.providers)) {
          parsed.geminiConfigured = isGeminiConfigured();
          return parsed;
        }
      }
    } catch {
      // Fall back to deterministic initial seed
    }
    const seed = buildSeedState();
    this.save(seed);
    return seed;
  }

  private save(next: GatewayState = this.state): void {
    try {
      const file = ensureSafeStatePath();
      fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf-8');
    } catch {
      // Non-fatal in read-only runtimes
    }
  }

  getState(): GatewayState {
    this.state.geminiConfigured = isGeminiConfigured();
    // Auto-transition expired open circuit breakers to half_open
    const now = Date.now();
    let changed = false;
    for (const provider of this.state.providers) {
      if (provider.breakerState === 'open' && provider.openedAt && !provider.simulatedOutage) {
        const elapsedSec = (now - new Date(provider.openedAt).getTime()) / 1000;
        if (elapsedSec >= provider.cooldownSeconds) {
          provider.breakerState = 'half_open';
          changed = true;
        }
      }
    }
    if (changed) this.save();
    return this.state;
  }

  commit(): void {
    this.state.geminiConfigured = isGeminiConfigured();
    this.save();
  }

  reset(): GatewayState {
    this.state = buildSeedState();
    this.save();
    return this.state;
  }
}

export const store = new GatewayStore();
