import React, { useState } from 'react';
import { Camera, CheckCircle2, Loader2, Mic, ShieldCheck, XCircle } from 'lucide-react';
import { BeaconnLogo } from './BeaconnLogo';
import type { PermissionStateValue, UserPermissions, UserProfile } from '../types';

interface PermissionsOnboardingProps {
  user: UserProfile;
  token: string;
  onComplete: (updatedUser: UserProfile) => void;
}

export function PermissionsOnboarding({
  user,
  token,
  onComplete,
}: PermissionsOnboardingProps) {
  const [cameraState, setCameraState] = useState<PermissionStateValue>(
    user.permissions.camera
  );
  const [micState, setMicState] = useState<PermissionStateValue>(
    user.permissions.microphone
  );
  const [isInitializing, setIsInitializing] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'Preparing Arthur-Personal AI Assistant workspace...'
  );

  const requestCamera = async (): Promise<PermissionStateValue> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('unavailable');
      return 'unavailable';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((t) => t.stop());
      setCameraState('granted');
      return 'granted';
    } catch {
      setCameraState('denied');
      return 'denied';
    }
  };

  const requestMicrophone = async (): Promise<PermissionStateValue> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicState('unavailable');
      return 'unavailable';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicState('granted');
      return 'granted';
    } catch {
      setMicState('denied');
      return 'denied';
    }
  };

  const handleAuthorizeAllAndStart = async (skipPrompts = false) => {
    setIsInitializing(true);
    setStatusMessage('Requesting device permissions...');

    let finalCam = cameraState;
    let finalMic = micState;

    if (!skipPrompts) {
      if (finalCam === 'pending') {
        finalCam = await requestCamera();
      }
      if (finalMic === 'pending') {
        finalMic = await requestMicrophone();
      }
    }

    setStatusMessage(
      'Syncing permissions & initializing Arthur-Personal AI Assistant...'
    );

    const permissionsPayload: UserPermissions = {
      camera: finalCam === 'pending' ? 'denied' : finalCam,
      microphone: finalMic === 'pending' ? 'denied' : finalMic,
      completedAt: new Date().toISOString(),
      deviceSummary: navigator.userAgent.slice(0, 120),
    };

    try {
      const res = await fetch('/api/permissions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(permissionsPayload),
      });
      const data = await res.json();
      // Keep the initialization spinner briefly readable before entering the workspace
      await new Promise((r) => setTimeout(r, 700));
      if (res.ok && data.user) {
        onComplete(data.user);
      } else {
        onComplete({ ...user, permissions: permissionsPayload });
      }
    } catch {
      onComplete({ ...user, permissions: permissionsPayload });
    }
  };

  const renderStatusLabel = (state: PermissionStateValue) => {
    if (state === 'granted') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Granted
        </span>
      );
    }
    if (state === 'denied' || state === 'unavailable') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
          <XCircle className="w-3.5 h-3.5" />
          {state === 'unavailable' ? 'Unavailable' : 'Declined'}
        </span>
      );
    }
    return <span className="text-xs text-slate-400">Not yet requested</span>;
  };

  if (isInitializing) {
    return (
      <div
        className="min-h-screen w-full bg-[#0B0D18] text-slate-100 flex flex-col items-center justify-center px-6"
        role="status"
        aria-live="polite"
      >
        <BeaconnLogo size="lg" />
        <div className="mt-8 flex flex-col items-center gap-4">
          <div className="w-11 h-11 rounded-full border-2 border-indigo-500/30 border-t-indigo-400 animate-spin" />
          <p className="text-sm font-medium text-slate-200">{statusMessage}</p>
          <p className="text-xs text-slate-500">
            Recording setup status to your response logs...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#0B0D18] text-slate-100 flex items-center justify-center px-4 py-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(99,102,241,0.14),transparent_50%)]"
      />
      <main className="relative z-10 w-full max-w-lg bg-[#121526] border border-white/10 rounded-2xl p-8 shadow-2xl">
        <div className="flex items-center justify-between gap-4 mb-6">
          <BeaconnLogo size="sm" />
          <span className="text-xs text-slate-400 truncate max-w-[200px]">
            {user.email}
          </span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Enable device access for full functionality
        </h1>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          Welcome, {user.name}. Before launching Arthur-Personal AI Assistant, choose whether to allow camera and
          microphone access for visual snapshots and voice chat. Your permission state is logged to your session telemetry.
        </p>

        <div className="mt-6 divide-y divide-white/8 border border-white/10 rounded-xl bg-[#0B0D18]/70">
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="flex items-start gap-3 min-w-0">
              <Camera className="w-5 h-5 text-indigo-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Camera Access</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Capture visual snapshots directly inside the chat composer.
                </p>
                <div className="mt-1">{renderStatusLabel(cameraState)}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={requestCamera}
              className="px-3.5 py-2 text-xs font-medium bg-[#171B30] hover:bg-[#1E233D] text-slate-200 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {cameraState === 'granted' ? 'Verified' : 'Allow Camera'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="flex items-start gap-3 min-w-0">
              <Mic className="w-5 h-5 text-indigo-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Microphone Access</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Power real-time conversations in the Voice Assistant bar.
                </p>
                <div className="mt-1">{renderStatusLabel(micState)}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={requestMicrophone}
              className="px-3.5 py-2 text-xs font-medium bg-[#171B30] hover:bg-[#1E233D] text-slate-200 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {micState === 'granted' ? 'Verified' : 'Allow Mic'}
            </button>
          </div>

        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-center gap-3">
          <button
            type="button"
            onClick={() => handleAuthorizeAllAndStart(false)}
            className="w-full sm:flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm py-2.5 px-4 rounded-xl transition-colors text-center cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Grant Access &amp; Launch Arthur-Personal AI Assistant</span>
          </button>
          <button
            type="button"
            onClick={() => handleAuthorizeAllAndStart(true)}
            className="w-full sm:w-auto py-2.5 px-4 text-xs font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            Continue without prompts
          </button>
        </div>
      </main>
    </div>
  );
}
