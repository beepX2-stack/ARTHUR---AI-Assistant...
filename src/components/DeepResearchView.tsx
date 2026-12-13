import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Search,
  Send,
  Sparkles,
  Square,
} from 'lucide-react';
import type { DeepResearchCitation } from '../utils/beaconnLogic';
import type {
  AssistantAction,
  AssistantProfile,
  AssistantReasoningDepth,
} from '../types';

interface DeepResearchViewProps {
  token: string;
  profile: AssistantProfile;
  launchRequest:
    | (Extract<AssistantAction, { action: 'start_research' }> & {
        interactionId: string;
      })
    | null;
}

type ResearchFormatPreset = 'comprehensive' | 'executive' | 'technical';

interface FollowUpEntry {
  id: string;
  question: string;
  answer: string;
}

function copyTextResilient(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => execCommandCopy(text));
  }
  return Promise.resolve(execCommandCopy(text));
}

function execCommandCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function DeepResearchView({ token, profile, launchRequest }: DeepResearchViewProps) {
  const [topic, setTopic] = useState('');
  const [focusNotes, setFocusNotes] = useState('');
  const [formatPreset, setFormatPreset] = useState<ResearchFormatPreset>('comprehensive');
  const [depthPreset, setDepthPreset] = useState<AssistantReasoningDepth>(
    profile.reasoningDepth
  );

  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'running' | 'completed' | 'failed'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [thoughts, setThoughts] = useState<string[]>([]);
  const [searches, setSearches] = useState<string[]>([]);
  const [citations, setCitations] = useState<DeepResearchCitation[]>([]);
  const [reportText, setReportText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const [isFollowingUp, setIsFollowingUp] = useState(false);
  const [followUps, setFollowUps] = useState<FollowUpEntry[]>([]);

  const pollTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const stopTimers = () => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (clockTimerRef.current !== null) {
      window.clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopTimers();
  }, []);

  useEffect(() => {
    setDepthPreset(profile.reasoningDepth);
  }, [profile.reasoningDepth]);

  const pollResearchStatus = async (id: string) => {
    try {
      const res = await fetch(`/api/research/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        status?: string;
        reportText?: string;
        thoughts?: string[];
        searches?: string[];
        urls?: DeepResearchCitation[];
        elapsedMs?: number;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Failed to read research status.');
      }

      if (Array.isArray(data.thoughts)) setThoughts(data.thoughts);
      if (Array.isArray(data.searches)) setSearches(data.searches);
      if (Array.isArray(data.urls)) setCitations(data.urls);
      if (data.reportText) setReportText(data.reportText);

      if (data.status === 'completed') {
        stopTimers();
        setElapsedMs(
          typeof data.elapsedMs === 'number'
            ? data.elapsedMs
            : Date.now() - startedAtRef.current
        );
        setStatus('completed');
        return;
      }

      if (data.status === 'failed') {
        stopTimers();
        setStatus('failed');
        setErrorMsg(data.error || 'Deep research agent failed to complete.');
        return;
      }

      pollTimerRef.current = window.setTimeout(() => {
        void pollResearchStatus(id);
      }, 2500);
    } catch (err) {
      stopTimers();
      setStatus('failed');
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to poll deep research task.'
      );
    }
  };

  const runResearch = async (
    requestedTopic: string,
    requestedFocus: string,
    requestedFormat: ResearchFormatPreset,
    requestedDepth: AssistantReasoningDepth
  ) => {
    const cleanTopic = requestedTopic.trim();
    if (!cleanTopic) {
      setErrorMsg('Please enter a research topic before starting Extensive Research.');
      return;
    }
    if (status === 'running') return;

    stopTimers();
    setErrorMsg(null);
    setThoughts([]);
    setSearches([]);
    setCitations([]);
    setReportText('');
    setFollowUps([]);
    setInteractionId(null);
    setElapsedMs(0);
    setStatus('running');
    startedAtRef.current = Date.now();

    clockTimerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 250);

    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          topic: cleanTopic,
          focusNotes: requestedFocus.trim(),
          formatPreset: requestedFormat,
          depthPreset: requestedDepth,
          assistantProfile: profile,
        }),
      });
      const data = (await res.json()) as {
        interactionId?: string;
        status?: string;
        error?: string;
      };

      if (!res.ok || !data.interactionId) {
        throw new Error(data.error || 'Unable to start Extensive Research.');
      }

      setInteractionId(data.interactionId);
      pollTimerRef.current = window.setTimeout(() => {
        void pollResearchStatus(data.interactionId!);
      }, 1500);
    } catch (err) {
      stopTimers();
      setStatus('failed');
      setErrorMsg(
        err instanceof Error ? err.message : 'Extensive Research request failed.'
      );
    }
  };

  const handleStartResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runResearch(topic, focusNotes, formatPreset, depthPreset);
  };

  useEffect(() => {
    if (!launchRequest) return;
    stopTimers();
    setTopic(launchRequest.topic);
    setFocusNotes(launchRequest.focusNotes ?? '');
    setFormatPreset(launchRequest.formatPreset ?? 'comprehensive');
    setDepthPreset(launchRequest.depthPreset ?? profile.reasoningDepth);
    setErrorMsg(null);
    setThoughts([]);
    setSearches([]);
    setCitations([]);
    setReportText('');
    setFollowUps([]);
    setInteractionId(launchRequest.interactionId);
    setElapsedMs(0);
    setStatus('running');
    startedAtRef.current = Date.now();
    clockTimerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 250);
    pollTimerRef.current = window.setTimeout(() => {
      void pollResearchStatus(launchRequest.interactionId);
    }, 800);
  }, [launchRequest?.interactionId]);

  const handleStopPolling = () => {
    stopTimers();
    setStatus('idle');
  };

  const handleCopyReport = async () => {
    if (!reportText) return;
    const ok = await copyTextResilient(reportText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = followUpQuestion.trim();
    if (!q || !interactionId || isFollowingUp) return;

    setIsFollowingUp(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/research/${encodeURIComponent(interactionId)}/followup`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ question: q }),
        }
      );
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'Follow-up query failed.');
      }
      setFollowUps((prev) => [
        ...prev,
        { id: `fu-${Date.now()}`, question: q, answer: data.answer! },
      ]);
      setFollowUpQuestion('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send follow-up.');
    } finally {
      setIsFollowingUp(false);
    }
  };

  const isRunning = status === 'running';

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full overflow-y-auto px-6 sm:px-8 py-6 max-w-5xl w-full mx-auto space-y-6">
      <header className="border-b border-white/8 pb-4">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white flex items-center gap-2.5">
          <Globe className="w-6 h-6 text-indigo-400" />
          <span>Extensive Research</span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Autonomous multi-step web synthesis, structured citations, and multi-section reports powered by Gemini Deep Research.
        </p>
      </header>

      {errorMsg && (
        <div
          role="alert"
          className="bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-4 py-3 text-sm"
        >
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={handleStartResearch}
        className="bg-[#121526] border border-white/10 rounded-2xl p-6 space-y-4"
      >
        <div>
          <label
            htmlFor="deep-research-topic"
            className="block text-xs font-medium text-slate-300 mb-1.5"
          >
            Research Topic or Question
          </label>
          <textarea
            id="deep-research-topic"
            rows={3}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., Compare solid-state EV battery roadmaps across major automakers for 2026–2030..."
            className="w-full bg-[#0B0D18] border border-white/12 rounded-xl px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 resize-y"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="deep-research-focus"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Structure / Focus Guidelines (Optional)
            </label>
            <input
              id="deep-research-focus"
              type="text"
              value={focusNotes}
              onChange={(e) => setFocusNotes(e.target.value)}
              placeholder="e.g., Include a comparison table and supply chain risks"
              className="w-full bg-[#0B0D18] border border-white/12 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <fieldset>
            <legend className="mb-2 text-xs font-medium text-slate-300">
              Reasoning Depth
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['quick', 'Quick', 'Prioritize speed and key findings'],
                ['balanced', 'Balanced', 'Broad research with concise synthesis'],
                ['deep', 'Deep', 'Thorough analysis and cross-checking'],
              ] as const).map(([depth, label, description]) => (
                <button
                  key={depth}
                  type="button"
                  aria-pressed={depthPreset === depth}
                  onClick={() => setDepthPreset(depth)}
                  className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                    depthPreset === depth
                      ? 'border-indigo-400/50 bg-indigo-500/15 text-white'
                      : 'border-white/10 bg-[#0B0D18] text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span className="block text-xs font-semibold">{label}</span>
                  <span className="mt-1 block text-[10px] leading-relaxed text-slate-400">
                    {description}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="deep-research-format"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Report Format
            </label>
            <select
              id="deep-research-format"
              value={formatPreset}
              onChange={(e) => setFormatPreset(e.target.value as ResearchFormatPreset)}
              className="w-full bg-[#0B0D18] border border-white/12 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
            >
              <option value="comprehensive">Comprehensive Synthesis</option>
              <option value="executive">Executive Brief</option>
              <option value="technical">Technical Deep Dive</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <span className="text-xs font-mono text-slate-400">
            deep-research-preview-04-2026 · Autonomous Search &amp; URL Synthesis
          </span>
          <div className="flex items-center gap-2.5">
            {isRunning && (
              <button
                type="button"
                onClick={handleStopPolling}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white/8 hover:bg-white/14 text-slate-200 text-xs font-medium rounded-xl transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="submit"
              disabled={isRunning}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              {isRunning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Researching...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Start Extensive Research</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Live Proof-of-Work Progress Panel */}
      {(isRunning || thoughts.length > 0 || searches.length > 0) && (
        <section
          aria-label="Research progress and reasoning trace"
          className="bg-[#121526] border border-white/10 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/8 pb-3">
            <div className="flex items-center gap-2.5">
              {isRunning ? (
                <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              )}
              <h2 className="text-sm font-semibold text-white">
                {isRunning ? 'Live Research Execution' : 'Research Execution Trace'}
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {(elapsedMs / 1000).toFixed(1)}s · {searches.length} queries · {thoughts.length} steps
            </span>
          </div>

          {searches.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-indigo-300" />
                <span>Search Queries Executed</span>
              </p>
              <ul className="space-y-1 text-xs text-slate-300 font-mono">
                {searches.map((q, idx) => (
                  <li key={`${q}-${idx}`} className="truncate">
                    {idx + 1}. {q}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {thoughts.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-400">Agent Reasoning Summaries</p>
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {thoughts.map((t, idx) => (
                  <p
                    key={idx}
                    className="text-xs leading-relaxed text-slate-300 bg-[#0B0D18] border border-white/8 rounded-xl px-3.5 py-2.5"
                  >
                    {t}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Completed Research Report */}
      {reportText && (
        <article className="bg-[#121526] border border-white/10 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-4">
            <div>
              <span className="text-xs font-mono uppercase tracking-wide text-indigo-300">
                Synthesized Report
              </span>
              <h2 className="text-lg font-semibold text-white mt-0.5">{topic.trim()}</h2>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {(elapsedMs / 1000).toFixed(1)}s · deep-research-preview-04-2026
              </span>
              <button
                type="button"
                onClick={handleCopyReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/8 hover:bg-white/14 text-slate-200 text-xs font-medium rounded-xl transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Report</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="prose prose-invert max-w-none text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
            {reportText}
          </div>

          {citations.length > 0 && (
            <div className="border-t border-white/8 pt-4 space-y-2">
              <h3 className="text-xs font-mono uppercase tracking-wide text-slate-400">
                Referenced Sources ({citations.length})
              </h3>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {citations.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0D18] border border-white/8 hover:border-indigo-500/50 rounded-xl text-xs text-slate-300 hover:text-white transition-colors"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 text-indigo-300" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Follow-up Thread Continuation */}
          {status === 'completed' && interactionId && (
            <div className="border-t border-white/8 pt-5 space-y-4">
              {followUps.map((fu) => (
                <div
                  key={fu.id}
                  className="bg-[#0B0D18] border border-white/10 rounded-xl p-4 space-y-2"
                >
                  <p className="text-xs font-semibold text-indigo-300">
                    Follow-up: {fu.question}
                  </p>
                  <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {fu.answer}
                  </p>
                </div>
              ))}

              <form onSubmit={handleFollowUp} className="flex gap-2.5">
                <label htmlFor="research-followup-input" className="sr-only">
                  Ask a follow-up question about this report
                </label>
                <input
                  id="research-followup-input"
                  type="text"
                  value={followUpQuestion}
                  onChange={(e) => setFollowUpQuestion(e.target.value)}
                  placeholder="Ask a follow-up question to expand any section..."
                  className="flex-1 bg-[#0B0D18] border border-white/12 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!followUpQuestion.trim() || isFollowingUp}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  {isFollowingUp ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>Ask</span>
                </button>
              </form>
            </div>
          )}
        </article>
      )}
    </div>
  );
}
