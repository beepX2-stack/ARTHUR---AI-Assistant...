import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Camera,
  Compass,
  ImagePlus,
  Lightbulb,
  Loader2,
  Mic,
  PenLine,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import { BeaconnLogo } from './BeaconnLogo';
import type { AssistantProfile, ChatMessage, ChatThread } from '../types';

interface ChatWorkspaceProps {
  token: string;
  activeThread: ChatThread | null;
  assistantProfile: AssistantProfile;
  onThreadUpdated: (thread: ChatThread) => void;
  onOpenVoice: () => void;
}

interface PromptOption {
  id: string;
  title: string;
  prompt: string;
  autoSend: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

const PROMPT_OPTIONS: PromptOption[] = [
  {
    id: 'starter-1',
    title: 'Build my first app step by step',
    prompt: 'Build my first app step by step',
    autoSend: true,
    icon: Compass,
  },
  {
    id: 'starter-2',
    title: 'Partner script for my project',
    prompt: 'Partner script for my project',
    autoSend: true,
    icon: BookOpen,
  },
  {
    id: 'starter-3',
    title: "Find the subject that I'm best at",
    prompt: "Find the subject that I'm best at",
    autoSend: true,
    icon: UserCheck,
  },
  {
    id: 'template-explain',
    title: 'Explain a topic with an analogy',
    prompt:
      'Explain [topic/concept] in simple, everyday language as if I am a beginner, using a practical analogy to make it clear.',
    autoSend: false,
    icon: Lightbulb,
  },
  {
    id: 'template-schedule',
    title: 'Create a 4-week study schedule',
    prompt:
      'Create a 4-week step-by-step study schedule to master [skill/topic]. Assume I have 1 hour a day, and include free resources or practice ideas for each week.',
    autoSend: false,
    icon: CalendarClock,
  },
  {
    id: 'template-rewrite',
    title: 'Rewrite draft professionally',
    prompt:
      'Rewrite this draft to be more professional, concise, and persuasive. Eliminate corporate jargon and keep the tone clear and engaging: [Insert your draft]',
    autoSend: false,
    icon: PenLine,
  },
];

function MessageContent({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
      {lines.map((line, i) => {
        const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={i} className="min-h-[1em]">
            {parts.map((part, idx) => {
              if (part.startsWith('**') && part.endsWith('**')) {
                return (
                  <strong key={idx} className="font-semibold text-white">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              if (part.startsWith('`') && part.endsWith('`')) {
                return (
                  <code
                    key={idx}
                    className="font-mono text-[13px] bg-white/10 px-1.5 py-0.5 rounded text-indigo-200"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={idx}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export function ChatWorkspace({
  token,
  activeThread,
  assistantProfile,
  onThreadUpdated,
  onOpenVoice,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingUserMsg, setStreamingUserMsg] = useState<ChatMessage | null>(null);
  const [streamingReply, setStreamingReply] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedRetryPayload, setFailedRetryPayload] = useState<{
    prompt: string;
    attachment: {
      base64: string;
      mimeType: string;
      previewUrl: string;
    } | null;
  } | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [templatesMenuOpen, setTemplatesMenuOpen] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [dictatingMsgId, setDictatingMsgId] = useState<string | null>(null);
  const [dictationLoadingId, setDictationLoadingId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const dictationAudioRef = useRef<HTMLAudioElement | null>(null);

  const messages = activeThread?.messages ?? [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingReply, streamingUserMsg]);

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (dictationAudioRef.current) {
        dictationAudioRef.current.pause();
      }
    };
  }, []);

  const stopDictation = () => {
    if (dictationAudioRef.current) {
      dictationAudioRef.current.pause();
      dictationAudioRef.current = null;
    }
    setDictatingMsgId(null);
    setDictationLoadingId(null);
  };

  const toggleDictateMessage = async (msg: ChatMessage) => {
    if (dictatingMsgId === msg.id || dictationLoadingId === msg.id) {
      stopDictation();
      return;
    }
    stopDictation();
    setDictationLoadingId(msg.id);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: msg.content }),
      });
      const data = await res.json();
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Could not synthesize voice dictation.');
      }

      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      dictationAudioRef.current = audio;
      setDictationLoadingId(null);
      setDictatingMsgId(msg.id);
      audio.onended = () => {
        if (dictationAudioRef.current === audio) {
          dictationAudioRef.current = null;
          setDictatingMsgId(null);
        }
      };
      audio.onerror = () => {
        if (dictationAudioRef.current === audio) {
          dictationAudioRef.current = null;
          setDictatingMsgId(null);
        }
      };
      await audio.play();
    } catch (err) {
      setDictationLoadingId(null);
      setDictatingMsgId(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to dictate message audio.'
      );
    }
  };

  const openCameraModal = async () => {
    setAttachMenuOpen(false);
    setCameraError(null);
    setCameraModalOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setCameraError('Camera access was declined or unavailable on this device.');
    }
  };

  const closeCameraModal = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setCameraModalOpen(false);
  };

  const snapCameraFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] || '';
    setAttachedImage({
      base64,
      mimeType: 'image/jpeg',
      previewUrl: dataUrl,
    });
    closeCameraModal();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      setAttachedImage({
        base64,
        mimeType: file.type || 'image/jpeg',
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
    setAttachMenuOpen(false);
  };

  const applyTemplateToInput = (templatePrompt: string) => {
    setTemplatesMenuOpen(false);
    setInput(templatePrompt);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const bracketStart = templatePrompt.indexOf('[');
      const bracketEnd = templatePrompt.indexOf(']');
      if (bracketStart !== -1 && bracketEnd > bracketStart) {
        el.setSelectionRange(bracketStart, bracketEnd + 1);
      }
    });
  };

  const sendMessage = async (
    promptText: string,
    overrideAttachment?: {
      base64: string;
      mimeType: string;
      previewUrl: string;
    } | null
  ) => {
    const trimmed = promptText.trim();
    if (!trimmed || isStreaming) return;

    const activeAttachment =
      overrideAttachment !== undefined ? overrideAttachment : attachedImage;

    setErrorMsg(null);
    setFailedRetryPayload(null);
    setInput('');
    setIsStreaming(true);
    setStreamingReply('');

    const optimisticUser: ChatMessage = {
      id: `temp-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      imageDataUrl: activeAttachment?.previewUrl,
      createdAt: new Date().toISOString(),
    };
    setStreamingUserMsg(optimisticUser);

    const payload = {
      threadId: activeThread?.id,
      message: trimmed,
      imageBase64: activeAttachment?.base64,
      imageMimeType: activeAttachment?.mimeType,
      assistantProfile,
    };
    setAttachedImage(null);

    try {
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          errData.error || 'Failed to reach Arthur-Personal AI Assistant.'
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';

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
            const parsed = JSON.parse(jsonText);
            if (currentEvent === 'chunk' && typeof parsed.text === 'string') {
              setStreamingReply((prev) => prev + parsed.text);
            } else if (currentEvent === 'done' && parsed.thread) {
              onThreadUpdated(parsed.thread);
            } else if (currentEvent === 'error') {
              throw new Error(parsed.error || 'AI stream error.');
            }
          }
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not complete your request.'
      );
      setFailedRetryPayload({ prompt: trimmed, attachment: activeAttachment ?? null });
    } finally {
      setIsStreaming(false);
      setStreamingUserMsg(null);
      setStreamingReply('');
    }
  };

  const handleOptionClick = (option: PromptOption) => {
    if (option.autoSend) {
      sendMessage(option.prompt);
    } else {
      applyTemplateToInput(option.prompt);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const showEmptyState = messages.length === 0 && !streamingUserMsg;

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full relative">
      {/* Scrollable Conversation Area */}
      <div className="flex-1 overflow-x-hidden overflow-y-auto px-4 sm:px-8 py-6">
        {showEmptyState ? (
          <div className="welcome-stage min-h-full max-w-5xl mx-auto flex flex-col items-center justify-center gap-7 sm:gap-8 py-8 relative isolate">
            <div className="welcome-backdrop" aria-hidden="true">
              <div className="welcome-grid" />
              <div className="welcome-nebula welcome-nebula-one" />
              <div className="welcome-nebula welcome-nebula-two" />
              <span className="welcome-star welcome-star-one" />
              <span className="welcome-star welcome-star-two" />
              <span className="welcome-star welcome-star-three" />
              <span className="welcome-star welcome-star-four" />
            </div>

            <div className="relative z-10 flex flex-col items-center text-center">
              <div className="welcome-emblem-shell mb-5" role="img" aria-label="Arthur-Personal AI Assistant logo">
                <div className="welcome-orbit welcome-orbit-one">
                  <span className="welcome-orbit-node" />
                </div>
                <div className="welcome-orbit welcome-orbit-two">
                  <span className="welcome-orbit-node" />
                </div>
                <div className="welcome-emblem-core">
                  <div className="welcome-emblem-glow" />
                  <div className="welcome-emblem-logo">
                    <BeaconnLogo size="lg" showWordmark={false} />
                  </div>
                </div>
              </div>
              <p className="welcome-eyebrow mb-2">YOUR IDEAS, IN MOTION</p>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                Where should we start?
              </h1>
              <p className="mt-2.5 text-sm text-slate-400 max-w-md mx-auto">
                Ask, create, explore — your personal AI is ready to help.
              </p>
            </div>

            <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {PROMPT_OPTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOptionClick(item)}
                    className="welcome-prompt-card flex flex-col items-start gap-2 text-left px-4 py-3.5 bg-[#13172B]/85 hover:bg-[#191F3A] border border-white/10 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 text-sm font-medium text-white">
                      <Icon className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="leading-snug">{item.title}</span>
                    </div>
                    {!item.autoSend && (
                      <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                        {item.prompt}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-w-4xl mx-auto space-y-6 pb-4">
            {messages.map((msg) => {
              const isPlaying = dictatingMsgId === msg.id;
              const isLoadingVoice = dictationLoadingId === msg.id;
              return (
                <div
                  key={msg.id}
                  className={`flex animate-fade-slide-up ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 ${
                      msg.role === 'user'
                        ? 'bg-indigo-600/25 border border-indigo-400/30 text-white'
                        : 'bg-[#13172B] border border-white/8 text-slate-100'
                    }`}
                  >
                    {msg.imageDataUrl && (
                      <img
                        src={msg.imageDataUrl}
                        alt="Attached user visual context"
                        referrerPolicy="no-referrer"
                        className="max-h-56 rounded-xl mb-3 border border-white/10 object-cover"
                      />
                    )}
                    <MessageContent content={msg.content} />
                    {msg.role === 'assistant' && (
                      <div className="mt-2.5 pt-2 border-t border-white/6 flex items-center justify-between gap-3 text-[11px] font-mono tabular-nums text-slate-400">
                        <div className="flex items-center gap-2">
                          <span>{msg.model || 'gemini-4-hydrogen'}</span>
                          {msg.latencyMs !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{msg.latencyMs}ms</span>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleDictateMessage(msg)}
                          aria-label={isPlaying ? 'Stop dictation' : 'Dictate answer aloud'}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-sans text-xs transition-colors cursor-pointer ${
                            isPlaying
                              ? 'bg-red-500/20 text-red-200 border border-red-500/30'
                              : 'bg-white/5 hover:bg-white/10 text-slate-300'
                          }`}
                        >
                          {isLoadingVoice ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Loading voice...</span>
                            </>
                          ) : isPlaying ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {streamingUserMsg && (
              <div className="flex justify-end animate-fade-slide-up">
                <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 bg-indigo-600/25 border border-indigo-400/30 text-white">
                  {streamingUserMsg.imageDataUrl && (
                    <img
                      src={streamingUserMsg.imageDataUrl}
                      alt="Attached user visual context"
                      referrerPolicy="no-referrer"
                      className="max-h-56 rounded-xl mb-3 border border-white/10 object-cover"
                    />
                  )}
                  <MessageContent content={streamingUserMsg.content} />
                </div>
              </div>
            )}

            {isStreaming && (
              <div className="flex justify-start animate-fade-slide-up">
                <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 bg-[#13172B] border border-white/8 text-slate-100">
                  {streamingReply ? (
                    <MessageContent content={streamingReply} />
                  ) : (
                    <div className="flex items-center gap-2.5 text-sm text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                      <span>Arthur-Personal AI Assistant is thinking...</span>
                    </div>
                  )}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Full-Width Chat Bar */}
      <div className="w-full px-4 sm:px-8 pb-5 pt-2 shrink-0">
        {errorMsg && (
          <div
            role="alert"
            className="mb-2.5 flex items-center justify-between gap-3 text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-xl px-4 py-2"
          >
            <span>{errorMsg}</span>
            {failedRetryPayload && (
              <button
                type="button"
                onClick={() =>
                  sendMessage(failedRetryPayload.prompt, failedRetryPayload.attachment)
                }
                disabled={isStreaming}
                className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-100 font-medium transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {attachedImage && (
          <div className="mb-2.5 inline-flex items-center gap-2.5 bg-[#13172B] border border-white/12 rounded-xl p-2">
            <img
              src={attachedImage.previewUrl}
              alt="Pending upload preview"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-lg object-cover"
            />
            <span className="text-xs text-slate-300">Image attached</span>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="Remove attached image"
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <form
          onSubmit={handleFormSubmit}
          className="relative w-full flex items-end gap-2 bg-[#14182D] border border-indigo-500/40 focus-within:border-indigo-400 rounded-2xl px-3 py-2.5 shadow-xl transition-all animate-chat-bar-glow"
        >
          {/* Plus attachment menu */}
          <div className="relative shrink-0 flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setAttachMenuOpen((prev) => !prev);
                setTemplatesMenuOpen(false);
              }}
              aria-label="Attach image or camera snapshot"
              aria-expanded={attachMenuOpen}
              className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setTemplatesMenuOpen((prev) => !prev);
                setAttachMenuOpen(false);
              }}
              aria-label="Prompt templates"
              aria-expanded={templatesMenuOpen}
              title="Prompt Templates"
              className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-indigo-300" />
            </button>

            {attachMenuOpen && (
              <div className="absolute bottom-12 left-0 w-48 bg-[#171C34] border border-white/12 rounded-xl p-1.5 shadow-xl z-20">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/8 rounded-lg cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-indigo-400" />
                  <span>Upload Image</span>
                </button>
                <button
                  type="button"
                  onClick={openCameraModal}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/8 rounded-lg cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-indigo-400" />
                  <span>Camera Snapshot</span>
                </button>
              </div>
            )}

            {templatesMenuOpen && (
              <div className="absolute bottom-12 left-0 w-80 bg-[#171C34] border border-white/12 rounded-xl p-2 shadow-xl z-20 space-y-1">
                <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Prompt Templates
                </p>
                {PROMPT_OPTIONS.filter((o) => !o.autoSend).map((tpl) => {
                  const Icon = tpl.icon;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplateToInput(tpl.prompt)}
                      className="w-full flex items-start gap-2.5 px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-white/8 rounded-lg cursor-pointer"
                    >
                      <Icon className="w-4 h-4 text-indigo-400 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-medium text-white">{tpl.title}</p>
                        <p className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">
                          {tpl.prompt}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {/* Full-width input field */}
          <label htmlFor="beaconn-chat-input" className="sr-only">
            Message Arthur-Personal AI Assistant
          </label>
          <textarea
            ref={textareaRef}
            id="beaconn-chat-input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message Arthur-Personal AI Assistant..."
            className="flex-1 min-w-0 w-full bg-transparent text-[15px] text-white placeholder:text-slate-400 placeholder:whitespace-nowrap placeholder:overflow-hidden placeholder:text-ellipsis resize-none py-2 px-1 focus:outline-none max-h-36"
          />

          {/* Voice Companion Modal Toggle */}
          <button
            type="button"
            onClick={onOpenVoice}
            aria-label="Open voice assistant"
            title="Voice Companion"
            className="w-10 h-10 flex items-center justify-center rounded-xl transition-colors shrink-0 cursor-pointer text-slate-300 hover:text-white hover:bg-white/8"
          >
            <Mic className="w-5 h-5" />
          </button>

          {/* Send Button */}
          <button
            type="submit"
            disabled={!input.trim() || isStreaming}
            aria-label="Send message"
            className="h-10 px-4 flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-medium transition-colors shrink-0 cursor-pointer"
          >
            {isStreaming ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>

      {/* Camera Snapshot Modal */}
      {cameraModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Capture camera snapshot"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#121526] border border-white/12 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-white">Camera Snapshot</h2>
              <button
                type="button"
                onClick={closeCameraModal}
                aria-label="Close camera modal"
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {cameraError ? (
              <p className="text-sm text-amber-300 py-6 text-center">{cameraError}</p>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full aspect-video bg-black rounded-xl object-cover border border-white/10"
              />
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeCameraModal}
                className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              {!cameraError && (
                <button
                  type="button"
                  onClick={snapCameraFrame}
                  className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg cursor-pointer"
                >
                  Capture Frame
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
