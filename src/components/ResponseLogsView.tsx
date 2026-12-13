import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Search } from 'lucide-react';
import { filterLogs, formatTimestampTime } from '../utils/beaconnLogic';
import type { LogCategory, ResponseLogEntry } from '../types';

interface ResponseLogsViewProps {
  logs: ResponseLogEntry[];
}

const CATEGORIES: Array<{ id: LogCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'chat', label: 'Chat' },
  { id: 'voice', label: 'Voice' },
  { id: 'translate', label: 'Translation' },
  { id: 'research', label: 'Extensive Research' },
  { id: 'docs', label: 'Documents' },
  { id: 'image', label: 'Images' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'auth', label: 'Auth' },
];

export function ResponseLogsView({ logs }: ResponseLogsViewProps) {
  const [category, setCategory] = useState<LogCategory | 'all'>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => filterLogs(logs, category, query),
    [logs, category, query]
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full">
      <header className="px-6 sm:px-8 pt-6 pb-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Real-Time Response Logs
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Live stream of authenticated user sessions, device permissions, and AI responses.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="logs-search-input" className="sr-only">
            Filter response logs
          </label>
          <input
            id="logs-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs..."
            className="w-full bg-[#13172B] border border-white/12 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
      </header>

      {/* Filter Bar */}
      <div className="px-6 sm:px-8 py-3 border-b border-white/8 flex items-center gap-1.5 overflow-x-auto shrink-0">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              category === cat.id
                ? 'bg-indigo-600 text-white'
                : 'bg-[#13172B] text-slate-400 hover:text-white border border-white/8'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Tabular Logs Stream */}
      <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-4">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-400">
            No log events match the current filter.
          </div>
        ) : (
          <div className="bg-[#121526] border border-white/10 rounded-2xl overflow-hidden divide-y divide-white/8">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {entry.status === 'ok' ? (
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0"
                      aria-label="Success"
                    />
                  ) : entry.status === 'error' ? (
                    <AlertTriangle
                      className="w-4 h-4 text-red-400 mt-0.5 shrink-0"
                      aria-label="Error"
                    />
                  ) : (
                    <Info
                      className="w-4 h-4 text-indigo-400 mt-0.5 shrink-0"
                      aria-label="Info"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-white">
                        {entry.action}
                      </span>
                      <span className="text-xs text-slate-400">
                        · {entry.category.toUpperCase()}
                      </span>
                      {entry.model && (
                        <span className="text-xs font-mono text-indigo-300">
                          · {entry.model}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 mt-1 break-words">
                      {entry.detail}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-400 shrink-0 pl-7 sm:pl-0">
                  {entry.latencyMs !== undefined && <span>{entry.latencyMs}ms</span>}
                  <span>{formatTimestampTime(entry.timestamp)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
