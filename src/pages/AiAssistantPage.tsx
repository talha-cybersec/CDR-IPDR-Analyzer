import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  Send,
  AlertTriangle,
  FileText,
  FileDown,
  Loader2,
  Settings,
  Sparkles,
  CheckCircle2,
  WifiOff,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  FlaskConical,
  ShieldCheck,
  Database,
} from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import { useCaseIpdrData } from '@/lib/useCaseIpdrData';
import { useCases } from '@/context/CaseContext';
import { useAuth } from '@/context/AuthContext';
import { loadAppRules } from '@/lib/appSignatures';
import { enrichIpdrRecords } from '@/lib/ipdrAnalytics';
import { fingerprintIpdrSessions } from '@/lib/antiForensics';
import {
  computeEntityStats,
  computeOverviewStats,
  computePairStats,
} from '@/lib/cdrAnalytics';
import {
  buildCaseIntelligenceBrief,
  detectCaseAnomalies,
  runLocalStructuredQuery,
  type AnomalyFinding,
} from '@/lib/anomalyDetector';
import {
  loadOllamaConfig,
  saveOllamaConfig,
  ollamaChat,
  testOllamaConnection,
  type OllamaChatMessage,
} from '@/lib/ollamaClient';
import { computeSuspectRiskScores, type RiskTier } from '@/lib/riskScoring';
import {
  generatePakistaniCrimeScenario,
  runForensicBenchmark,
  type BenchmarkReport,
} from '@/lib/forensicBenchmark';
import { sanitizeForLlm } from '@/lib/promptSanitizer';
import {
  appendAuditLog,
  attachFileToCase,
  bulkAddCdrRecords,
  bulkAddIpdrRecords,
  createCase,
} from '@/db/database';
import { sha256Hex } from '@/lib/forensicCrypto';
import { exportCaseSummaryPdf } from '@/lib/exporters';

type AiTab = 'chat' | 'risk' | 'anomalies' | 'summary' | 'benchmark';

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  contextSent?: string;
}

const QUICK_PROMPTS = [
  'Who are the top 3 most active numbers and their main contacts?',
  'Is there any suspicious late-night activity or VPN usage?',
  'Summarize device (IMEI) and location patterns in this case.',
  'اس کیس کی مشکوک سرگرمیوں کا خلاصہ اردو میں بتائیں۔',
];

function tierBadgeClass(tier: RiskTier): string {
  switch (tier) {
    case 'Critical':
      return 'bg-rose-500/15 text-rose-500';
    case 'High':
      return 'bg-amber-500/15 text-amber-500';
    case 'Medium':
      return 'bg-sky-500/15 text-sky-500';
    default:
      return 'bg-emerald-500/15 text-emerald-500';
  }
}

function tierBarClass(tier: RiskTier): string {
  switch (tier) {
    case 'Critical':
      return 'bg-rose-500';
    case 'High':
      return 'bg-amber-500';
    case 'Medium':
      return 'bg-sky-500';
    default:
      return 'bg-emerald-500';
  }
}

