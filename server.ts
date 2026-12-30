import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  ModelApprovalStatus,
  RoutingStrategy,
  SafetyAction,
  TaskType,
} from './src/shared/types.ts';
import { executeGatewayCompletion, runModelEvaluation } from './server/gateway.ts';
import { inspectAndSanitizeText } from './server/pii.ts';
import { store } from './server/store.ts';

const VALID_TASKS: TaskType[] = [
  'classification',
  'summarization',
  'customer_support',
  'code_generation',
  'extraction',
];
const VALID_STRATEGIES: RoutingStrategy[] = ['cost_optimized', 'balanced', 'quality_first'];
const VALID_SAFETY_ACTIONS: SafetyAction[] = ['redact', 'block', 'audit'];
const VALID_MODEL_STATUSES: ModelApprovalStatus[] = ['approved', 'candidate', 'deprecated'];

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Full gateway snapshot for control plane
  app.get('/api/state', (_req, res) => {
    res.json(store.getState());
  });

  // Single unified LLM Gateway endpoint called by all 15 teams
  app.post('/api/gateway/complete', async (req, res) => {
    try {
      const { teamId, task, strategy, prompt, simulatePrimaryTimeout } = req.body ?? {};
      if (typeof teamId !== 'string' || !teamId.trim()) {
        res.status(400).json({ error: 'A valid teamId is required.' });
        return;
      }
      if (!VALID_TASKS.includes(task)) {
        res.status(400).json({ error: 'Invalid task type.' });
        return;
      }
      if (!VALID_STRATEGIES.includes(strategy)) {
        res.status(400).json({ error: 'Invalid routing strategy.' });
        return;
      }
      if (typeof prompt !== 'string' || prompt.trim().length === 0) {
        res.status(400).json({ error: 'Prompt text cannot be empty.' });
        return;
      }
      if (prompt.length > 8000) {
        res.status(400).json({ error: 'Prompt exceeds 8,000 character gateway limit.' });
        return;
      }

      const result = await executeGatewayCompletion({
        teamId: teamId.trim(),
        task,
        strategy,
        prompt,
        simulatePrimaryTimeout: Boolean(simulatePrimaryTimeout),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gateway request failed.';
      res.status(500).json({ error: message });
    }
  });

  // Toggle simulated provider outage (trips circuit breaker on next calls or immediately)
  app.post('/api/providers/:id/outage', (req, res) => {
    const state = store.getState();
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const enable = Boolean(req.body?.enabled);
    provider.simulatedOutage = enable;
    if (enable) {
      provider.breakerState = 'open';
      provider.consecutiveFailures = provider.failureThreshold;
      provider.openedAt = new Date().toISOString();
      provider.errorRatePercent = 98.4;
      provider.uptimePercent = 96.2;
    } else {
      provider.breakerState = 'closed';
      provider.consecutiveFailures = 0;
      provider.openedAt = null;
      provider.errorRatePercent = 0.4;
      provider.uptimePercent = 99.94;
    }
    store.commit();
    res.json({ provider });
  });

  // Reset / close a tripped circuit breaker
  app.post('/api/providers/:id/reset', (req, res) => {
    const state = store.getState();
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    provider.simulatedOutage = false;
    provider.breakerState = 'closed';
    provider.consecutiveFailures = 0;
    provider.openedAt = null;
    provider.errorRatePercent = Math.min(provider.errorRatePercent, 0.5);
    store.commit();
    res.json({ provider });
  });

  // Update circuit breaker threshold and cooldown config
  app.patch('/api/providers/:id/breaker', (req, res) => {
    const state = store.getState();
    const provider = state.providers.find((p) => p.id === req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const { failureThreshold, cooldownSeconds } = req.body ?? {};
    if (typeof failureThreshold === 'number' && failureThreshold >= 1 && failureThreshold <= 10) {
      provider.failureThreshold = Math.round(failureThreshold);
    }
    if (typeof cooldownSeconds === 'number' && cooldownSeconds >= 5 && cooldownSeconds <= 300) {
      provider.cooldownSeconds = Math.round(cooldownSeconds);
    }
    store.commit();
    res.json({ provider });
  });

  // Update task routing rule (primary, fallbacks, timeout, retries, strategy)
  app.patch('/api/routing/:task', (req, res) => {
    const state = store.getState();
    const rule = state.routingRules.find((r) => r.task === req.params.task);
    if (!rule) {
      res.status(404).json({ error: 'Routing rule not found.' });
      return;
    }
    const { strategy, primaryModelId, fallbackModelIds, timeoutMs, maxRetries, maxCostPer1KTokens } = req.body ?? {};

    if (strategy !== undefined && VALID_STRATEGIES.includes(strategy)) {
      rule.strategy = strategy;
    }
    if (typeof primaryModelId === 'string' && state.models.some((m) => m.id === primaryModelId)) {
      rule.primaryModelId = primaryModelId;
    }
    if (Array.isArray(fallbackModelIds)) {
      rule.fallbackModelIds = fallbackModelIds
        .filter((id): id is string => typeof id === 'string' && state.models.some((m) => m.id === id))
        .filter((id) => id !== rule.primaryModelId)
        .slice(0, 4);
    }
    if (typeof timeoutMs === 'number' && timeoutMs >= 1000 && timeoutMs <= 60000) {
      rule.timeoutMs = Math.round(timeoutMs);
    }
    if (typeof maxRetries === 'number' && maxRetries >= 0 && maxRetries <= 5) {
      rule.maxRetries = Math.round(maxRetries);
    }
    if (typeof maxCostPer1KTokens === 'number' && maxCostPer1KTokens > 0 && maxCostPer1KTokens <= 1) {
      rule.maxCostPer1KTokens = Number(maxCostPer1KTokens.toFixed(4));
    }
    rule.updatedAt = new Date().toISOString();
    store.commit();
    res.json({ rule });
  });

  // Update team budget settings
  app.patch('/api/teams/:id/budget', (req, res) => {
    const state = store.getState();
    const team = state.teams.find((t) => t.id === req.params.id);
    if (!team) {
      res.status(404).json({ error: 'Team not found.' });
      return;
    }
    const { monthlyBudgetUsd, hardCapEnabled, alertThresholdPercent } = req.body ?? {};
    if (typeof monthlyBudgetUsd === 'number' && monthlyBudgetUsd >= 100 && monthlyBudgetUsd <= 250000) {
      team.monthlyBudgetUsd = Math.round(monthlyBudgetUsd);
    }
    if (typeof hardCapEnabled === 'boolean') {
      team.hardCapEnabled = hardCapEnabled;
    }
    if (typeof alertThresholdPercent === 'number' && alertThresholdPercent >= 50 && alertThresholdPercent <= 100) {
      team.alertThresholdPercent = Math.round(alertThresholdPercent);
    }
    store.commit();
    res.json({ team });
  });

  // Acknowledge budget alert
  app.post('/api/alerts/:id/ack', (req, res) => {
    const state = store.getState();
    const alert = state.alerts.find((a) => a.id === req.params.id);
    if (!alert) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    alert.acknowledged = true;
    store.commit();
    res.json({ alert });
  });

  // Test centralized PII redaction engine directly
  app.post('/api/safety/test', (req, res) => {
    const text = req.body?.text;
    if (typeof text !== 'string') {
      res.status(400).json({ error: 'text must be a string.' });
      return;
    }
    const result = inspectAndSanitizeText(text, store.getState().safetyRules);
    res.json(result);
  });

  // Update a safety rule
  app.patch('/api/safety/rules/:id', (req, res) => {
    const state = store.getState();
    const rule = state.safetyRules.find((r) => r.id === req.params.id);
    if (!rule) {
      res.status(404).json({ error: 'Safety rule not found.' });
      return;
    }
    const { enabled, action, replacement } = req.body ?? {};
    if (typeof enabled === 'boolean') rule.enabled = enabled;
    if (action !== undefined && VALID_SAFETY_ACTIONS.includes(action)) rule.action = action;
    if (typeof replacement === 'string' && replacement.length <= 48) {
      rule.replacement = replacement.trim() || '[REDACTED]';
    }
    store.commit();
    res.json({ rule });
  });

  // Add custom regex safety rule
  app.post('/api/safety/rules', (req, res) => {
    const state = store.getState();
    const { name, customPattern, replacement, action } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.length > 60) {
      res.status(400).json({ error: 'Rule name must be 1–60 characters.' });
      return;
    }
    if (typeof customPattern !== 'string' || !customPattern.trim() || customPattern.length > 120) {
      res.status(400).json({ error: 'Pattern must be 1–120 characters.' });
      return;
    }
    try {
      new RegExp(customPattern, 'gi');
    } catch {
      res.status(400).json({ error: 'Invalid regular expression pattern.' });
      return;
    }
    const safeAction: SafetyAction = VALID_SAFETY_ACTIONS.includes(action) ? action : 'redact';
    const newRule = {
      id: `custom-${Date.now()}`,
      name: name.trim(),
      category: 'Custom Policy',
      description: `Matches custom pattern /${customPattern}/gi across all 15 teams.`,
      patternType: 'custom_regex' as const,
      customPattern,
      replacement: typeof replacement === 'string' && replacement.trim() ? replacement.trim().slice(0, 40) : '[REDACTED]',
      action: safeAction,
      enabled: true,
      triggersMonth: 0,
    };
    state.safetyRules.push(newRule);
    store.commit();
    res.status(201).json({ rule: newRule });
  });

  // Update model approval status
  app.patch('/api/models/:id/status', (req, res) => {
    const state = store.getState();
    const model = state.models.find((m) => m.id === req.params.id);
    if (!model) {
      res.status(404).json({ error: 'Model not found.' });
      return;
    }
    const { status } = req.body ?? {};
    if (!VALID_MODEL_STATUSES.includes(status)) {
      res.status(400).json({ error: 'Invalid approval status.' });
      return;
    }
    model.status = status;
    store.commit();
    res.json({ model });
  });

  // Run side-by-side eval before switching a task's primary model
  app.post('/api/evals/run', async (req, res) => {
    try {
      const { task, baselineModelId, candidateModelId } = req.body ?? {};
      if (!VALID_TASKS.includes(task)) {
        res.status(400).json({ error: 'Invalid task type.' });
        return;
      }
      if (typeof baselineModelId !== 'string' || typeof candidateModelId !== 'string') {
        res.status(400).json({ error: 'Baseline and candidate model IDs are required.' });
        return;
      }
      const evalRun = await runModelEvaluation({ task, baselineModelId, candidateModelId });
      res.status(201).json({ evalRun });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Eval run failed.' });
    }
  });

  // Promote an evaluated model directly into the gateway config (zero team deploys)
  app.post('/api/evals/:id/promote', (req, res) => {
    const state = store.getState();
    const evalRun = state.evalRuns.find((e) => e.id === req.params.id);
    if (!evalRun) {
      res.status(404).json({ error: 'Eval run not found.' });
      return;
    }
    const rule = state.routingRules.find((r) => r.task === evalRun.task);
    const candidate = state.models.find((m) => m.id === evalRun.candidateModelId);
    if (!rule || !candidate) {
      res.status(404).json({ error: 'Associated routing rule or candidate model missing.' });
      return;
    }
    candidate.status = 'approved';
    const previousPrimary = rule.primaryModelId;
    rule.primaryModelId = candidate.id;
    rule.fallbackModelIds = [
      previousPrimary,
      ...rule.fallbackModelIds.filter((id) => id !== candidate.id && id !== previousPrimary),
    ].slice(0, 3);
    rule.updatedAt = new Date().toISOString();
    evalRun.status = 'promoted';
    evalRun.promotedAt = new Date().toISOString();
    store.commit();
    res.json({ evalRun, rule, candidate });
  });

  // Reset demo environment to initial seed state
  app.post('/api/reset', (_req, res) => {
    res.json(store.reset());
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Meridian LLM Gateway running on http://localhost:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Meridian LLM Gateway:', err);
  process.exit(1);
});
