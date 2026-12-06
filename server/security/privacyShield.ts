export interface RedactionResult {
  redacted: string;
  map: Map<string, string>;
  count: number;
}

interface PatternRule {
  label: string;
  regex: RegExp;
}

const BASE_RULES: PatternRule[] = [
  // API keys / tokens
  { label: 'KEY', regex: /\b(?:AIza[0-9A-Za-z\-_]{20,}|sk-[A-Za-z0-9\-_]{16,}|ghp_[A-Za-z0-9]{20,})\b/g },
  // Brazilian CPF (formatted)
  { label: 'CPF', regex: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g },
  // Brazilian CNPJ (formatted)
  { label: 'CNPJ', regex: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g },
  // Email addresses
  { label: 'EMAIL', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  // Credit card numbers (13-19 digits with optional spaces or dashes)
  { label: 'CARTAO', regex: /\b(?:\d[ -]*?){13,19}\b/g },
  // Phone numbers (BR & intl)
  { label: 'TEL', regex: /(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,3}\)?[\s-]?)?\d{4,5}[-\s]\d{4}\b/g },
];

function escapeRegex(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class PrivacyShield {
  private readonly enabled: boolean;
  private readonly customTerms: string[];

  constructor(enabled: boolean, customTerms: string[] = []) {
    this.enabled = enabled;
    this.customTerms = customTerms
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
  }

  redact(text: string): RedactionResult {
    const map = new Map<string, string>();
    if (!this.enabled || !text) {
      return { redacted: text, map, count: 0 };
    }

    let output = text;
    let counter = 0;

    const replaceWithToken = (match: string, label: string): string => {
      // Reuse existing token if identical sensitive value was already redacted
      for (const [token, original] of map.entries()) {
        if (original === match) {
          return token;
        }
      }
      counter += 1;
      const token = `[${label}_${counter}]`;
      map.set(token, match);
      return token;
    };

    // Custom confidential terms first (longest first to avoid partial collisions)
    const sortedTerms = [...this.customTerms].sort((a, b) => b.length - a.length);
    for (const term of sortedTerms) {
      const rx = new RegExp(`(?<!\\w)${escapeRegex(term)}(?!\\w)`, 'gi');
      output = output.replace(rx, (m) => replaceWithToken(m, 'CONFIDENCIAL'));
    }

    for (const rule of BASE_RULES) {
      output = output.replace(rule.regex, (m) => {
        // Avoid false positives on short numeric ranges for credit card rule
        if (rule.label === 'CARTAO') {
          const digits = m.replace(/\D/g, '');
          if (digits.length < 13 || digits.length > 19) return m;
        }
        return replaceWithToken(m, rule.label);
      });
    }

    return { redacted: output, map, count: map.size };
  }

  unmask(text: string, map: Map<string, string>): string {
    if (!text || map.size === 0) return text;
    let result = text;
    for (const [token, original] of map.entries()) {
      result = result.split(token).join(original);
    }
    return result;
  }

  redactValue<T>(value: T, sharedMap?: Map<string, string>): { value: T; map: Map<string, string>; count: number } {
    const map = sharedMap ?? new Map<string, string>();
    if (!this.enabled || value === null || value === undefined) {
      return { value, map, count: map.size };
    }

    const walk = (node: unknown): unknown => {
      if (node === null || node === undefined) {
        return node;
      }
      if (typeof node === 'string') {
        const res = this.redact(node);
        let replaced = node;
        for (const [, original] of res.map.entries()) {
          // Ensure deterministic token across shared map
          let existingToken: string | undefined;
          for (const [k, v] of map.entries()) {
            if (v === original) {
              existingToken = k;
              break;
            }
          }
          if (!existingToken) {
            const labelMatch = /^\[([A-Z_]+)_\d+\]$/.exec(
              [...res.map.entries()].find(([, v]) => v === original)?.[0] ?? '[SIGILO_1]'
            );
            const label = labelMatch ? labelMatch[1] : 'SIGILO';
            existingToken = `[${label}_${map.size + 1}]`;
            map.set(existingToken, original);
          }
          replaced = replaced.split(original).join(existingToken);
        }
        return replaced;
      }
      if (Array.isArray(node)) {
        return node.map(walk);
      }
      if (typeof node === 'object' && node !== null) {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          out[k] = walk(v);
        }
        return out;
      }
      return node;
    };

    const result = walk(value) as T;
    return { value: result, map, count: map.size };
  }

  unmaskValue<T>(value: T, map: Map<string, string>): T {
    if (value === null || value === undefined || map.size === 0) {
      return value;
    }

    const walk = (node: unknown): unknown => {
      if (node === null || node === undefined) {
        return node;
      }
      if (typeof node === 'string') {
        return this.unmask(node, map);
      }
      if (Array.isArray(node)) {
        return node.map(walk);
      }
      if (typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          out[k] = walk(v);
        }
        return out;
      }
      return node;
    };

    return walk(value) as T;
  }
}
