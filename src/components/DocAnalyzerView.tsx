import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { resolveDocumentMimeType } from '../utils/beaconnLogic';

interface DocAnalyzerViewProps {
  token: string;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const DOCUMENT_NOTES_STORAGE_KEY = 'arthur-document-notes';

interface SavedDocumentNote {
  id: string;
  title: string;
  sourceFileName: string;
  content: string;
  createdAt: string;
}

function readSavedNotes(): SavedDocumentNote[] {
  try {
    const stored = window.localStorage.getItem(DOCUMENT_NOTES_STORAGE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (note): note is SavedDocumentNote =>
        Boolean(note) &&
        typeof note === 'object' &&
        typeof note.id === 'string' &&
        typeof note.title === 'string' &&
        typeof note.sourceFileName === 'string' &&
        typeof note.content === 'string' &&
        typeof note.createdAt === 'string'
    );
  } catch (error) {
    console.error('Unable to read saved document notes.', error);
    return [];
  }
}

function buildDocumentNotesPrompt(additionalInstructions: string): string {
  return [
    'Create clear, accurate Markdown notes from the attached document for both studying and project work.',
    'Use these sections: Brief Summary; Key Ideas and Facts; Important Terms; Study Questions with Answers; Decisions and Action Items (only when supported by the document).',
    'Ground every claim in the file. Do not invent missing details. Cite page numbers, headings, or sections when available.',
    additionalInstructions
      ? `Additional user focus: ${additionalInstructions}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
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

export function DocAnalyzerView({ token }: DocAnalyzerViewProps) {
  const [fileData, setFileData] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    sizeBytes: number;
  } | null>(null);
  const [prompt, setPrompt] = useState('');
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [requestMode, setRequestMode] = useState<'analysis' | 'notes'>('analysis');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedNotes, setSavedNotes] = useState<SavedDocumentNote[]>(readSavedNotes);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size === 0) {
      setErrorMsg('The selected file is empty. Please choose a non-empty document.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg('File exceeds the 10 MB upload limit. Please choose a smaller document.');
      e.target.value = '';
      return;
    }

    setErrorMsg(null);
    const resolvedMime = resolveDocumentMimeType(file.name, file.type);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      setFileData({
        name: file.name,
        mimeType: resolvedMime,
        base64,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runDocumentRequest = async (mode: 'analysis' | 'notes') => {
    if (!fileData || isAnalyzing) return;

    setErrorMsg(null);
    setIsAnalyzing(true);
    setRequestMode(mode);
    if (mode === 'analysis') setAnalysis(null);
    setLatencyMs(null);

    try {
      const res = await fetch('/api/docs/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileBase64: fileData.base64,
          mimeType: fileData.mimeType,
          fileName: fileData.name,
          prompt:
            mode === 'notes'
              ? buildDocumentNotesPrompt(prompt.trim())
              : prompt.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: unknown;
        analysis?: unknown;
        latencyMs?: unknown;
      };
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Document analysis failed.'
        );
      }
      if (typeof data.analysis !== 'string' || !data.analysis.trim()) {
        throw new Error('The AI model returned an empty document response. Please retry.');
      }

      setLatencyMs(typeof data.latencyMs === 'number' ? data.latencyMs : null);
      if (mode === 'notes') {
        const note: SavedDocumentNote = {
          id: crypto.randomUUID(),
          title: `${fileData.name.replace(/\.[^.]+$/, '')} Notes`,
          sourceFileName: fileData.name,
          content: data.analysis,
          createdAt: new Date().toISOString(),
        };
        const nextNotes = [note, ...savedNotes];
        setSavedNotes(nextNotes);
        setActiveNoteId(note.id);
        try {
          window.localStorage.setItem(
            DOCUMENT_NOTES_STORAGE_KEY,
            JSON.stringify(nextNotes)
          );
        } catch (error) {
          console.error('Unable to save document notes in this browser.', error);
          setErrorMsg(
            'Notes were generated but could not be saved locally. Copy or download them to keep a copy.'
          );
        }
      } else {
        setAnalysis(data.analysis);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : mode === 'notes'
            ? 'Unable to create notes from the document.'
            : 'Unable to analyze document.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyze = (event: React.FormEvent) => {
    event.preventDefault();
    void runDocumentRequest('analysis');
  };

  const persistNotes = (nextNotes: SavedDocumentNote[]) => {
    setSavedNotes(nextNotes);
    try {
      window.localStorage.setItem(
        DOCUMENT_NOTES_STORAGE_KEY,
        JSON.stringify(nextNotes)
      );
      setErrorMsg(null);
    } catch (error) {
      console.error('Unable to update saved document notes.', error);
      setErrorMsg('Your edit is visible for this session but could not be saved locally.');
    }
  };

  const updateNote = (
    noteId: string,
    changes: Partial<Pick<SavedDocumentNote, 'title' | 'content'>>
  ) => {
    persistNotes(
      savedNotes.map((note) =>
        note.id === noteId ? { ...note, ...changes } : note
      )
    );
  };

  const handleDownloadNote = (note: SavedDocumentNote) => {
    const markdown = [
      `# ${note.title}`,
      '',
      `Source: ${note.sourceFileName}`,
      `Created: ${new Date(note.createdAt).toLocaleString()}`,
      '',
      note.content,
    ].join('\n');
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${note.title.replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').trim() || 'document-notes'}.md`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyAnalysis = async () => {
    if (!analysis) return;
    let didCopy = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(analysis);
        didCopy = true;
      } else {
        didCopy = execCommandCopy(analysis);
      }
    } catch {
      didCopy = execCommandCopy(analysis);
    }
    if (didCopy) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const activeNote =
    savedNotes.find((note) => note.id === activeNoteId) ?? savedNotes[0] ?? null;

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full overflow-y-auto px-6 sm:px-8 py-6 max-w-5xl w-full mx-auto space-y-6">
      <header className="border-b border-white/8 pb-4">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white flex items-center gap-2.5">
          <FileText className="w-6 h-6 text-indigo-400" />
          <span>Analyze Docs &amp; Files</span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Upload PDF, Word, Excel, or PowerPoint files to extract structured insights, summaries, and grounded answers using Gemini.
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
        onSubmit={handleAnalyze}
        className="bg-[#121526] border border-white/10 rounded-2xl p-6 space-y-5"
      >
        <input
          ref={fileInputRef}
          type="file"
          aria-label="Choose document or file to analyze"
          accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,application/pdf,application/vnd.openxmlformats-officedocument.*"
          onChange={handleFileChange}
          className="hidden"
        />

