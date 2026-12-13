/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Menu, Mic, X } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { BeaconnLogo } from './components/BeaconnLogo';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ImageGenerationView } from './components/ImageGenerationView';
import { LiveTranslationView } from './components/LiveTranslationView';
import { PermissionsOnboarding } from './components/PermissionsOnboarding';
import { ResponseLogsView } from './components/ResponseLogsView';
import { Sidebar } from './components/Sidebar';
import { DeepResearchView } from './components/DeepResearchView';
import { GameArcadeView } from './components/GameArcadeView';
import { DocAnalyzerView } from './components/DocAnalyzerView';
import { VoiceAssistantBar } from './components/VoiceAssistantBar';
import { MapsView } from './components/MapsView';
import type {
  AssistantAction,
  AssistantActionResult,
  AssistantProfile,
  ChatThread,
  ImageAspectRatio,
  ResponseLogEntry,
  UserProfile,
  WorkspaceTab,
} from './types';
import {
  IMAGE_STYLE_PRESETS,
  buildEngineeredImagePrompt,
  TRANSLATION_LANGUAGES,
} from './utils/beaconnLogic';
import {
  normalizeAssistantProfile,
  readAssistantProfile,
  ASSISTANT_PROFILE_STORAGE_KEY,
} from './utils/assistantProfile';

