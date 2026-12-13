import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  MessageSquareText,
  Mic,
  MicOff,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { BeaconnLogo } from './BeaconnLogo';
import {
  appendOrMergeVoiceTurn,
  formatTimestampTime,
  formatVoiceTranscriptText,
  type VoiceTranscriptTurn,
} from '../utils/beaconnLogic';
import type {
  AssistantAction,
  AssistantActionResult,
  AssistantProfile,
  VoiceCompanionState,
} from '../types';
import {
  describeAssistantAction,
  normalizeAssistantProfile,
  parseAssistantAction,
  requiresActionConfirmation,
} from '../utils/assistantProfile';

interface VoiceAssistantModalProps {
  token: string;
  isOpen: boolean;
  onClose: () => void;
  profile: AssistantProfile;
  chatTitles: string[];
  onProfileChange: (profile: AssistantProfile) => void;
  onAppAction: (action: AssistantAction) => Promise<AssistantActionResult>;
}

const WAVE_BARS = [
  { delay: '0ms', idleHeight: 16, activeHeight: 36 },
  { delay: '140ms', idleHeight: 24, activeHeight: 54 },
  { delay: '260ms', idleHeight: 32, activeHeight: 72 },
  { delay: '90ms', idleHeight: 40, activeHeight: 84 },
  { delay: '210ms', idleHeight: 32, activeHeight: 68 },
  { delay: '110ms', idleHeight: 24, activeHeight: 50 },
  { delay: '290ms', idleHeight: 16, activeHeight: 34 },
] as const;

const ACCENT_COLORS: Record<AssistantProfile['accent'], string> = {
  cyan: '#38bdf8',
  indigo: '#818cf8',
  violet: '#a78bfa',
  emerald: '#34d399',
};

