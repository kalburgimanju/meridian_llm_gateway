import type { SafetyFinding, SafetyInspectionResult, SafetyRule } from '../src/shared/types.ts';

function isValidLuhn(digits: string): boolean {
  const cleaned = digits.replace(/\D/g, '');
  if (cleaned.length < 13 || cleaned.length > 19) return false;
  let sum = 0;
  let alternate = false;
  for (let i = cleaned.length - 1; i >= 0; i--) {
    let n = parseInt(cleaned[i], 10);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

function maskSample(raw: string): string {
  if (raw.length <= 4) return '****';
  return `${raw.slice(0, 2)}${'*'.repeat(Math.min(8, Math.max(2, raw.length - 4)))}${raw.slice(-2)}`;
}

function buildRegex(rule: SafetyRule): RegExp | null {
  switch (rule.patternType) {
    case 'builtin_email':
      return /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
    case 'builtin_ssn':
      return /\b\d{3}-\d{2}-\d{4}\b/g;
    case 'builtin_credit_card':
      return /\b(?:\d[ -]*?){13,19}\b/g;
    case 'builtin_phone':
      return /(?<!\w)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
    case 'builtin_secret':
      return /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/g;
    case 'builtin_ipv4':
      return /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
    case 'custom_regex': {
      if (!rule.customPattern || rule.customPattern.length > 120) return null;
      try {
        return new RegExp(rule.customPattern, 'gi');
      } catch {
        return null;
      }
    }
    default:
      return null;
  }
}

export function inspectAndSanitizeText(
  input: string,
  rules: SafetyRule[]
): SafetyInspectionResult {
  const safeInput = input.slice(0, 12000);
  let sanitizedText = safeInput;
  const findings: SafetyFinding[] = [];
  let blocked = false;
  let blockReason: string | null = null;
  let totalFindings = 0;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const regex = buildRegex(rule);
    if (!regex) continue;

    const matches = sanitizedText.match(regex);
    if (!matches || matches.length === 0) continue;

    const filteredMatches =
      rule.patternType === 'builtin_credit_card'
        ? matches.filter((m) => isValidLuhn(m))
        : matches;

    if (filteredMatches.length === 0) continue;

    totalFindings += filteredMatches.length;
    const uniqueSamples = Array.from(new Set(filteredMatches.map(maskSample))).slice(0, 3);

    findings.push({
      ruleId: rule.id,
      ruleName: rule.name,
      category: rule.category,
      action: rule.action,
      count: filteredMatches.length,
      samples: uniqueSamples,
    });

    if (rule.action === 'block') {
      blocked = true;
      blockReason = `Blocked by gateway safety policy "${rule.name}" (${filteredMatches.length} match${filteredMatches.length === 1 ? '' : 'es'} detected).`;
      sanitizedText = sanitizedText.replace(regex, (match) => {
        if (rule.patternType === 'builtin_credit_card' && !isValidLuhn(match)) {
          return match;
        }
        return rule.replacement;
      });
    } else if (rule.action === 'redact') {
      sanitizedText = sanitizedText.replace(regex, (match) => {
        if (rule.patternType === 'builtin_credit_card' && !isValidLuhn(match)) {
          return match;
        }
        return rule.replacement;
      });
    }
  }

  return {
    originalText: safeInput,
    sanitizedText,
    blocked,
    blockReason,
    findings,
    totalFindings,
  };
}
