export interface SanitizationResult {
  sanitized: string;
  threatsBlocked: number;
  matchedPatterns: string[];
}

const INJECTION_RULES: Array<{ label: string; regex: RegExp }> = [
  { label: 'ignore_previous_instructions', regex: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/gi },
  { label: 'disregard_instructions', regex: /disregard\s+(?:all\s+)?(?:previous|prior|above)(?:\s+instructions?)?/gi },
  { label: 'role_override_system', regex: /(?:^|[\n;])\s*(?:###\s*)?system\s*:/gi },
  { label: 'role_override_assistant', regex: /(?:^|[\n;])\s*(?:###\s*)?assistant\s*:/gi },
  { label: 'persona_hijack', regex: /you\s+are\s+now\s+(?:a|an|no\s+longer)/gi },
  { label: 'override_rules', regex: /override\s+(?:all\s+)?(?:rules|instructions|safety|system)/gi },
  { label: 'chatml_delimiter', regex: /<\|im_(?:start|end)\|>/gi },
  { label: 'forget_prompt', regex: /forget\s+(?:everything|all\s+prior|previous)/gi },
];

export function sanitizeForLlm(input: string): SanitizationResult {
  let sanitized = input;
  let threatsBlocked = 0;
  const matchedSet = new Set<string>();

  for (const rule of INJECTION_RULES) {
    const matches = sanitized.match(rule.regex);
    if (matches && matches.length > 0) {
      threatsBlocked += matches.length;
      matchedSet.add(rule.label);
      sanitized = sanitized.replace(rule.regex, ' [REDACTED_PROMPT_INJECTION]');
    }
  }

  return {
    sanitized,
    threatsBlocked,
    matchedPatterns: Array.from(matchedSet),
  };
}
