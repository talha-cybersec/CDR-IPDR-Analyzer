import { CDR_FIELDS, IPDR_FIELDS, type RecordType } from '@/types/records';

export interface OllamaConfig {
  baseUrl: string;
  model: string;
  temperature: number;
  language: 'auto' | 'english' | 'urdu';
}

export const DEFAULT_OLLAMA_CONFIG: OllamaConfig = {
  baseUrl: 'http://localhost:11434',
  model: 'qwen2.5:3b',
  temperature: 0.2,
  language: 'auto',
};

const OLLAMA_STORAGE_KEY = 'cdr_ipdr_ollama_config_v1';

export function loadOllamaConfig(): OllamaConfig {
  try {
    const raw = localStorage.getItem(OLLAMA_STORAGE_KEY);
    if (!raw) return DEFAULT_OLLAMA_CONFIG;
    const parsed = JSON.parse(raw);
    const savedBase = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '';
    const isLocalBase =
      savedBase.startsWith('http://localhost') ||
      savedBase.startsWith('http://127.0.0.1') ||
      savedBase.startsWith('https://localhost');

    return {
      baseUrl: isLocalBase ? savedBase : DEFAULT_OLLAMA_CONFIG.baseUrl,
      model:
        typeof parsed.model === 'string' &&
        parsed.model &&
        !parsed.model.startsWith('gemini') &&
        !parsed.model.startsWith('gpt')
          ? parsed.model
          : DEFAULT_OLLAMA_CONFIG.model,
      temperature:
        typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
          ? parsed.temperature
          : DEFAULT_OLLAMA_CONFIG.temperature,
      language:
        parsed.language === 'english' || parsed.language === 'urdu' || parsed.language === 'auto'
          ? parsed.language
          : 'auto',
    };
  } catch {
    return DEFAULT_OLLAMA_CONFIG;
  }
}

export function saveOllamaConfig(config: OllamaConfig): void {
  localStorage.setItem(OLLAMA_STORAGE_KEY, JSON.stringify(config));
}

function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '') || 'http://localhost:11434';
}

export async function testOllamaConnection(
  baseUrl: string
): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const endpoint = `${cleanBaseUrl(baseUrl)}/api/tags`;
  try {
    const res = await fetch(endpoint, { method: 'GET' });
    if (!res.ok) {
      return {
        ok: false,
        models: [],
        error: `Ollama returned HTTP ${res.status} (${res.statusText}).`,
      };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (data.models ?? [])
      .map((m) => m.name)
      .filter((n): n is string => Boolean(n));
    return { ok: true, models };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    return {
      ok: false,
      models: [],
      error: `Cannot reach local Ollama at ${cleanBaseUrl(
        baseUrl
      )} (${msg}). Make sure Ollama is running and OLLAMA_ORIGINS is set.`,
    };
  }
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function ollamaChat(
  config: OllamaConfig,
  messages: OllamaChatMessage[],
  signal?: AbortSignal
): Promise<string> {
  const endpoint = `${cleanBaseUrl(config.baseUrl)}/api/chat`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model: config.model,
      messages,
      stream: false,
      options: {
        temperature: config.temperature,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Ollama error HTTP ${res.status}: ${text || res.statusText}`);
  }

  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content?.trim() ?? '';
}

export async function suggestColumnMappingWithAi(
  config: OllamaConfig,
  recordType: RecordType,
  headers: string[],
  sampleRows: Record<string, unknown>[]
): Promise<{ mapping: Record<string, string>; notes?: string }> {
  const fields = recordType === 'ipdr' ? IPDR_FIELDS : CDR_FIELDS;
  const fieldSummary = fields.map((f) => `${f.key} (${f.label}: ${f.description})`).join('\n');

  const prompt = [
    `Map the uploaded ${recordType.toUpperCase()} file headers to canonical fields.`,
    `Canonical fields:\n${fieldSummary}`,
    `Uploaded file headers: ${JSON.stringify(headers)}`,
    `Sample rows (first 3): ${JSON.stringify(sampleRows.slice(0, 3))}`,
    `Respond ONLY with valid JSON in this exact shape: {"mapping": {"<canonicalField>": "<exactHeaderName>"}, "notes": "<short note>"}. Omit unmapped fields.`,
  ].join('\n\n');

  const rawReply = await ollamaChat(config, [
    {
      role: 'system',
      content:
        'You are a telecom data schema assistant. Return strictly valid JSON mapping canonical fields to exact uploaded column headers.',
    },
    { role: 'user', content: prompt },
  ]);

  const stripped = rawReply
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const jsonStart = stripped.indexOf('{');
  const jsonEnd = stripped.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error('AI response did not contain valid JSON.');
  }

  const parsed = JSON.parse(stripped.slice(jsonStart, jsonEnd + 1)) as {
    mapping?: Record<string, unknown>;
    notes?: string;
  };

  const validHeaderSet = new Set(headers);
  const validFieldSet = new Set(fields.map((f) => f.key));
  const cleanMapping: Record<string, string> = {};

  if (parsed.mapping && typeof parsed.mapping === 'object') {
    for (const [k, v] of Object.entries(parsed.mapping)) {
      if (validFieldSet.has(k) && typeof v === 'string' && validHeaderSet.has(v)) {
        cleanMapping[k] = v;
      }
    }
  }

  return {
    mapping: cleanMapping,
    notes: typeof parsed.notes === 'string' ? parsed.notes : undefined,
  };
}