        {!fileData ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full border-2 border-dashed border-white/15 hover:border-indigo-500/60 rounded-xl p-8 text-center cursor-pointer transition-colors bg-[#0B0D18] block"
          >
            <Upload className="w-8 h-8 text-indigo-400 mx-auto mb-3" />
            <span className="block text-sm font-semibold text-white">
              Upload a Document or Spreadsheet
            </span>
            <span className="mt-1 block text-xs text-slate-400">
              Supports PDF (.pdf), Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, and text files (up to 10 MB)
            </span>
          </button>
        ) : (
          <div className="flex items-center justify-between bg-[#0B0D18] border border-white/12 rounded-xl p-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-5 h-5 text-indigo-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">{fileData.name}</p>
                <p className="text-xs text-slate-400 font-mono">
                  {fileData.mimeType} · {(fileData.sizeBytes / 1024).toFixed(1)} KB
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFileData(null)}
              aria-label="Remove uploaded file"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/8 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div>
          <label htmlFor="doc-analysis-prompt" className="block text-xs font-medium text-slate-300 mb-1.5">
            Additional Focus for Analysis or Notes (Optional)
          </label>
          <input
            id="doc-analysis-prompt"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g., Focus on key concepts, project risks, or financial metrics..."
            className="w-full bg-[#0B0D18] border border-white/12 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
          <button
            type="submit"
            disabled={!fileData || isAnalyzing}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {requestMode === 'analysis' ? 'Analyzing Document...' : 'Creating Notes...'}
                </span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Analyze Document</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void runDocumentRequest('notes')}
            disabled={!fileData || isAnalyzing}
            className="inline-flex items-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/10 px-5 py-2.5 text-xs font-semibold text-sky-100 transition-colors hover:bg-sky-300/15 disabled:opacity-45"
          >
            {isAnalyzing && requestMode === 'notes' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Creating Notes...</span>
              </>
            ) : (
              <>
                <FileText className="h-4 w-4" />
                <span>Create Notes</span>
              </>
            )}
          </button>
        </div>
        <p className="text-right text-[11px] leading-relaxed text-slate-500">
          Creating notes sends the selected file to Gemini. Saved notes stay in this browser.
        </p>
      </form>

      {savedNotes.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#121526] p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-white/8 pb-3">
            <div>
              <h2 className="text-base font-semibold text-white">Your Notes</h2>
              <p className="mt-1 text-xs text-slate-400">
                Editable notes saved locally in this browser.
              </p>
            </div>
            <span className="rounded-full bg-white/6 px-2.5 py-1 font-mono text-xs text-slate-300">
              {savedNotes.length}
            </span>
          </div>
          <div className="grid min-h-[300px] gap-4 md:grid-cols-[minmax(180px,0.7fr)_minmax(0,1.5fr)]">
            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {savedNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => setActiveNoteId(note.id)}
                  aria-pressed={activeNote?.id === note.id}
                  className={`w-full rounded-xl border px-3 py-3 text-left transition-colors ${
                    activeNote?.id === note.id
                      ? 'border-sky-300/35 bg-sky-300/10'
                      : 'border-white/8 bg-[#0B0D18] hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="block truncate text-sm font-medium text-white">
                    {note.title}
                  </span>
                  <span className="mt-1 block truncate text-[11px] text-slate-400">
                    {note.sourceFileName}
                  </span>
                </button>
              ))}
            </div>
            {activeNote ? (
                <div className="flex min-h-[300px] flex-col gap-3">
                  <label className="space-y-1.5 text-xs text-slate-400">
                    Note title
                    <input
                      value={activeNote.title}
                      maxLength={120}
                      onChange={(event) =>
                        updateNote(activeNote.id, { title: event.target.value })
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#0B0D18] px-3 py-2.5 text-sm text-white outline-none focus:border-sky-300/40"
                    />
                  </label>
                  <label className="flex min-h-0 flex-1 flex-col gap-1.5 text-xs text-slate-400">
                    Notes
                    <textarea
                      value={activeNote.content}
                      onChange={(event) =>
                        updateNote(activeNote.id, { content: event.target.value })
                      }
                      className="min-h-[220px] flex-1 resize-y rounded-lg border border-white/10 bg-[#0B0D18] px-3 py-2.5 text-sm leading-relaxed text-slate-100 outline-none focus:border-sky-300/40"
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      From {activeNote.sourceFileName}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadNote(activeNote)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-200 hover:bg-white/5"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Markdown
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextNotes = savedNotes.filter(
                            (note) => note.id !== activeNote.id
                          );
                          persistNotes(nextNotes);
                          setActiveNoteId(nextNotes[0]?.id ?? null);
                        }}
                        aria-label={`Delete note ${activeNote.title}`}
                        className="rounded-lg border border-red-400/15 p-2 text-red-300 hover:bg-red-400/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
            ) : (
              <div className="flex items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#0B0D18] p-6 text-center text-sm text-slate-500">
                Select a note to edit or download it.
              </div>
            )}
          </div>
        </section>
      )}

      {analysis && (
        <article className="bg-[#121526] border border-white/10 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
            <div>
              <span className="text-xs font-mono uppercase tracking-wide text-indigo-300">
                Extraction &amp; Analysis Result
              </span>
              <h2 className="text-lg font-semibold text-white mt-0.5">
                {fileData?.name ?? 'Document Analysis'}
              </h2>
            </div>

            <div className="flex items-center gap-3">
              {latencyMs !== null && (
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {latencyMs}ms · gemini-4-hydrogen
                </span>
              )}
              <button
                type="button"
                onClick={handleCopyAnalysis}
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
                    <span>Copy Analysis</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="prose prose-invert max-w-none text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
            {analysis}
          </div>
        </article>
      )}
    </div>
  );
}