function pcm16ToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function VoiceAssistantBar({
  token,
  isOpen,
  onClose,
  profile,
  chatTitles,
  onProfileChange,
  onAppAction,
}: VoiceAssistantModalProps) {
  const [voiceState, setVoiceState] = useState<VoiceCompanionState>('idle');
  const [liveConnected, setLiveConnected] = useState(false);
  const [turns, setTurns] = useState<VoiceTranscriptTurn[]>([]);
  const [voiceInput, setVoiceInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [profileDraft, setProfileDraft] = useState<AssistantProfile>(profile);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<AssistantAction | null>(null);
  const [pendingConfirmationIsLive, setPendingConfirmationIsLive] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeSourceNodesRef = useRef<AudioBufferSourceNode[]>([]);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);

  const scrollToLatest = useCallback((smooth = true) => {
    const el = transcriptScrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
  }, []);

  useEffect(() => {
    if (!showTranscript || turns.length === 0) return;
    if (isNearBottomRef.current) {
      scrollToLatest(true);
    } else {
      setShowJumpToLatest(true);
    }
  }, [turns, showTranscript, scrollToLatest]);

  const handleTranscriptScroll = () => {
    const el = transcriptScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 64;
    isNearBottomRef.current = nearBottom;
    const hasOverflow = el.scrollHeight > el.clientHeight + 20;
    setShowJumpToLatest(!nearBottom && hasOverflow);
  };

  const stopAudioPlayback = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    for (const src of activeSourceNodesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourceNodesRef.current = [];
    nextStartTimeRef.current = 0;
    setVoiceState((prev) =>
      prev === 'speaking' ? (liveConnected ? 'listening' : 'idle') : prev
    );
  }, [liveConnected]);

  const stopLiveSession = useCallback(() => {
    stopAudioPlayback();
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    try {
      inputCtxRef.current?.close();
    } catch {
      // ignore
    }
    inputCtxRef.current = null;

    try {
      outputCtxRef.current?.close();
    } catch {
      // ignore
    }
    outputCtxRef.current = null;

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    nextStartTimeRef.current = 0;
    setLiveConnected(false);
    setVoiceState('idle');
  }, [stopAudioPlayback]);

  useEffect(() => {
    if (!isOpen) {
      stopLiveSession();
    }
    return () => {
      stopLiveSession();
    };
  }, [isOpen, stopLiveSession]);

  const schedulePcmPlayback = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const raw = atob(base64Pcm);
    const len = raw.length / 2;
    const floatBuf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const lo = raw.charCodeAt(i * 2);
      const hi = raw.charCodeAt(i * 2 + 1);
      let sample = (hi << 8) | lo;
      if (sample >= 0x8000) sample -= 0x10000;
      floatBuf[i] = sample / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, len, 24000);
    audioBuffer.copyToChannel(floatBuf, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);
    activeSourceNodesRef.current.push(src);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;
    setVoiceState('speaking');

    src.onended = () => {
      activeSourceNodesRef.current = activeSourceNodesRef.current.filter(
        (s) => s !== src
      );
      if (ctx.currentTime >= nextStartTimeRef.current - 0.05) {
        setVoiceState((prev) => (prev === 'speaking' ? 'listening' : prev));
      }
    };
  }, []);

  const startLiveSession = async () => {
    setErrorMsg(null);
    setVoiceState('processing');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/voice`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            token,
            assistantProfile: profile,
            chatTitles: chatTitles.slice(0, 20),
          })
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          audio?: string;
          text?: string;
          error?: string;
          callId?: string;
          name?: string;
          args?: unknown;
        };

        if (msg.type === 'ready') {
          setLiveConnected(true);
          setVoiceState('listening');

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;
          source.connect(processor);
          processor.connect(inputCtx.destination);
          processor.onaudioprocess = (e) => {
            if (ws.readyState === WebSocket.OPEN) {
              const b64 = pcm16ToBase64(e.inputBuffer.getChannelData(0));
              ws.send(JSON.stringify({ type: 'audio', audio: b64 }));
            }
          };
        } else if (msg.type === 'audio' && msg.audio) {
          schedulePcmPlayback(msg.audio);
        } else if (msg.type === 'inputTranscript' && msg.text) {
          const t = msg.text;
          setTurns((prev) =>
            appendOrMergeVoiceTurn(prev, 'user', t, {
              mergeWithLast: true,
            })
          );
        } else if (msg.type === 'outputTranscript' && msg.text) {
          const t = msg.text;
          setTurns((prev) =>
            appendOrMergeVoiceTurn(prev, 'assistant', t, {
              mergeWithLast: true,
            })
          );
        } else if (msg.type === 'interrupted') {
          nextStartTimeRef.current = 0;
          setVoiceState('listening');
        } else if (msg.type === 'turnComplete') {
          setVoiceState((prev) =>
            prev === 'speaking' ? 'speaking' : 'listening'
          );
        } else if (msg.type === 'error') {
          setErrorMsg(msg.error || 'Voice connection error.');
          stopLiveSession();
        } else if (msg.type === 'appAction') {
          const action = parseAssistantAction(
            msg.callId || crypto.randomUUID(),
            msg.name || '',
            msg.args
          );
          if (!action) {
            ws.send(
              JSON.stringify({
                type: 'toolResult',
                callId: msg.callId,
                toolResult: {
                  success: false,
                  message: 'That app action was invalid or missing required details.',
                },
              })
            );
            return;
          }
          if (requiresActionConfirmation(action)) {
            setPendingConfirmation(action);
            setPendingConfirmationIsLive(true);
          } else {
            void executeAppAction(action, true);
          }
        }
      };

      ws.onerror = () => {
        setErrorMsg(
          'Unable to open live voice stream. You can still type a spoken prompt below.'
        );
        stopLiveSession();
      };
    } catch {
      setErrorMsg(
        `Microphone permission is required for live hands-free mode. You can still type a prompt below to hear ${profile.name} respond.`
      );
      stopLiveSession();
    }
  };

  const executeAppAction = async (
    action: AssistantAction,
    isLiveToolCall: boolean
  ) => {
    setPendingConfirmation(null);
    setPendingConfirmationIsLive(false);
    setErrorMsg(null);
    setVoiceState('processing');
    let result: AssistantActionResult;
    try {
      result = await onAppAction(action);
    } catch (err) {
      result = {
        success: false,
        message: err instanceof Error ? err.message : 'The app action failed.',
      };
    }

    if (isLiveToolCall && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'toolResult',
          callId: action.callId,
          toolResult: result,
        })
      );
      return;
    }

    setTurns((prev) =>
      appendOrMergeVoiceTurn(prev, 'assistant', result.message, {
        mergeWithLast: false,
      })
    );
    if (!result.success) {
      setErrorMsg(result.message);
      setVoiceState('idle');
      return;
    }

    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: result.message }),
      });
      const data = await res.json();
      if (!res.ok || !data.audioBase64) {
        setVoiceState('idle');
        return;
      }
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      activeAudioRef.current = audio;
      audio.onended = () => setVoiceState('idle');
      audio.onerror = () => setVoiceState('idle');
      setVoiceState('speaking');
      await audio.play().catch(() => setVoiceState('idle'));
    } catch {
      setVoiceState('idle');
    }
  };

  const cancelPendingAction = () => {
    const action = pendingConfirmation;
    const isLiveToolCall = pendingConfirmationIsLive;
    setPendingConfirmation(null);
    setPendingConfirmationIsLive(false);
    if (
      action &&
      isLiveToolCall &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'toolResult',
          callId: action.callId,
          toolResult: {
            success: false,
            message: 'The user declined to confirm this action. Do not perform it.',
          },
        })
      );
    } else if (action) {
      setTurns((prev) =>
        appendOrMergeVoiceTurn(prev, 'assistant', 'Okay, I cancelled that action.', {
          mergeWithLast: false,
        })
      );
    }
  };

  const handleTurnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = voiceInput.trim();
    if (!prompt) return;
    setErrorMsg(null);
    setVoiceInput('');

    setTurns((prev) =>
      appendOrMergeVoiceTurn(prev, 'user', prompt, {
        mergeWithLast: false,
      })
    );

    if (liveConnected && wsRef.current?.readyState === WebSocket.OPEN) {
      setVoiceState('processing');
      wsRef.current.send(JSON.stringify({ type: 'text', text: prompt }));
      return;
    }

    stopAudioPlayback();
    setVoiceState('processing');
    try {
      const res = await fetch('/api/voice/converse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: prompt,
          history: turns.slice(-8).map((t) => ({ role: t.role, text: t.text })),
          skipTts: true,
          assistantProfile: profile,
          chatTitles: chatTitles.slice(0, 20),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Voice assistant request failed.');
      }

      if (data.appAction) {
        const action = parseAssistantAction(
          data.appAction.callId || `text-action-${Date.now()}`,
          data.appAction.name || '',
          data.appAction.args
        );
        if (!action) {
          throw new Error('The requested app action was invalid or incomplete.');
        }
        if (requiresActionConfirmation(action)) {
          setPendingConfirmation(action);
          setPendingConfirmationIsLive(false);
          setVoiceState('idle');
        } else {
          await executeAppAction(action, false);
        }
        return;
      }

      const replyText = (data.assistantText || '').trim();
      if (replyText) {
        setTurns((prev) =>
          appendOrMergeVoiceTurn(prev, 'assistant', replyText, {
            mergeWithLast: false,
          })
        );
      }

      if (replyText) {
        const abortCtrl = new AbortController();
        ttsAbortRef.current = abortCtrl;
        setVoiceState('speaking');
        void fetch('/api/voice/tts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ text: replyText }),
          signal: abortCtrl.signal,
        })
          .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
          .then(async ({ ok, d }) => {
            if (!ok || !d?.audioBase64 || abortCtrl.signal.aborted) {
              setVoiceState('idle');
              return;
            }
            const audio = new Audio(`data:audio/wav;base64,${d.audioBase64}`);
            activeAudioRef.current = audio;
            audio.onended = () => setVoiceState('idle');
            audio.onerror = () => setVoiceState('idle');
            await audio.play().catch(() => setVoiceState('idle'));
          })
          .catch(() => {
            if (!abortCtrl.signal.aborted) {
              setVoiceState('idle');
            }
          });
      } else {
        setVoiceState('idle');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Voice request failed.');
      setVoiceState('idle');
    }
  };

  const handleCopyAllTranscript = async () => {
    if (turns.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatVoiceTranscriptText(turns));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyTurn = async (turn: VoiceTranscriptTurn) => {
    try {
      await navigator.clipboard.writeText(turn.text.trim());
      setCopiedTurnId(turn.id);
      setTimeout(
        () => setCopiedTurnId((prev) => (prev === turn.id ? null : prev)),
        1600
      );
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isOpen) return null;

  const currentStatusLabel =
    voiceState === 'listening'
      ? 'Listening'
      : voiceState === 'processing'
        ? 'Thinking'
        : voiceState === 'speaking'
          ? 'Speaking'
          : 'Ready';

  const currentStatusSubtext =
    voiceState === 'listening'
      ? 'Speak naturally hands-free'
      : voiceState === 'processing'
        ? 'Composing voice reply'
        : voiceState === 'speaking'
          ? 'Tap Stop Speaking anytime to interrupt'
          : 'Start Live Voice or type a prompt below';

  const orbStateColors =
    voiceState === 'listening'
      ? {
          aura: 'bg-[radial-gradient(circle,rgba(59,130,246,0.3)_0%,rgba(56,189,248,0.14)_42%,transparent_72%)]',
          core: 'from-sky-300/55 via-blue-900/75 to-[#080e24] border-sky-300/70 shadow-[0_0_110px_rgba(56,189,248,0.42)]',
          ring: 'border-sky-300/40',
          bars: 'bg-sky-100',
          label: 'text-sky-100',
        }
      : voiceState === 'processing'
        ? {
            aura: 'bg-[radial-gradient(circle,rgba(99,102,241,0.28)_0%,rgba(56,189,248,0.14)_45%,transparent_72%)]',
            core: 'from-indigo-300/50 via-blue-900/75 to-[#080e24] border-indigo-200/65 shadow-[0_0_105px_rgba(99,102,241,0.38)]',
            ring: 'border-indigo-200/40',
            bars: 'bg-indigo-100',
            label: 'text-indigo-100',
          }
        : voiceState === 'speaking'
          ? {
              aura: 'bg-[radial-gradient(circle,rgba(56,189,248,0.32)_0%,rgba(99,102,241,0.16)_45%,transparent_72%)]',
              core: 'from-cyan-200/55 via-blue-800/75 to-[#080e24] border-cyan-200/75 shadow-[0_0_115px_rgba(34,211,238,0.42)]',
              ring: 'border-cyan-200/45',
              bars: 'bg-cyan-50',
              label: 'text-cyan-100',
            }
          : {
              aura: 'bg-[radial-gradient(circle,rgba(59,130,246,0.2)_0%,rgba(99,102,241,0.08)_45%,transparent_68%)]',
              core: 'from-sky-300/40 via-blue-900/80 to-[#080e24] border-sky-200/30 shadow-[0_0_90px_rgba(59,130,246,0.28)]',
              ring: 'border-sky-100/20',
              bars: 'bg-sky-100/85',
              label: 'text-slate-100',
            };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${profile.name} Voice Companion`}
      data-avatar-style={profile.avatarStyle}
      data-accent={profile.accent}
      style={{ '--voice-accent': ACCENT_COLORS[profile.accent] } as React.CSSProperties}
      className="voice-scene fixed inset-0 z-50 flex flex-col items-center justify-between px-5 py-5 sm:px-8 sm:py-7 overflow-hidden"
    >
      {/* Reactive Ambient Backdrop Glow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${orbStateColors.aura}`}
      />

      {/* Top Bar */}
      <header className="voice-header relative z-10 w-full max-w-6xl flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="grid w-10 h-10 place-items-center rounded-xl border border-sky-300/15 bg-sky-300/5 text-sky-100">
            <BeaconnLogo size="sm" showWordmark={false} />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold tracking-tight text-white truncate">
              {profile.name}
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              {profile.role}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden xl:flex items-center rounded-full border border-white/10 bg-white/[0.03] p-1">
            {(['quick', 'balanced', 'deep'] as const).map((depth) => (
              <button
                key={depth}
                type="button"
                aria-pressed={profile.reasoningDepth === depth}
                onClick={() =>
                  onProfileChange({ ...profile, reasoningDepth: depth })
                }
                className={`rounded-full px-2.5 py-1 text-[10px] capitalize transition-colors ${
                  profile.reasoningDepth === depth
                    ? 'bg-sky-300/15 text-sky-100'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {depth}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setProfileDraft(profile);
              setShowSettings(true);
            }}
            aria-label="Customize assistant"
            title="Customize assistant"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-200 transition-colors hover:border-sky-300/30 hover:bg-sky-300/10"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">Customize</span>
          </button>
          <span className={`hidden sm:inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium ${
            liveConnected
              ? 'border-sky-300/20 bg-sky-300/10 text-sky-100'
              : 'border-white/10 bg-white/[0.03] text-slate-400'
          }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${
              liveConnected ? 'bg-sky-300 animate-pulse' : 'bg-slate-500'
            }`} />
            {liveConnected ? 'LIVE SESSION' : 'VOICE MODE'}
          </span>
          <button
            type="button"
            onClick={() => setShowTranscript((prev) => !prev)}
            aria-expanded={showTranscript}
            aria-controls="voice-transcript-panel"
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTranscript
                ? 'bg-white/10 text-white border-white/18'
                : 'bg-transparent text-slate-300 hover:text-white border-white/10 hover:bg-white/6'
            }`}
          >
            <MessageSquareText className="w-4 h-4 shrink-0" />
            <span>
              Transcript{turns.length > 0 ? ` (${turns.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopLiveSession();
              onClose();
            }}
            aria-label="Close voice assistant"
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white/8 hover:bg-white/14 border border-white/10 text-slate-200 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Keep the transcript floating over the voice scene while leaving the orb centered. */}
      <div
        className="relative z-10 w-full max-w-6xl flex-1 min-h-0 my-3 flex flex-col"
      >
        {/* Luminous Reactive Voice Orb */}
        <section
          aria-label="Voice visualizer"
          className={`voice-visualizer order-2 flex flex-1 min-h-[220px] flex-col items-center justify-center text-center py-2 ${
            showTranscript ? 'voice-has-floating-transcript' : ''
          }`}
        >
          <div className="voice-orb-shell relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center mb-3">
            {/* Soft breathing outer aura */}
            <div
              aria-hidden="true"
              className={`absolute -inset-6 rounded-full blur-2xl transition-all duration-700 ${
                voiceState === 'idle'
                  ? 'opacity-65 bg-sky-400/20 animate-voice-breathe'
                  : voiceState === 'speaking'
                    ? 'opacity-90 bg-cyan-300/25 animate-voice-breathe'
                    : voiceState === 'processing'
                      ? 'opacity-85 bg-indigo-300/25 animate-voice-breathe'
                      : 'opacity-85 bg-sky-300/30 animate-voice-breathe'
              }`}
            />

            {/* Precision orbital rings */}
            <div
              aria-hidden="true"
              className={`voice-orbit-ring absolute -inset-2 rounded-full border transition-colors duration-500 ${orbStateColors.ring} ${
                voiceState !== 'idle' ? 'is-active' : ''
              }`}
              style={{
                borderStyle: voiceState === 'processing' ? 'dashed' : 'solid',
              }}
            />
            <div
              aria-hidden="true"
              className={`voice-orbit-ring voice-orbit-ring-wide absolute -inset-5 rounded-full border border-sky-100/10 ${
                voiceState !== 'idle' ? 'is-active' : ''
              }`}
            />
            <span aria-hidden="true" className="voice-orb-satellite voice-orb-satellite-one" />
            <span aria-hidden="true" className="voice-orb-satellite voice-orb-satellite-two" />
            <div
              aria-hidden="true"
              className={`absolute inset-2 rounded-full border border-white/8 transition-transform duration-500 ${
                voiceState === 'speaking'
                  ? 'scale-105'
                  : voiceState === 'listening'
                    ? 'scale-102'
                    : 'scale-100'
              }`}
            />

            {/* Core Sphere with Harmonic Waveform */}
            <div
              className={`voice-orb-core relative w-56 h-56 sm:w-72 sm:h-72 rounded-full bg-gradient-to-b border flex items-center justify-center transition-all duration-500 ${orbStateColors.core} ${
                voiceState === 'speaking'
                  ? 'scale-105'
                  : voiceState === 'listening'
                    ? 'scale-102'
                    : 'scale-100'
              }`}
            >
              {/* Subtle specular glass highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 inset-x-7 h-10 rounded-full bg-gradient-to-b from-white/18 to-transparent blur-[2px]"
              />

              <div aria-hidden="true" className="voice-orb-mark relative z-10 flex flex-col items-center gap-2">
                <BeaconnLogo size="md" showWordmark={false} />
                <div className="flex h-10 items-center justify-center gap-1">
                  {WAVE_BARS.map((bar, idx) => (
                    <span
                      key={idx}
                      className={`voice-wave-bar w-1.5 rounded-full ${orbStateColors.bars} ${
                        voiceState !== 'idle' ? 'is-active' : ''
                      }`}
                      style={{
                        height: `${Math.max(10, Math.round(bar.idleHeight * 0.8))}px`,
                        animationDelay: bar.delay,
                        animationDuration: voiceState === 'speaking' ? '0.65s' : '1.15s',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <p
            className={`font-display text-lg sm:text-xl font-semibold tracking-tight ${orbStateColors.label}`}
          >
            {currentStatusLabel}
          </p>
          <p className="mt-1 text-xs sm:text-sm text-slate-400 max-w-xs text-balance">
            <span className="voice-status-subtext">{currentStatusSubtext}</span>
          </p>

          {errorMsg && (
            <p
              role="alert"
              className="mt-4 max-w-sm bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2 text-xs text-amber-200"
            >
              {errorMsg}
            </p>
          )}
        </section>

        {/* Floating transcript remains visible without shifting the voice visualizer. */}
        {showTranscript && (
          <section
            id="voice-transcript-panel"
            aria-label="Current voice interaction transcript"
            className="voice-transcript-panel absolute z-20 bottom-2 left-2 right-2 md:left-auto md:right-4 md:bottom-auto md:top-1/2 md:-translate-y-1/2 w-auto md:w-[min(42vw,34rem)] md:min-w-[360px] h-[38vh] min-h-[190px] max-h-[320px] md:h-[70vh] md:min-h-[320px] md:max-h-[620px] flex flex-col overflow-hidden rounded-2xl border border-sky-200/15 bg-[#050916]/80 shadow-[0_16px_55px_rgba(0,0,0,0.42)] backdrop-blur-xl"
          >
            {/* Transcript Header */}
            <div className="voice-transcript-header px-3 py-2 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="text-sm font-medium text-white whitespace-nowrap">
                  Transcript
                </h3>
                <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                  · {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyAllTranscript}
                  disabled={turns.length === 0}
                  aria-label="Copy full voice transcript"
                  className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8 disabled:opacity-35 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedAll ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="sr-only xl:not-sr-only text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span className="sr-only xl:not-sr-only">Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTurns([]);
                    setShowJumpToLatest(false);
                  }}
                  disabled={turns.length === 0}
                  aria-label="Clear voice transcript"
                  className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8 disabled:opacity-35 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="sr-only xl:not-sr-only">Clear</span>
                </button>
              </div>
            </div>

            {/* Scrollable Message List */}
            <div
              ref={transcriptScrollRef}
              onScroll={handleTranscriptScroll}
              tabIndex={0}
              aria-live="polite"
              data-testid="voice-transcript-scroll"
              className="flex-1 min-h-0 overflow-y-auto px-2.5 py-3 space-y-2 scroll-smooth"
            >
              {turns.length === 0 ? (
                <div className="h-full min-h-0 flex flex-col items-center justify-start text-center px-4 py-2">
                  <p className="text-sm font-medium text-slate-300">
                    Your conversation appears here
                  </p>
                  <p className="voice-transcript-hint mt-1 text-xs text-slate-400 max-w-xs leading-relaxed">
                    Start Live Voice or type a prompt below.
                  </p>
                </div>
              ) : (
                turns.map((turn) => {
                  const isUser = turn.role === 'user';
                  return (
                    <div
                      key={turn.id}
                      className={`group flex flex-col gap-1 max-w-[88%] pb-2 ${
                        isUser ? 'ml-auto items-end' : 'mr-auto items-start'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[11px]">
                          <span
                            className={`font-semibold ${
                              isUser ? 'text-indigo-300' : 'text-emerald-300'
                            }`}
                          >
                            {isUser ? 'You' : profile.name}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-400">
                            {formatTimestampTime(turn.createdAt)}
                          </span>
                        <button
                          type="button"
                          onClick={() => handleCopyTurn(turn)}
                          aria-label={`Copy ${isUser ? 'your spoken message' : 'assistant reply'}`}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/8 transition-opacity cursor-pointer"
                        >
                          {copiedTurnId === turn.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <p className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? 'bg-blue-500/15 border border-blue-300/15 text-blue-50'
                          : 'bg-white/5 border border-white/8 text-slate-100'
                      }`}>
                        {turn.text}
                      </p>
                    </div>
                  );
                })
              )}
              {voiceState === 'processing' && (
                <div className="flex items-center gap-2 pt-2 text-xs text-amber-200/85">
                  <span className="font-semibold text-emerald-300">
                    {profile.name}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span>Composing spoken reply...</span>
                </div>
              )}
            </div>

            {showJumpToLatest && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                <button
                  type="button"
                  onClick={() => scrollToLatest(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium shadow-lg cursor-pointer whitespace-nowrap"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>Jump to latest</span>
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <div className="voice-controls voice-control-dock relative z-10 w-full max-w-3xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
        {voiceState === 'speaking' && (
          <button
            type="button"
            onClick={stopAudioPlayback}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] bg-rose-600 hover:bg-rose-500 text-white rounded-2xl text-sm font-medium transition-colors shadow-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            <Square className="w-4 h-4 fill-current shrink-0" />
            <span>Stop Speaking</span>
          </button>
        )}

        <button
          type="button"
          onClick={liveConnected ? stopLiveSession : startLiveSession}
          aria-label={liveConnected ? 'Stop live voice session' : 'Start live voice session'}
          title={liveConnected ? 'Stop live voice' : 'Start live voice'}
          className={`voice-live-button inline-flex items-center justify-center gap-2 w-14 h-14 rounded-full text-sm font-semibold transition-all shadow-lg cursor-pointer whitespace-nowrap shrink-0 ${
            liveConnected
              ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 border border-rose-300/35'
              : 'bg-sky-300 hover:bg-sky-200 text-slate-950 shadow-[0_0_24px_rgba(56,189,248,0.28)]'
          }`}
        >
          {liveConnected ? (
            <>
              <MicOff className="w-5 h-5 shrink-0" />
              <span className="sr-only">Stop Live Voice</span>
            </>
          ) : (
            <>
              <Mic className="w-5 h-5 shrink-0" />
              <span className="sr-only">Start Live Voice</span>
            </>
          )}
        </button>

        <form
          onSubmit={handleTurnSubmit}
          className="voice-prompt-form flex-1 flex items-center gap-2"
        >
          <label htmlFor="voice-modal-input" className="sr-only">
            Type prompt for voice companion
          </label>
          <input
            id="voice-modal-input"
            type="text"
            value={voiceInput}
            onChange={(e) => setVoiceInput(e.target.value)}
            placeholder="Type a message..."
            className="flex-1 min-w-0 bg-transparent px-4 py-3 text-sm text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!voiceInput.trim() || voiceState === 'processing'}
            aria-label="Send voice prompt"
            className="inline-flex items-center justify-center w-10 h-10 bg-sky-300 hover:bg-sky-200 disabled:opacity-35 text-slate-950 rounded-full transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span className="sr-only">Send</span>
          </button>
        </form>
      </div>

      {pendingConfirmation && (
        <section
          role="alertdialog"
          aria-label="Confirm assistant action"
          aria-live="assertive"
          className="absolute bottom-28 left-1/2 z-30 w-[min(92vw,30rem)] -translate-x-1/2 rounded-2xl border border-sky-200/20 bg-[#0b1222]/95 p-4 shadow-2xl backdrop-blur-xl"
        >
          <p className="text-sm font-medium text-white">
            {describeAssistantAction(pendingConfirmation)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            This action may use AI credits or permanently remove app data.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={cancelPendingAction}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                void executeAppAction(
                  pendingConfirmation,
                  pendingConfirmationIsLive
                )
              }
              className="rounded-lg bg-sky-300 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-200"
            >
              Confirm and continue
            </button>
          </div>
        </section>
      )}

      {showSettings && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="assistant-customize-title"
            className="max-h-[min(88vh,48rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-sky-200/15 bg-[#080d18] p-5 shadow-[0_0_70px_rgba(14,165,233,0.12)] sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="assistant-customize-title"
                  className="text-lg font-semibold text-white"
                >
                  Personalize {profile.name}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Set the assistant identity, response style, reasoning, and appearance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                aria-label="Close customization"
                className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs text-slate-300">
                Assistant Name
                <input
                  value={profileDraft.name}
                  maxLength={40}
                  onChange={(event) =>
                    setProfileDraft((prev) => ({ ...prev, name: event.target.value }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2.5 text-sm text-white outline-none focus:border-sky-300/50"
                />
              </label>
              <label className="space-y-1.5 text-xs text-slate-300">
                Short Role
                <input
                  value={profileDraft.role}
                  maxLength={80}
                  onChange={(event) =>
                    setProfileDraft((prev) => ({ ...prev, role: event.target.value }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2.5 text-sm text-white outline-none focus:border-sky-300/50"
                />
              </label>
            </div>

            <label className="mt-4 block space-y-1.5 text-xs text-slate-300">
              System Instructions
              <textarea
                value={profileDraft.systemInstructions}
                maxLength={4000}
                rows={5}
                onChange={(event) =>
                  setProfileDraft((prev) => ({
                    ...prev,
                    systemInstructions: event.target.value,
                  }))
                }
                className="w-full resize-y rounded-lg border border-white/10 bg-[#111827] px-3 py-2.5 text-sm leading-relaxed text-white outline-none focus:border-sky-300/50"
              />
              <span className="block text-right font-mono text-[10px] text-slate-500">
                {profileDraft.systemInstructions.length} / 4000
              </span>
            </label>

            <div className="mt-2">
              <p className="mb-2 text-xs text-slate-400">Instruction templates</p>
              <div className="flex flex-wrap gap-2">
                {[
                  {
                    label: 'Concise Expert',
                    text: 'Be concise and precise. Lead with the answer, then give only the most useful supporting details.',
                  },
                  {
                    label: 'Friendly Coach',
                    text: 'Be encouraging and patient. Explain ideas in approachable steps and help the user decide what to do next.',
                  },
                  {
                    label: 'Code Reviewer',
                    text: 'Prioritize correctness, edge cases, maintainability, and security. Explain important trade-offs clearly.',
                  },
                  {
                    label: 'Creative Partner',
                    text: 'Be imaginative and collaborative. Offer distinct options, then help refine the strongest direction.',
                  },
                ].map((template) => (
                  <button
                    key={template.label}
                    type="button"
                    onClick={() =>
                      setProfileDraft((prev) => ({
                        ...prev,
                        systemInstructions: template.text,
                      }))
                    }
                    className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-slate-300 hover:border-sky-300/30 hover:text-white"
                  >
                    {template.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <fieldset>
                <legend className="mb-2 text-xs text-slate-300">Default Reasoning</legend>
                <div className="flex rounded-lg border border-white/10 bg-[#111827] p-1">
                  {(['quick', 'balanced', 'deep'] as const).map((depth) => (
                    <button
                      key={depth}
                      type="button"
                      aria-pressed={profileDraft.reasoningDepth === depth}
                      onClick={() =>
                        setProfileDraft((prev) => ({ ...prev, reasoningDepth: depth }))
                      }
                      className={`flex-1 rounded-md px-2 py-1.5 text-[11px] capitalize ${
                        profileDraft.reasoningDepth === depth
                          ? 'bg-sky-300/15 text-sky-100'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {depth}
                    </button>
                  ))}
                </div>
              </fieldset>

              <label className="space-y-1.5 text-xs text-slate-300">
                Avatar Style
                <select
                  value={profileDraft.avatarStyle}
                  onChange={(event) =>
                    setProfileDraft((prev) => ({
                      ...prev,
                      avatarStyle: event.target.value as AssistantProfile['avatarStyle'],
                    }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 text-sm text-white"
                >
                  <option value="holographic">Holographic Core</option>
                  <option value="nebula">Nebula</option>
                  <option value="pulse">Pulse Orb</option>
                </select>
              </label>

              <label className="space-y-1.5 text-xs text-slate-300">
                Accent Color
                <select
                  value={profileDraft.accent}
                  onChange={(event) =>
                    setProfileDraft((prev) => ({
                      ...prev,
                      accent: event.target.value as AssistantProfile['accent'],
                    }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 text-sm text-white"
                >
                  <option value="cyan">Cyan</option>
                  <option value="indigo">Indigo</option>
                  <option value="violet">Violet</option>
                  <option value="emerald">Emerald</option>
                </select>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onProfileChange(normalizeAssistantProfile(profileDraft));
                  setShowSettings(false);
                }}
                className="rounded-lg bg-sky-300 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-200"
              >
                Save Profile
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
