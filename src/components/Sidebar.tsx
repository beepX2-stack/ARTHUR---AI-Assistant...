import React from 'react';
import {
  Activity,
  FileText,
  Gamepad2,
  Image as ImageIcon,
  Keyboard,
  Languages,
  LogOut,
  Map,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { BeaconnLogo } from './BeaconnLogo';
import { buildPermissionSummary } from '../utils/beaconnLogic';
import type { ChatThread, UserProfile, WorkspaceTab } from '../types';

interface SidebarProps {
  user: UserProfile;
  threads: ChatThread[];
  activeThreadId: string | null;
  activeTab: WorkspaceTab;
  logCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onNewChat: () => void;
  onSelectThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onOpenShortcuts: () => void;
  onLogout: () => void;
}

export function Sidebar({
  user,
  threads,
  activeThreadId,
  activeTab,
  logCount,
  mobileOpen,
  onCloseMobile,
  onSelectTab,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onOpenShortcuts,
  onLogout,
}: SidebarProps) {
  const permSummary = buildPermissionSummary(user.permissions);
  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'B';

  const navItemBase =
    'w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap cursor-pointer border';

  const content = (
    <aside
      aria-label="Arthur-Personal AI Assistant workspace navigation"
      className="w-[300px] shrink-0 h-full bg-[#111425] border-r border-white/8 flex flex-col p-4"
    >
      <div className="flex items-center justify-between gap-2 px-1 pb-5">
        <BeaconnLogo size="md" />
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-lg"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Workspace Actions */}
      <nav className="space-y-2 shrink-0 max-h-[40vh] overflow-y-auto">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className={`${navItemBase} ${
            activeTab === 'chat' && !activeThreadId
              ? 'bg-indigo-600/20 border-indigo-400/50 text-white'
              : 'bg-[#171B30]/75 hover:bg-[#1D223C] border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Plus className="w-4 h-4 text-indigo-300" />
            <span>New chat</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectTab('images');
            onCloseMobile();
          }}
          className={`${navItemBase} ${
            activeTab === 'images'
              ? 'bg-indigo-600/20 border-indigo-400/50 text-white'
              : 'bg-[#171B30]/75 hover:bg-[#1D223C] border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <ImageIcon className="w-4 h-4 text-indigo-300" />
            <span>Images</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectTab('translate');
            onCloseMobile();
          }}
          className={`${navItemBase} ${
            activeTab === 'translate'
              ? 'bg-indigo-600/20 border-indigo-400/50 text-white'
              : 'bg-[#171B30]/75 hover:bg-[#1D223C] border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Languages className="w-4 h-4 text-indigo-300" />
            <span>Live Translation</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectTab('maps');
            onCloseMobile();
          }}
          className={`${navItemBase} ${
            activeTab === 'maps'
              ? 'bg-indigo-600/20 border-indigo-400/50 text-white'
              : 'bg-[#171B30]/75 hover:bg-[#1D223C] border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Map className="w-4 h-4 text-sky-300" />
            <span>Maps</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectTab('game');
            onCloseMobile();
          }}
          className={`${navItemBase} ${
            activeTab === 'game'
              ? 'bg-indigo-600/20 border-indigo-400/50 text-white'
              : 'bg-[#171B30]/75 hover:bg-[#1D223C] border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Gamepad2 className="w-4 h-4 text-indigo-300" />
            <span>Game-Crystal Catcher</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectTab('docs');
            onCloseMobile();
          }}
          className={`${navItemBase} ${
            activeTab === 'docs'
              ? 'bg-indigo-600/20 border-indigo-400/50 text-white'
              : 'bg-[#171B30]/75 hover:bg-[#1D223C] border-white/10 text-slate-200'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-indigo-300" />
            <span>Analyze Docs &amp; Files</span>
          </span>
        </button>
      </nav>

      {/* Chats History Section */}
      <div className="mt-3 flex-1 min-h-[120px] flex flex-col bg-[#0D101E] border border-white/8 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200 tracking-wide">
            Chats
          </h2>
          <span className="text-sm font-mono tabular-nums text-slate-400">
            {threads.length}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/6">
          {threads.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-400 text-center">
              No saved chats yet. Start a conversation on the right.
            </p>
          ) : (
            threads.map((thread) => {
              const isSelected =
                activeTab === 'chat' && activeThreadId === thread.id;
              return (
                <div
                  key={thread.id}
                  className={`group flex items-center justify-between gap-2 px-4 py-3 ${
                    isSelected ? 'bg-indigo-600/15' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectThread(thread.id);
                      onCloseMobile();
                    }}
                    className={`flex-1 text-left text-[15px] leading-snug line-clamp-2 cursor-pointer ${
                      isSelected ? 'text-white font-medium' : 'text-slate-300'
                    }`}
                  >
                    {thread.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteThread(thread.id)}
                    aria-label={`Delete chat '${thread.title}'`}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-500 hover:text-red-400 transition-opacity shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* User Profile Footer & Discreet Response Logs */}
      <div className="mt-4 space-y-2">
        <div className="flex items-center justify-between gap-2.5 bg-[#171B30]/75 border border-white/10 rounded-xl p-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-indigo-600/30 border border-indigo-400/30 flex items-center justify-center text-xs font-semibold text-indigo-100 shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{user.name}</p>
              <p className="text-xs text-slate-400 truncate tabular-nums">
                {permSummary.grantedCount}/{permSummary.totalCount} permissions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title="Sign out"
            className="p-2 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectTab('logs');
              onCloseMobile();
            }}
            className={`min-w-0 flex-1 flex items-center justify-between px-3 py-2 rounded-xl text-xs font-mono tabular-nums transition-colors cursor-pointer border ${
              activeTab === 'logs'
                ? 'bg-indigo-600/20 border-indigo-400/40 text-indigo-200'
                : 'bg-[#0E1120] hover:bg-[#151930] border-white/6 text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 opacity-70" />
              <span>Response Logs</span>
            </span>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-white/6">{logCount}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenShortcuts();
              onCloseMobile();
            }}
            aria-label="Show keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="shrink-0 rounded-xl border border-white/8 bg-[#0E1120] p-2 text-slate-400 hover:bg-[#151930] hover:text-slate-200"
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