type ResearchLaunchRequest = Extract<AssistantAction, { action: 'start_research' }> & {
  interactionId: string;
};
type TranslationResult = {
  id: string;
  sourceText: string;
  translatedText: string;
  targetLang: string;
  detectedLanguage: string | null;
};

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('chat');
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [logs, setLogs] = useState<ResponseLogEntry[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [assistantProfile, setAssistantProfile] =
    useState<AssistantProfile>(readAssistantProfile);
  const [researchLaunch, setResearchLaunch] = useState<ResearchLaunchRequest | null>(null);
  const [imageRefreshKey, setImageRefreshKey] = useState(0);
  const [gameStartKey, setGameStartKey] = useState(0);
  const [translationResult, setTranslationResult] = useState<TranslationResult | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        ASSISTANT_PROFILE_STORAGE_KEY,
        JSON.stringify(assistantProfile)
      );
    } catch (error) {
      console.error('Unable to persist the assistant profile.', error);
    }
  }, [assistantProfile]);
  // Load chats and logs when authenticated and onboarding is complete
  useEffect(() => {
    if (!token || !user?.permissions.completedAt) return;

    let active = true;
    const headers = { Authorization: `Bearer ${token}` };

    fetch('/api/chats', { headers })
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data.threads)) {
          setThreads(data.threads);
        }
      })
      .catch(() => {});

    fetch('/api/logs', { headers })
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data.logs)) {
          setLogs(data.logs);
        }
      })
      .catch(() => {});

    // Connect real-time SSE response log stream using Bearer auth header
    const abortCtrl = new AbortController();
    (async () => {
      try {
        const res = await fetch('/api/logs/stream', {
          headers,
          signal: abortCtrl.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop() ?? '';
          for (const block of parts) {
            const dataLine = block
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const entry = JSON.parse(
                dataLine.slice('data:'.length).trim()
              ) as ResponseLogEntry;
              if (active) {
                setLogs((prev) => {
                  if (prev.some((x) => x.id === entry.id)) return prev;
                  return [entry, ...prev].slice(0, 250);
                });
              }
            } catch {
              // ignore malformed keepalive
            }
          }
        }
      } catch {
        // stream closed on unmount/logout
      }
    })();

    return () => {
      active = false;
      abortCtrl.abort();
    };
  }, [token, user?.permissions.completedAt]);

  useEffect(() => {
    if (!token || !user?.permissions.completedAt) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditing =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input, textarea, select, [contenteditable="true"]') !== null);

      if (event.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          event.preventDefault();
        } else if (voiceOpen) {
          setVoiceOpen(false);
          event.preventDefault();
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
          event.preventDefault();
        }
        return;
      }

      if (isEditing || event.repeat) return;
      if (event.key === '?') {
        setShortcutsOpen(true);
        event.preventDefault();
        return;
      }

      if (!(event.ctrlKey || event.metaKey) || !event.altKey) return;

      switch (event.key.toLowerCase()) {
        case 'n':
          setActiveTab('chat');
          setActiveThreadId(null);
          event.preventDefault();
          break;
        case 'v':
          setVoiceOpen((open) => !open);
          event.preventDefault();
          break;
        case 'm':
          setActiveTab('maps');
          event.preventDefault();
          break;
        case 'l':
          setActiveTab('logs');
          event.preventDefault();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    mobileMenuOpen,
    shortcutsOpen,
    token,
    user?.permissions.completedAt,
    voiceOpen,
  ]);

  const handleAuthenticated = useCallback(
    (nextUser: UserProfile, nextToken: string) => {
      setUser(nextUser);
      setToken(nextToken);
    },
    []
  );

  const handleLogout = useCallback(async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setThreads([]);
    setActiveThreadId(null);
    setLogs([]);
    setActiveTab('chat');
    setVoiceOpen(false);
    setShortcutsOpen(false);
  }, [token]);

  const handleThreadUpdated = useCallback((updated: ChatThread) => {
    setThreads((prev) => {
      const exists = prev.some((t) => t.id === updated.id);
      if (exists) {
        return [updated, ...prev.filter((t) => t.id !== updated.id)];
      }
      return [updated, ...prev];
    });
    setActiveThreadId(updated.id);
  }, []);

  const handleProfileChange = useCallback((profile: AssistantProfile) => {
    setAssistantProfile(normalizeAssistantProfile(profile));
  }, []);

  const runAssistantChat = useCallback(
    async (prompt: string): Promise<AssistantActionResult> => {
      if (!token) return { success: false, message: 'Please sign in first.' };
      setActiveTab('chat');
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          threadId: activeThreadId ?? undefined,
          message: prompt,
          assistantProfile,
        }),
      });
      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not send the message to chat.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';
      let updatedThread: ChatThread | null = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith('event:')) {
            currentEvent = line.slice('event:'.length).trim();
          } else if (line.startsWith('data:')) {
            const jsonText = line.slice('data:'.length).trim();
            if (!jsonText) continue;
            const data = JSON.parse(jsonText) as {
              thread?: ChatThread;
              error?: string;
            };
            if (currentEvent === 'done' && data.thread) {
              updatedThread = data.thread;
            } else if (currentEvent === 'error') {
              throw new Error(data.error || 'Chat request failed.');
            }
          }
        }
      }
      if (!updatedThread) throw new Error('Chat completed without returning its thread.');
      handleThreadUpdated(updatedThread);
      return { success: true, message: `Sent your message to ${assistantProfile.name} in chat.` };
    },
    [activeThreadId, assistantProfile, handleThreadUpdated, token]
  );

  const handleAssistantAction = useCallback(
    async (action: AssistantAction): Promise<AssistantActionResult> => {
      if (!token) return { success: false, message: 'Please sign in first.' };

      switch (action.action) {
        case 'navigate':
          setActiveTab(action.destination);
          return { success: true, message: `Opened ${action.destination}.` };
        case 'new_chat':
          setActiveTab('chat');
          setActiveThreadId(null);
          return { success: true, message: 'Started a new chat.' };
        case 'send_chat_message':
          return runAssistantChat(action.prompt);
        case 'start_research': {
          const response = await fetch('/api/research', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              topic: action.topic,
              focusNotes: action.focusNotes ?? '',
              formatPreset: action.formatPreset ?? 'comprehensive',
              depthPreset: action.depthPreset ?? assistantProfile.reasoningDepth,
              assistantProfile,
            }),
          });
          const data = (await response.json()) as {
            interactionId?: string;
            error?: string;
          };
          if (!response.ok || !data.interactionId) {
            throw new Error(data.error || 'Unable to start Extensive Research.');
          }
          setResearchLaunch({ ...action, interactionId: data.interactionId });
          setActiveTab('research');
          return { success: true, message: `Started Extensive Research on “${action.topic}”.` };
        }
        case 'generate_image': {
          const aspectRatio: ImageAspectRatio = '1:1';
          const engineered = buildEngineeredImagePrompt({
            prompt: action.prompt,
            style: IMAGE_STYLE_PRESETS[0].name,
            aspectRatio,
            resolutionTier: '1536px',
          });
          const response = await fetch('/api/images/generate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              prompt: action.prompt,
              engineeredPrompt: engineered.engineeredPrompt,
              style: engineered.styleName,
              styleDescriptor: engineered.styleDescriptor,
              aspectRatio,
              resolution: engineered.resolution,
            }),
          });
          const data = (await response.json()) as { image?: unknown; error?: string };
          if (!response.ok || !data.image) {
            throw new Error(data.error || 'Image generation did not return an image.');
          }
          setActiveTab('images');
          setImageRefreshKey((key) => key + 1);
          return { success: true, message: 'Finished generating your image.' };
        }
        case 'translate_text': {
          const language = TRANSLATION_LANGUAGES.find(
            (item) =>
              item.code.toLowerCase() === action.targetLanguage.toLowerCase() ||
              item.label.toLowerCase() === action.targetLanguage.toLowerCase()
          );
          if (!language) {
            return {
              success: false,
              message: `I don't recognize “${action.targetLanguage}” as a supported translation language.`,
            };
          }
          const response = await fetch('/api/translate/text', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              text: action.text,
              sourceLang: 'auto',
              targetLang: language.code,
            }),
          });
          const data = (await response.json()) as {
            translatedText?: string;
            detectedLanguage?: string;
            error?: string;
          };
          if (!response.ok || typeof data.translatedText !== 'string') {
            throw new Error(data.error || 'Translation failed.');
          }
          setTranslationResult({
            id: action.callId,
            sourceText: action.text,
            translatedText: data.translatedText,
            targetLang: language.code,
            detectedLanguage: data.detectedLanguage ?? null,
          });
          setActiveTab('translate');
          return { success: true, message: `Translated the text to ${language.label}.` };
        }
        case 'open_documents':
          setActiveTab('docs');
          return {
            success: true,
            message: 'Opened Documents. Select a file to analyze it.',
          };
        case 'start_game':
          setActiveTab('game');
          setGameStartKey((key) => key + 1);
          return { success: true, message: 'Started Crystal Catcher.' };
        case 'open_logs':
          setActiveTab('logs');
          return { success: true, message: 'Opened response logs.' };
        case 'switch_chat': {
          const matches = threads.filter(
            (thread) => thread.title.trim().toLowerCase() === action.title.trim().toLowerCase()
          );
          if (matches.length !== 1) {
            return {
              success: false,
              message:
                matches.length > 1
                  ? `There is more than one chat titled “${action.title}”.`
                  : `I couldn't find a chat titled “${action.title}”.`,
            };
          }
          setActiveTab('chat');
          setActiveThreadId(matches[0].id);
          return { success: true, message: `Opened chat “${matches[0].title}”.` };
        }
        case 'delete_chat': {
          const matches = threads.filter(
            (thread) => thread.title.trim().toLowerCase() === action.title.trim().toLowerCase()
          );
          if (matches.length !== 1) {
            return {
              success: false,
              message:
                matches.length > 1
                  ? `There is more than one chat titled “${action.title}”.`
                  : `I couldn't find a chat titled “${action.title}”.`,
            };
          }
          const response = await fetch(`/api/chats/${encodeURIComponent(matches[0].id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = (await response.json()) as { error?: string };
          if (!response.ok) throw new Error(data.error || 'Unable to delete that chat.');
          setThreads((current) => current.filter((thread) => thread.id !== matches[0].id));
          if (activeThreadId === matches[0].id) setActiveThreadId(null);
          return { success: true, message: `Deleted chat “${matches[0].title}”.` };
        }
      }
      return { success: false, message: 'This app action is not supported.' };
    },
    [activeThreadId, assistantProfile, runAssistantChat, threads, token]
  );

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      if (!token) return;
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
      }
      await fetch(`/api/chats/${threadId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    },
    [token, activeThreadId]
  );

  if (!token || !user) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
      </>
    );
  }

  if (!user.permissions.completedAt) {
    return (
      <>
        <PermissionsOnboarding
          user={user}
          token={token}
          onComplete={(updatedUser) => setUser(updatedUser)}
        />
      </>
    );
  }

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;

  return (
    <div className="workspace-screen-enter h-screen w-full bg-[#0B0D18] text-slate-100 flex flex-col overflow-hidden">
      <div className="workspace-content-enter flex-1 min-h-0 flex relative overflow-hidden">
        {/* Ambient radial workspace glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_70%_30%,rgba(99,102,241,0.11),transparent_55%)]"
        />

        <Sidebar
          user={user}
          threads={threads}
          activeThreadId={activeThreadId}
          activeTab={activeTab}
          logCount={logs.length}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onSelectTab={(tab) => setActiveTab(tab)}
          onNewChat={() => {
            setActiveTab('chat');
            setActiveThreadId(null);
          }}
          onSelectThread={(id) => {
            setActiveTab('chat');
            setActiveThreadId(id);
          }}
          onDeleteThread={handleDeleteThread}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onLogout={handleLogout}
        />

        <div className="relative z-10 flex-1 flex flex-col min-w-0 min-h-0">
          {/* Mobile Header Bar */}
          <div className="workspace-header-enter lg:hidden flex items-center justify-between px-4 py-3 border-b border-white/8 bg-[#111425]/90 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="p-2 text-slate-300 hover:text-white rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BeaconnLogo size="sm" />
            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              aria-label="Open voice companion"
              className="rounded-lg p-2 text-sky-200 hover:bg-sky-300/10"
            >
              <Mic className="h-5 w-5" />
            </button>
          </div>

          {activeTab === 'chat' && (
            <ChatWorkspace
              token={token}
              activeThread={activeThread}
              assistantProfile={assistantProfile}
              onThreadUpdated={handleThreadUpdated}
              onOpenVoice={() => setVoiceOpen(true)}
            />
          )}

          {activeTab === 'translate' && (
            <LiveTranslationView token={token} assistantResult={translationResult} />
          )}

          {activeTab === 'maps' && <MapsView />}

          {activeTab === 'images' && (
            <ImageGenerationView token={token} refreshKey={imageRefreshKey} />
          )}

          {activeTab === 'research' && (
            <DeepResearchView
              token={token}
              profile={assistantProfile}
              launchRequest={researchLaunch}
            />
          )}

          {activeTab === 'game' && (
            <GameArcadeView token={token} assistantStartKey={gameStartKey} />
          )}

          {activeTab === 'docs' && <DocAnalyzerView token={token} />}

          {activeTab === 'logs' && <ResponseLogsView logs={logs} />}
        </div>
      </div>
      <VoiceAssistantBar
        token={token}
        isOpen={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        profile={assistantProfile}
        chatTitles={threads.map((thread) => thread.title)}
        onProfileChange={handleProfileChange}
        onAppAction={handleAssistantAction}
      />
      {shortcutsOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="keyboard-shortcuts-title"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101526] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4">
              <h2
                id="keyboard-shortcuts-title"
                className="text-lg font-semibold text-white"
              >
                Keyboard shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close keyboard shortcuts"
                className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Press ? anytime to open this list. Shortcuts are ignored while typing.
            </p>
            <dl className="mt-5 space-y-3">
              {[
                ['Ctrl/⌘ + Alt + N', 'Start a new chat'],
                ['Ctrl/⌘ + Alt + V', 'Open or close Voice Companion'],
                ['Ctrl/⌘ + Alt + M', 'Open Maps'],
                ['Ctrl/⌘ + Alt + L', 'Open Response Logs'],
                ['Esc', 'Close the topmost dialog or menu'],
              ].map(([shortcut, description]) => (
                <div
                  key={shortcut}
                  className="flex items-center justify-between gap-4 border-b border-white/6 pb-3 last:border-0 last:pb-0"
                >
                  <dt className="text-sm text-slate-300">{description}</dt>
                  <dd className="whitespace-nowrap rounded-lg border border-white/10 bg-[#0B0D18] px-2.5 py-1.5 font-mono text-xs text-sky-200">
                    {shortcut}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}
