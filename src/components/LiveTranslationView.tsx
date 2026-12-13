import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Loader2,
  X,
} from 'lucide-react';
import {
  TRANSLATION_LANGUAGES,
  swapTranslationState,
} from '../utils/beaconnLogic';

interface LiveTranslationViewProps {
  token: string;
  assistantResult?: {
    id: string;
    sourceText: string;
    translatedText: string;
    targetLang: string;
    detectedLanguage: string | null;
  } | null;
}

export function LiveTranslationView({
  token,
  assistantResult = null,
}: LiveTranslationViewProps) {
  const [sourceLang, setSourceLang] = useState<string>('auto');
  const [targetLang, setTargetLang] = useState<string>('es');
  const [sourceText, setSourceText] = useState<string>('');
  const [translatedText, setTranslatedText] = useState<string>('');
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const skipNextAutoTranslationRef = useRef(false);

  const runTranslation = useCallback(
    async (text: string, src: string, tgt: string) => {
      const trimmed = text.trim();
      if (!trimmed) {
        abortRef.current?.abort();
        setTranslatedText('');
        setDetectedLanguage(null);
        setLatencyMs(null);
        setErrorMsg(null);
        setIsTranslating(false);
        return;
      }

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const myReqId = ++requestIdRef.current;

      setIsTranslating(true);
      setErrorMsg(null);

      try {
        const res = await fetch('/api/translate/text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            text: trimmed,
            sourceLang: src,
            targetLang: tgt,
          }),
          signal: ctrl.signal,
        });

        const data = (await res.json()) as {
          translatedText?: string;
          detectedLanguage?: string;
          latencyMs?: number;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'Translation failed.');
        }

        if (requestIdRef.current === myReqId) {
          setTranslatedText(data.translatedText ?? '');
          setDetectedLanguage(data.detectedLanguage ?? null);
          setLatencyMs(typeof data.latencyMs === 'number' ? data.latencyMs : null);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (requestIdRef.current === myReqId) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to translate text right now.'
          );
        }
      } finally {
        if (requestIdRef.current === myReqId) {
          setIsTranslating(false);
        }
      }
    },
    [token]
  );

  useEffect(() => {
    if (!assistantResult) return;
    abortRef.current?.abort();
    skipNextAutoTranslationRef.current = true;
    setSourceLang('auto');
    setTargetLang(assistantResult.targetLang);
    setSourceText(assistantResult.sourceText);
    setTranslatedText(assistantResult.translatedText);
    setDetectedLanguage(assistantResult.detectedLanguage);
    setLatencyMs(null);
    setErrorMsg(null);
    setIsTranslating(false);
  }, [assistantResult]);

  // Live debounced translation as the user writes
  useEffect(() => {
    if (skipNextAutoTranslationRef.current) {
      skipNextAutoTranslationRef.current = false;
      return;
    }
    const trimmed = sourceText.trim();
    if (!trimmed) {
      abortRef.current?.abort();
      setTranslatedText('');
      setDetectedLanguage(null);
      setLatencyMs(null);
      setErrorMsg(null);
      setIsTranslating(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void runTranslation(sourceText, sourceLang, targetLang);
    }, 450);

    return () => {
      window.clearTimeout(timer);
    };
  }, [sourceText, sourceLang, targetLang, runTranslation]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleSwapLanguages = () => {
    const next = swapTranslationState({
      sourceLang,
      targetLang,
      sourceText,
      translatedText,
      detectedLang: detectedLanguage,
    });
    setSourceLang(next.sourceLang);
    setTargetLang(next.targetLang);
    setSourceText(next.sourceText);
    setTranslatedText(next.translatedText);
    setDetectedLanguage(null);
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setSourceText('');
    setTranslatedText('');
    setDetectedLanguage(null);
    setLatencyMs(null);
    setErrorMsg(null);
    setIsTranslating(false);
  };

  const handleCopyTranslation = async () => {
    if (!translatedText.trim()) return;
    let didCopy = false;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(translatedText);
        didCopy = true;
      }
    } catch {
      // Fall back to execCommand when Clipboard API is blocked in an iframe
    }

    if (!didCopy) {
      try {
        const helper = document.createElement('textarea');
        helper.value = translatedText;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.top = '-9999px';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.focus();
        helper.select();
        didCopy = document.execCommand('copy');
        document.body.removeChild(helper);
      } catch {
        didCopy = false;
      }
    }

    if (didCopy) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } else {
      setErrorMsg('Unable to copy translated text to clipboard.');
    }
  };

  const sourceLabel =
    sourceLang === 'auto'
      ? detectedLanguage
        ? `Detected: ${detectedLanguage}`
        : 'Detect language'
      : TRANSLATION_LANGUAGES.find((l) => l.code === sourceLang)?.label ?? sourceLang;

  const targetLabel =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetLang)?.label ?? targetLang;

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full">
      <header className="px-6 sm:px-8 pt-6 pb-4 border-b border-white/8 shrink-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
          Live Translation
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Write or paste text on the left to translate live across languages.
        </p>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 sm:px-8 py-6 flex flex-col gap-4 max-w-6xl w-full mx-auto">
        {errorMsg && (
          <div
            role="alert"
            className="bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-4 py-3 text-sm"
          >
            {errorMsg}
          </div>
        )}

        {/* Language Pair Selector Row */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="min-w-0">
            <label htmlFor="source-lang-select" className="sr-only">
              Source language
            </label>
            <select
              id="source-lang-select"
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="w-full bg-[#121526] border border-white/12 text-slate-100 text-sm font-medium rounded-xl px-4 py-3 focus:outline-none focus:border-indigo-500"
            >
              <option value="auto">
                {detectedLanguage
                  ? `Detect language (${detectedLanguage})`
                  : 'Detect language'}
              </option>
              {TRANSLATION_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleSwapLanguages}
            aria-label="Swap languages"
            title="Swap languages"
            className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#121526] hover:bg-[#191F38] border border-white/12 text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <label htmlFor="target-lang-select" className="sr-only">
              Target language
            </label>
            <select
              id="target-lang-select"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="w-full bg-[#121526] border border-white/12 text-slate-100 text-sm font-medium rounded-xl px-4 py-3 focus:outline-none focus:border-indigo-500"
            >
              {TRANSLATION_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Two-Pane Side-by-Side Text Translation Area */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-h-[340px]">
          {/* Source Input Pane */}
          <div className="flex flex-col bg-[#121526] border border-white/12 focus-within:border-indigo-500/70 rounded-2xl overflow-hidden">
            <div className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-400">
                {sourceLabel}
              </span>
              {sourceText.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear source text"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <label htmlFor="translation-source-input" className="sr-only">
              Enter text to translate
            </label>
            <textarea
              id="translation-source-input"
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value.slice(0, 5000))}
              placeholder="Enter text"
              className="flex-1 w-full min-h-[240px] resize-none bg-transparent px-4 py-2 text-lg sm:text-xl leading-relaxed text-white placeholder:text-slate-500 focus:outline-none"
            />

            <div className="px-4 py-3 border-t border-white/8 flex items-center justify-between gap-3">
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {sourceText.length} / 5,000
              </span>

              <button
                type="button"
                onClick={() => runTranslation(sourceText, sourceLang, targetLang)}
                disabled={!sourceText.trim() || isTranslating}
                className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isTranslating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Translate</span>
              </button>
            </div>
          </div>

          {/* Translated Output Pane */}
          <div className="flex flex-col bg-[#161B30] border border-white/10 rounded-2xl overflow-hidden">
            <div className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-indigo-300">
                {targetLabel}
              </span>
              {isTranslating && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                  <span>Translating...</span>
                </span>
              )}
            </div>

            <div
              aria-live="polite"
              data-testid="translation-output-pane"
              className="flex-1 min-h-[240px] overflow-y-auto px-4 py-2"
            >
              {translatedText ? (
                <p className="text-lg sm:text-xl leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
                  {translatedText}
                </p>
              ) : (
                <p className="text-lg sm:text-xl leading-relaxed text-slate-500 select-none">
                  Translation
                </p>
              )}
            </div>

            <div className="px-4 py-3 border-t border-white/8 flex items-center justify-between gap-3">
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {latencyMs !== null ? `${latencyMs}ms` : ''}
              </span>

              <button
                type="button"
                onClick={handleCopyTranslation}
                disabled={!translatedText.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/8 hover:bg-white/14 disabled:opacity-35 disabled:cursor-not-allowed text-slate-200 text-xs font-medium rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy to Clipboard</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
