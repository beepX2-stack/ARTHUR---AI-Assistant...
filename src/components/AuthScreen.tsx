import React, { useState } from 'react';
import { ArrowRight, Loader2, Lock, Mail, Rocket, User } from 'lucide-react';
import { BeaconnLogo } from './BeaconnLogo';
import { validateAuthInput } from '../utils/beaconnLogic';
import type { UserProfile } from '../types';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile, token: string) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const check = validateAuthInput(mode, email, password, name);
    if (!check.valid) {
      setError(check.error);
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login' ? { email, password } : { name, email, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skipOnboarding: false }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Demo login failed.');
      }
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-scene min-h-screen w-full bg-[#0B0D18] text-slate-100 flex items-center justify-center px-4 py-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="auth-atmosphere pointer-events-none absolute inset-0"
      >
        <div className="auth-grid" />
        <span className="auth-star auth-star-one" />
        <span className="auth-star auth-star-two" />
        <span className="auth-star auth-star-three" />
        <span className="auth-star auth-star-four" />
        <div className="auth-rocket-flight">
          <span className="auth-rocket-trail" />
          <Rocket className="auth-rocket" />
        </div>
      </div>

      <main className="auth-card-enter relative z-10 w-full max-w-md bg-[#121526]/95 border border-white/10 rounded-2xl p-8 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="auth-logo-float">
            <BeaconnLogo size="lg" />
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-white">
            {mode === 'login'
              ? 'Sign in to Arthur-Personal AI Assistant'
              : 'Create your account for Arthur-Personal AI Assistant'}
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Access AI chat, voice companion, image creation, and more.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-2 gap-1 p-1 bg-[#0B0D18] border border-white/8 rounded-xl mb-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              mode === 'login'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              mode === 'register'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Someone.io.GUI"
                  autoComplete="name"
                  className="w-full bg-[#0B0D18] border border-white/12 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@university.edu"
                autoComplete="email"
                className="w-full bg-[#0B0D18] border border-white/12 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="w-full bg-[#0B0D18] border border-white/12 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-medium text-sm py-2.5 px-4 rounded-xl transition-colors cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-white/8">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleDemoLogin}
            className="w-full py-2.5 px-4 text-sm font-medium text-slate-200 bg-[#171B30] hover:bg-[#1E233D] border border-white/10 rounded-xl transition-colors cursor-pointer"
          >
            Continue as Demo Student
          </button>
          <p className="mt-2.5 text-center text-xs text-slate-500">
            Free access to Arthur-Personal AI Assistant, including chat and voice.
          </p>
        </div>
      </main>
    </div>
  );
}
