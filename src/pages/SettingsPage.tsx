import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Save,
  Terminal,
  ShieldCheck,
  Database,
  SlidersHorizontal,
  Lock,
} from 'lucide-react';
import {
  loadOllamaConfig,
  saveOllamaConfig,
  testOllamaConnection,
  type OllamaConfig,
} from '@/lib/ollamaClient';
import { useCases } from '@/context/CaseContext';

export function SettingsPage() {
  const { cases, activeCase } = useCases();
  const [config, setConfig] = useState<OllamaConfig>(() => loadOllamaConfig());
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; models: string[]; error?: string } | null>(
    null
  );
  const [savedBanner, setSavedBanner] = useState(false);

  const runConnectionTest = async (targetConfig = config) => {
    setTesting(true);
    const res = await testOllamaConnection(targetConfig.baseUrl);
    setStatus(res);
    if (res.ok && res.models.length > 0 && !res.models.includes(targetConfig.model)) {
      const updated = { ...targetConfig, model: res.models[0] };
      setConfig(updated);
      saveOllamaConfig(updated);
    }
    setTesting(false);
  };

  useEffect(() => {
    runConnectionTest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveOllamaConfig(config);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 3000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Local AI & Application Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Zero-cloud architecture: AI inference runs exclusively on the analyst&apos;s local PC via Ollama.
        </p>
      </div>

      {/* Confidentiality Banner */}
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-start gap-3 text-xs text-emerald-800 dark:text-emerald-300">
        <Lock className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">Strict Data Confidentiality Enforced</div>
          <div>
            Cloud AI providers are intentionally disabled. Telecom CDR/IPDR records never leave this workstation—all storage (IndexedDB) and AI reasoning (local Ollama) remain 100% offline.
          </div>
        </div>
      </div>

      {/* Ollama Connection Card */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-sky-500/15 text-sky-500 flex items-center justify-center">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Local Ollama Configuration
              </h2>
              <p className="text-xs text-slate-500">
                Direct browser-to-localhost connection (zero external API traffic)
              </p>
            </div>
          </div>

          {status && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                status.ok
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
              }`}
            >
              {status.ok ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Connected ({status.models.length} model{status.models.length === 1 ? '' : 's'})
                </>
              ) : (
                <>
                  <AlertCircle className="h-3.5 w-3.5" />
                  Offline
                </>
              )}
            </span>
          )}
        </div>

        {status && !status.ok && status.error && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
            {status.error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Ollama Base URL
            </label>
            <input
              type="url"
              value={config.baseUrl}
              onChange={(e) => setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder="http://localhost:11434"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Local Model Name
            </label>
            {status?.ok && status.models.length > 0 ? (
              <select
                value={config.model}
                onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              >
                {status.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={config.model}
                onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))}
                placeholder="qwen2.5:3b"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Preferred Response Language
            </label>
            <select
              value={config.language}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  language: e.target.value as OllamaConfig['language'],
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="auto">Auto (Match User Prompt: English / Urdu)</option>
              <option value="english">English</option>
              <option value="urdu">Urdu (اردو)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Temperature: {config.temperature.toFixed(1)} (lower = more factual)
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={config.temperature}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, temperature: Number(e.target.value) }))
              }
              className="w-full accent-sky-500 mt-2"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={testing}
            onClick={() => runConnectionTest(config)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
            Test Connection & Refresh Models
          </button>

          <div className="flex items-center gap-3">
            {savedBanner && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                Settings saved!
              </span>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              Save Settings
            </button>
          </div>
        </div>
      </form>

      {/* Setup Guide Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-sky-500" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            One-Time Analyst PC Setup (Ollama + CORS)
          </h2>
        </div>

        <ol className="list-decimal list-inside space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
          <li>
            Install Ollama on the analyst PC from{' '}
            <span className="font-mono text-sky-600 dark:text-sky-400">https://ollama.com</span>.
          </li>
          <li>
            Pull a recommended local model (<code className="font-mono">qwen2.5:3b</code> for 8 GB RAM or{' '}
            <code className="font-mono">qwen2.5</code> for 16+ GB RAM):
            <pre className="mt-1.5 rounded-lg bg-slate-950 text-slate-200 p-2.5 font-mono overflow-x-auto">
              ollama pull qwen2.5:3b
            </pre>
          </li>
          <li>
            Allow browser CORS requests in Command Prompt / PowerShell, then restart Ollama:
            <pre className="mt-1.5 rounded-lg bg-slate-950 text-slate-200 p-2.5 font-mono overflow-x-auto">
              setx OLLAMA_ORIGINS "*"
            </pre>
          </li>
        </ol>
      </div>

      {/* Privacy & Storage Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="text-xs space-y-1">
            <div className="font-bold text-sm text-slate-900 dark:text-white">
              Local Browser Storage & Privacy
            </div>
            <div className="text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Database className="h-3.5 w-3.5" />
              <span>
                {cases.length} case(s) stored in IndexedDB · Active case:{' '}
                <strong>{activeCase?.name}</strong> ({activeCase?.cdrCount ?? 0} CDR /{' '}
                {activeCase?.ipdrCount ?? 0} IPDR)
              </span>
            </div>
          </div>
        </div>

        <Link
          to="/ipdr"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-sky-500" />
          Manage IPDR App Rules
        </Link>
      </div>
    </div>
  );
}