export function AiAssistantPage() {
  const { records: cdrRecords, loading: loadingCdr, activeCase } = useCaseCdrData();
  const { records: rawIpdrRecords, loading: loadingIpdr } = useCaseIpdrData();
  const { refreshCases, selectCase } = useCases();
  const { username } = useAuth();

  const [tab, setTab] = useState<AiTab>('chat');
  const [ollamaStatus, setOllamaStatus] = useState<{
    checked: boolean;
    ok: boolean;
    model: string;
    error?: string;
  }>({ checked: false, ok: false, model: loadOllamaConfig().model });

  // Chat state
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [expandedContextId, setExpandedContextId] = useState<string | null>(null);

  // Anomaly AI explanation state
  const [anomalyExplanations, setAnomalyExplanations] = useState<Record<string, string>>({});
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainingAll, setExplainingAll] = useState(false);
  const [allExplanation, setAllExplanation] = useState('');

  // Auto Case Summary state
  const [summaryLang, setSummaryLang] = useState<'english' | 'urdu'>('english');
  const [narrative, setNarrative] = useState('');
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Benchmark state
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(() => runForensicBenchmark());
  const [loadingScenario, setLoadingScenario] = useState(false);
  const [scenarioMsg, setScenarioMsg] = useState<string | null>(null);

  const rules = useMemo(() => loadAppRules(), []);
  const ipdrRecords = useMemo(
    () => enrichIpdrRecords(rawIpdrRecords, rules),
    [rawIpdrRecords, rules]
  );
  const fingerprintedIpdr = useMemo(
    () => fingerprintIpdrSessions(ipdrRecords),
    [ipdrRecords]
  );

  const cdrStats = useMemo(() => computeOverviewStats(cdrRecords), [cdrRecords]);
  const entities = useMemo(() => computeEntityStats(cdrRecords), [cdrRecords]);
  const pairs = useMemo(() => computePairStats(cdrRecords), [cdrRecords]);
  const anomalies = useMemo(
    () => detectCaseAnomalies(cdrRecords, ipdrRecords),
    [cdrRecords, ipdrRecords]
  );
  const riskProfiles = useMemo(
    () => computeSuspectRiskScores(cdrRecords, fingerprintedIpdr),
    [cdrRecords, fingerprintedIpdr]
  );

  const injectionScan = useMemo(() => {
    const rawLocations = cdrRecords.map((r) => r.location ?? '').join('\n');
    const rawDomains = ipdrRecords.map((r) => r.domain ?? '').join('\n');
    return sanitizeForLlm(`${rawLocations}\n${rawDomains}`);
  }, [cdrRecords, ipdrRecords]);

  const caseName = activeCase?.name ?? 'Investigation Case';
  const caseBrief = useMemo(
    () => buildCaseIntelligenceBrief(caseName, cdrRecords, ipdrRecords, anomalies),
    [caseName, cdrRecords, ipdrRecords, anomalies]
  );

  useEffect(() => {
    const cfg = loadOllamaConfig();
    testOllamaConnection(cfg.baseUrl).then((res) => {
      let activeModel = cfg.model;
      if (res.ok && res.models.length > 0 && !res.models.includes(cfg.model)) {
        activeModel = res.models[0];
        saveOllamaConfig({ ...cfg, model: activeModel });
      }
      setOllamaStatus({
        checked: true,
        ok: res.ok,
        model: activeModel,
        error: res.error,
      });
    });
  }, []);

  const handleSendChat = async (promptText?: string) => {
    const question = (promptText ?? input).trim();
    if (!question || chatBusy) return;

    setAiError(null);
    const userItem: ChatItem = { id: crypto.randomUUID(), role: 'user', content: question };
    setMessages((prev) => [...prev, userItem]);
    if (!promptText) setInput('');
    setChatBusy(true);

    try {
      const cfg = loadOllamaConfig();
      const targetedQuery = runLocalStructuredQuery(question, cdrRecords, ipdrRecords, anomalies);
      const groundedContext = [caseBrief, targetedQuery].filter(Boolean).join('\n\n---\n\n');

      const langInstruction =
        cfg.language === 'urdu'
          ? 'Always reply in clear Urdu.'
          : cfg.language === 'english'
            ? 'Always reply in clear English.'
            : 'Reply in the same language as the user question (English or Urdu).';

      const apiMessages: OllamaChatMessage[] = [
        {
          role: 'system',
          content: `You are a telecom forensic analyst assistant analyzing local CDR and IPDR data. Answer strictly using the grounded case statistics and query results provided below. Never invent phone numbers, timestamps, or IPs. ${langInstruction}\n\n${groundedContext}`,
        },
        ...messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: question },
      ];

      const reply = await ollamaChat(cfg, apiMessages);
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: reply || 'No response received from model.',
          contextSent: groundedContext,
        },
      ]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Ollama request failed.');
    } finally {
      setChatBusy(false);
    }
  };

  const handleExplainAnomaly = async (finding: AnomalyFinding) => {
    setAiError(null);
    setExplainingId(finding.id);
    try {
      const cfg = loadOllamaConfig();
      const reply = await ollamaChat(cfg, [
        {
          role: 'system',
          content:
            'You are a telecom forensic investigator. Explain why the detected anomaly matters in a CDR/IPDR investigation and suggest 2-3 concrete follow-up checks in concise bullet points.',
        },
        {
          role: 'user',
          content: `Finding [${finding.severity.toUpperCase()} - ${finding.category}]: ${
            finding.title
          }\nSummary: ${finding.summary}\nEvidence:\n${finding.evidence.join('\n')}`,
        },
      ]);
      setAnomalyExplanations((prev) => ({ ...prev, [finding.id]: reply }));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to explain anomaly.');
    } finally {
      setExplainingId(null);
    }
  };

  const handleExplainAllAnomalies = async () => {
    if (anomalies.length === 0) return;
    setAiError(null);
    setExplainingAll(true);
    try {
      const cfg = loadOllamaConfig();
      const reply = await ollamaChat(cfg, [
        {
          role: 'system',
          content:
            'You are a lead telecom forensic investigator. Synthesize the following automated anomaly detections into an investigative risk assessment and prioritized action plan.',
        },
        {
          role: 'user',
          content: anomalies
            .map(
              (a) =>
                `- [${a.severity.toUpperCase()}] ${a.title}: ${a.summary} (${a.evidence.join('; ')})`
            )
            .join('\n'),
        },
      ]);
      setAllExplanation(reply);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to explain anomalies.');
    } finally {
      setExplainingAll(false);
    }
  };

  const handleGenerateSummary = async () => {
    setAiError(null);
    setSummaryBusy(true);
    try {
      const cfg = loadOllamaConfig();
      const langNote =
        summaryLang === 'urdu'
          ? 'Write the entire narrative report in professional Urdu.'
          : 'Write the narrative report in concise, objective investigative English suitable for an official PDF case file.';

      const reply = await ollamaChat(cfg, [
        {
          role: 'system',
          content: `You are a telecom forensic intelligence officer. Write a structured case summary with sections: 1) Case Overview, 2) Key Subjects & Communication Links, 3) Digital/IPDR App Footprint, 4) Risk Indicators & Recommendations. Use only facts present in the brief. ${langNote}`,
        },
        {
          role: 'user',
          content: caseBrief,
        },
      ]);
      setNarrative(reply);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate case summary.');
    } finally {
      setSummaryBusy(false);
    }
  };

  const handleLoadScenarioCase = async () => {
    setLoadingScenario(true);
    setScenarioMsg(null);
    try {
      const created = await createCase(
        'Lahore-Islamabad Forensic Benchmark',
        'Labeled Pakistani CDR+IPDR evaluation case with planted IMEI swap, secret co-location, VPN evasion, impossible jump, and prompt-injection payload'
      );
      const cdrFileId = crypto.randomUUID();
      const ipdrFileId = crypto.randomUUID();
      const { cdrRecords: scCdr, ipdrRecords: scIpdr } = generatePakistaniCrimeScenario(
        created.id,
        cdrFileId,
        ipdrFileId
      );

      await bulkAddCdrRecords(scCdr);
      await bulkAddIpdrRecords(scIpdr);

      const cdrHash = await sha256Hex(JSON.stringify(scCdr));
      const ipdrHash = await sha256Hex(JSON.stringify(scIpdr));

      await attachFileToCase(created.id, {
        id: cdrFileId,
        name: 'scenario-lahore-isb-cdr.json',
        size: JSON.stringify(scCdr).length,
        recordType: 'cdr',
        rowCount: scCdr.length,
        importedAt: Date.now(),
        presetUsed: 'pakistani-benchmark',
        sha256: cdrHash,
        skippedCount: 0,
        parseDurationMs: 4,
      });

      await attachFileToCase(created.id, {
        id: ipdrFileId,
        name: 'scenario-lahore-isb-ipdr.json',
        size: JSON.stringify(scIpdr).length,
        recordType: 'ipdr',
        rowCount: scIpdr.length,
        importedAt: Date.now(),
        presetUsed: 'pakistani-benchmark',
        sha256: ipdrHash,
        skippedCount: 0,
        parseDurationMs: 3,
      });

      await appendAuditLog(
        created.id,
        username,
        'FILE_IMPORTED',
        `Loaded benchmark scenario (${scCdr.length} CDR, ${scIpdr.length} IPDR) with SHA-256 verification.`,
        cdrHash
      );

      await refreshCases();
      selectCase(created.id);
      setScenarioMsg(
        `Created & activated "${created.name}" (${scCdr.length} CDR + ${scIpdr.length} IPDR). Open Map, Network Graph, IPDR, Evidence Vault, or XAI Risk Scores to inspect!`
      );
    } finally {
      setLoadingScenario(false);
    }
  };

  if (loadingCdr || loadingIpdr) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Preparing local AI & XAI workspace...
      </div>
    );
  }

  const highCount = anomalies.filter((a) => a.severity === 'high').length;
  const medCount = anomalies.filter((a) => a.severity === 'medium').length;
  const lowCount = anomalies.filter((a) => a.severity === 'low').length;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Local AI Investigator, XAI Risk & Benchmark
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Zero-cloud Ollama analysis, prompt-injection defense, explainable 0–100 suspect risk scoring, and Precision/Recall evaluation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
              injectionScan.threatsBlocked > 0
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {injectionScan.threatsBlocked > 0
              ? `Injection Guard: Sanitized ${injectionScan.threatsBlocked} threat(s)`
              : 'Prompt-Injection Guard Active'}
          </span>

          {ollamaStatus.checked && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
                ollamaStatus.ok
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {ollamaStatus.ok ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Ollama Ready: {ollamaStatus.model}
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  Ollama Offline
                </>
              )}
            </span>
          )}
          <Link
            to="/settings"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
            AI Settings
          </Link>
        </div>
      </div>

      {aiError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400 flex items-center justify-between gap-3">
          <span>{aiError}</span>
          <Link to="/settings" className="underline font-semibold shrink-0">
            Check Settings
          </Link>
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
        {[
          { id: 'chat', label: 'Chat with Data', icon: Bot },
          { id: 'risk', label: `XAI Risk Scores (${riskProfiles.length})`, icon: ShieldAlert },
          { id: 'anomalies', label: `Anomalies (${anomalies.length})`, icon: AlertTriangle },
          { id: 'summary', label: 'Auto Case Summary & PDF', icon: FileText },
          { id: 'benchmark', label: 'Evaluation & Benchmark', icon: FlaskConical },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as AiTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                tab === t.id
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Chat with Data */}
      {tab === 'chat' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-[540px]">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => handleSendChat(qp)}
                disabled={chatBusy}
                className="px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] hover:border-sky-500/50 transition cursor-pointer"
              >
                {qp}
              </button>
            ))}
          </div>

          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[460px]">
            {messages.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <Bot className="h-8 w-8 mx-auto text-sky-500" />
                <div className="font-semibold text-sm text-slate-700 dark:text-slate-200">
                  Ask anything about {caseName}
                </div>
                <p className="max-w-md mx-auto">
                  Queries run locally against your {cdrRecords.length} CDR and {ipdrRecords.length}{' '}
                  IPDR records first, are sanitized for prompt injection, and sent only to your local Ollama model.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-3xl rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {m.content}
                  </div>
                  {m.contextSent && (
                    <div className="mt-1 max-w-3xl">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedContextId((id) => (id === m.id ? null : m.id))
                        }
                        className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-sky-500 cursor-pointer"
                      >
                        {expandedContextId === m.id ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                        View sanitized local context sent to Ollama
                      </button>
                      {expandedContextId === m.id && (
                        <pre className="mt-1 rounded-xl bg-slate-950 text-slate-300 p-3 text-[10px] overflow-x-auto max-h-48">
                          {m.contextSent}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
            {chatBusy && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                Thinking locally with Ollama...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat();
            }}
            className="p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English or Urdu (e.g., Who called +1234567890 at night?)"
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="submit"
              disabled={chatBusy || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2.5 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: Explainable Suspect Risk Scoring (0-100 XAI) */}
      {tab === 'risk' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Explainable Suspect Risk Scoring (0–100 XAI)
            </h2>
            <p className="text-xs text-slate-500">
              Transparent weighted risk score combining Graph Centrality (M2), Co-Location Meetings (M3), Anti-Forensics/VPN (M4), and Behavioral Anomalies (M5).
            </p>
          </div>

          {riskProfiles.length === 0 ? (
            <div className="text-xs text-slate-500">
              No CDR or IPDR records in the active case yet.
            </div>
          ) : (
            <div className="space-y-3">
              {riskProfiles.map((p) => (
                <div
                  key={p.number}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                        {p.number}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${tierBadgeClass(
                          p.tier
                        )}`}
                      >
                        {p.tier} ({p.score}/100)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {p.totalCdr} CDR · {p.totalIpdr} IPDR
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <Link
                        to={`/trace?number=${encodeURIComponent(p.number)}`}
                        className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        Trace
                      </Link>
                      <Link
                        to={`/timeline?number=${encodeURIComponent(p.number)}`}
                        className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                      >
                        Timeline
                      </Link>
                    </div>
                  </div>

                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${tierBarClass(p.tier)}`}
                      style={{ width: `${p.score}%` }}
                    />
                  </div>

                  {p.factors.length === 0 ? (
                    <div className="text-[11px] text-slate-500">
                      No risk indicators triggered (baseline activity).
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {p.factors.map((f, idx) => (
                        <span
                          key={idx}
                          title={`${f.module}: ${f.detail}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px]"
                        >
                          <strong className="text-rose-500">+{f.points}</strong>
                          <span>{f.label}</span>
                          <span className="text-[10px] text-slate-400">({f.module})</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Anomaly Detection */}
      {tab === 'anomalies' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5">
                <div className="text-[11px] text-rose-500 font-semibold">High Severity</div>
                <div className="text-xl font-bold text-rose-600 dark:text-rose-400">{highCount}</div>
              </div>
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5">
                <div className="text-[11px] text-amber-500 font-semibold">Medium Severity</div>
                <div className="text-xl font-bold text-amber-600 dark:text-amber-400">{medCount}</div>
              </div>
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5">
                <div className="text-[11px] text-sky-500 font-semibold">Low Severity</div>
                <div className="text-xl font-bold text-sky-600 dark:text-sky-400">{lowCount}</div>
              </div>
            </div>

            {anomalies.length > 0 && (
              <button
                type="button"
                disabled={explainingAll}
                onClick={handleExplainAllAnomalies}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium px-4 py-2.5 cursor-pointer"
              >
                {explainingAll ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Explain All Findings with AI
              </button>
            )}
          </div>

          {allExplanation && (
            <div className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-5 text-xs whitespace-pre-wrap leading-relaxed">
              <div className="font-bold text-sm text-sky-600 dark:text-sky-400 mb-2">
                AI Investigative Risk Assessment
              </div>
              {allExplanation}
            </div>
          )}

          {anomalies.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              No rule-based anomalies detected in the active case dataset.
            </div>
          ) : (
            <div className="space-y-3">
              {anomalies.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            a.severity === 'high'
                              ? 'bg-rose-500/15 text-rose-500'
                              : a.severity === 'medium'
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-sky-500/15 text-sky-500'
                          }`}
                        >
                          {a.severity}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {a.category}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {a.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{a.summary}</p>
                    </div>

                    <button
                      type="button"
                      disabled={explainingId === a.id}
                      onClick={() => handleExplainAnomaly(a)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-xs font-medium hover:bg-sky-500/20 cursor-pointer shrink-0"
                    >
                      {explainingId === a.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                      Explain with AI
                    </button>
                  </div>

                  <div className="text-[11px] font-mono text-slate-500 space-y-0.5">
                    {a.evidence.map((ev, idx) => (
                      <div key={idx}>• {ev}</div>
                    ))}
                  </div>

                  {a.evidenceRefs && a.evidenceRefs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                        Supporting Records:
                      </span>
                      {a.evidenceRefs.slice(0, 6).map((refId) => (
                        <span
                          key={refId}
                          className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/20 text-[10px] font-mono text-sky-600 dark:text-sky-400"
                        >
                          {refId}
                        </span>
                      ))}
                      {a.evidenceRefs.length > 6 && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          +{a.evidenceRefs.length - 6} more
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {a.affectedNumbers.map((num) => (
                      <Link
                        key={num}
                        to={`/trace?number=${encodeURIComponent(num)}`}
                        className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-sky-600 dark:text-sky-400 hover:underline"
                      >
                        Trace {num}
                      </Link>
                    ))}
                  </div>

                  {anomalyExplanations[a.id] && (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 text-xs whitespace-pre-wrap leading-relaxed">
                      {anomalyExplanations[a.id]}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Auto Case Summary & PDF Report */}
      {tab === 'summary' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                AI-Written Investigation Narrative
              </h2>
              <p className="text-xs text-slate-500">
                Generate a structured case brief from local data, edit it if needed, and embed it into the PDF report (with SHA-256 evidence hashes).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={summaryLang}
                onChange={(e) => setSummaryLang(e.target.value as 'english' | 'urdu')}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium"
              >
                <option value="english">English Report</option>
                <option value="urdu">Urdu Report (اردو)</option>
              </select>

              <button
                type="button"
                disabled={summaryBusy}
                onClick={handleGenerateSummary}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 cursor-pointer"
              >
                {summaryBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Generate AI Case Narrative
              </button>

              <button
                type="button"
                disabled={cdrRecords.length === 0}
                onClick={() =>
                  exportCaseSummaryPdf(
                    caseName,
                    cdrStats,
                    entities,
                    pairs,
                    cdrRecords,
                    narrative,
                    activeCase?.files
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 cursor-pointer"
              >
                <FileDown className="h-4 w-4" />
                Export PDF with Narrative
              </button>
            </div>
          </div>

          <textarea
            value={narrative}
            onChange={(e) => setNarrative(e.target.value)}
            rows={14}
            placeholder="Click 'Generate AI Case Narrative' to draft an investigative summary using local Ollama, or write/edit your own case notes here before exporting to PDF..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 text-xs leading-relaxed font-sans focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
      )}

      {/* TAB 5: Evaluation & Ground-Truth Benchmark */}
      {tab === 'benchmark' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Labeled Forensic Evaluation & Ground-Truth Benchmark
              </h2>
              <p className="text-xs text-slate-500">
                Runs all detectors against a synthetic Pakistani Lahore–Islamabad crime scenario with planted ground-truth attacks and benign control subscribers.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBenchmark(runForensicBenchmark())}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium px-3.5 py-2 cursor-pointer"
              >
                <FlaskConical className="h-4 w-4 text-sky-500" />
                Re-Run Precision / Recall Benchmark
              </button>
              <button
                type="button"
                disabled={loadingScenario}
                onClick={handleLoadScenarioCase}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 cursor-pointer"
              >
                {loadingScenario ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Database className="h-4 w-4" />
                )}
                Load Crime Scenario into New Case
              </button>
            </div>
          </div>

          {scenarioMsg && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
              {scenarioMsg}
            </div>
          )}

          {benchmark && (
            <>
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  Controlled Synthetic Validation Suite:
                </span>{' '}
                Evaluates {benchmark.datasetSummary.totalChecks} independent checks ({benchmark.datasetSummary.positiveControls} positive detections + {benchmark.datasetSummary.negativeControls} false-positive / boundary negative controls across {benchmark.datasetSummary.totalSubscribers} subscribers, {benchmark.totalCdr} CDR &amp; {benchmark.totalIpdr} IPDR rows). High scores verify rule-engine logic against controlled stress cases rather than guaranteeing carrier production accuracy.
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-center">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {benchmark.accuracy}%
                  </div>
                  <div className="text-[11px] text-slate-500">Accuracy</div>
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {benchmark.precision}%
                  </div>
                  <div className="text-[11px] text-slate-500">Precision</div>
                </div>
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
                  <div className="text-xl font-bold text-sky-600 dark:text-sky-400">
                    {benchmark.recall}%
                  </div>
                  <div className="text-[11px] text-slate-500">Recall</div>
                </div>
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
                  <div className="text-xl font-bold text-indigo-600 dark:text-indigo-400">
                    {benchmark.f1Score}%
                  </div>
                  <div className="text-[11px] text-slate-500">F1-Score</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                  <div className="text-xl font-bold text-slate-900 dark:text-white">
                    {benchmark.runtimeMs} ms
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Runtime ({benchmark.totalCdr} CDR / {benchmark.totalIpdr} IPDR)
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="text-xl font-bold text-amber-600 dark:text-amber-400">
                    {benchmark.injectionBlockedCount}
                  </div>
                  <div className="text-[11px] text-slate-500">Injections Blocked</div>
                </div>
              </div>

              {/* 2x2 Confusion Matrix */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4">
                <div className="text-xs font-bold text-slate-900 dark:text-white mb-2">
                  2×2 Confusion Matrix ({benchmark.datasetSummary.totalChecks} Independent Checks)
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 text-[11px] font-semibold text-slate-400" />
                  <div className="p-2 rounded bg-slate-100 dark:bg-slate-900 font-semibold text-slate-600 dark:text-slate-300">
                    Predicted Alert
                  </div>
                  <div className="p-2 rounded bg-slate-100 dark:bg-slate-900 font-semibold text-slate-600 dark:text-slate-300">
                    Predicted Benign
                  </div>

                  <div className="p-2 rounded bg-slate-100 dark:bg-slate-900 font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center">
                    Actual Positive
                  </div>
                  <div className="p-2 rounded border border-emerald-500/30 bg-emerald-500/10 font-bold text-emerald-600 dark:text-emerald-400">
                    TP: {benchmark.tp}
                  </div>
                  <div className="p-2 rounded border border-rose-500/30 bg-rose-500/10 font-bold text-rose-600 dark:text-rose-400">
                    FN: {benchmark.fn}
                  </div>

                  <div className="p-2 rounded bg-slate-100 dark:bg-slate-900 font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center">
                    Actual Benign
                  </div>
                  <div className="p-2 rounded border border-rose-500/30 bg-rose-500/10 font-bold text-rose-600 dark:text-rose-400">
                    FP: {benchmark.fp}
                  </div>
                  <div className="p-2 rounded border border-emerald-500/30 bg-emerald-500/10 font-bold text-emerald-600 dark:text-emerald-400">
                    TN: {benchmark.tn}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Ground-Truth Test Case</th>
                      <th className="px-3 py-2">Module</th>
                      <th className="px-3 py-2">Expected</th>
                      <th className="px-3 py-2">Detected</th>
                      <th className="px-3 py-2">Outcome</th>
                      <th className="px-3 py-2">Verification Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {benchmark.checks.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-medium">{c.label}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">{c.module}</td>
                        <td className="px-3 py-2">{c.expected ? 'Alert' : 'Benign'}</td>
                        <td className="px-3 py-2">{c.detected ? 'Alert' : 'Benign'}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              c.outcome === 'TP' || c.outcome === 'TN'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/15 text-rose-500'
                            }`}
                          >
                            {c.outcome}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-500">{c.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
