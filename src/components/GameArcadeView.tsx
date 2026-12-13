import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clampDeltaTime, getArcadeWave } from '../utils/beaconnLogic';

interface GameArcadeViewProps {
  token: string;
  assistantStartKey?: number;
}

type GameState = 'title' | 'playing' | 'paused' | 'gameover';
type EntityKind = 'crystal' | 'nova' | 'glitch' | 'seeker';

interface FallingEntity {
  x: number;
  y: number;
  baseX: number;
  radius: number;
  vy: number;
  phase: number;
  rot: number;
  rotSpeed: number;
  kind: EntityKind;
}

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FloatingPopup {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
}

const CANVAS_W = 800;
const CANVAS_H = 560;
const PARTICLE_POOL_SIZE = 96;
const POPUP_POOL_SIZE = 16;
const MAX_LIVES = 3;

function createParticlePool(): PooledParticle[] {
  return Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.4,
    size: 3,
    color: '#818cf8',
  }));
}

function createPopupPool(): FloatingPopup[] {
  return Array.from({ length: POPUP_POOL_SIZE }, () => ({
    active: false,
    x: 0,
    y: 0,
    vy: -48,
    life: 0,
    maxLife: 0.65,
    text: '',
    color: '#c7d2fe',
  }));
}

function ShieldCrystalIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-5 h-5"
      aria-hidden="true"
    >
      <path
        d="M12 2L20 9.5L12 22L4 9.5L12 2Z"
        fill={filled ? '#4f46e5' : '#0f1324'}
        stroke={filled ? '#a5b4fc' : '#334155'}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {filled && (
        <path
          d="M12 4.5L17.2 9.5L12 18.2L6.8 9.5L12 4.5Z"
          fill="#818cf8"
          opacity="0.7"
        />
      )}
    </svg>
  );
}

export function GameArcadeView({
  token: _token,
  assistantStartKey = 0,
}: GameArcadeViewProps) {
  const [gameState, setGameState] = useState<GameState>('title');
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(MAX_LIVES);
  const [wave, setWave] = useState(1);
  const [combo, setCombo] = useState(0);
  const [highScore, setHighScore] = useState(1200);
  const [muted, setMuted] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameStateRef = useRef<GameState>('title');
  const mutedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const keysRef = useRef<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const simRef = useRef({
    playerX: CANVAS_W / 2,
    playerY: CANVAS_H - 46,
    playerW: 88,
    playerH: 18,
    playerVx: 0,
    paddleSquash: 0,
    score: 0,
    lives: MAX_LIVES,
    wave: 1,
    combo: 0,
    highScore: 1200,
    spawnCooldown: 0.55,
    elapsed: 0,
    hitstopTimer: 0,
    shakeTrauma: 0,
    flashTimer: 0,
    flashColor: '#f43f5e',
    entities: [] as FallingEntity[],
    particles: createParticlePool(),
    particleCursor: 0,
    popups: createPopupPool(),
    popupCursor: 0,
  });

  const playTone = useCallback(
    (freq: number, endFreq: number, duration: number, type: OscillatorType, gainVal: number) => {
      if (mutedRef.current || typeof window === 'undefined') return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const jitter = 0.94 + Math.random() * 0.12;
        osc.type = type;
        osc.frequency.setValueAtTime(freq * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq * jitter), now + duration);
        gain.gain.setValueAtTime(gainVal, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + duration);
      } catch {
        // Ignore audio restrictions in headless/locked browsers
      }
    },
    []
  );

  const spawnBurst = useCallback((x: number, y: number, color: string, count: number) => {
    const sim = simRef.current;
    for (let i = 0; i < count; i++) {
      const p = sim.particles[sim.particleCursor];
      sim.particleCursor = (sim.particleCursor + 1) % PARTICLE_POOL_SIZE;
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 75 + Math.random() * 190;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 35;
      p.life = 0.32 + Math.random() * 0.24;
      p.maxLife = p.life;
      p.size = 2.2 + Math.random() * 2.8;
      p.color = color;
    }
  }, []);

  const spawnPopup = useCallback((x: number, y: number, text: string, color: string) => {
    const sim = simRef.current;
    const pop = sim.popups[sim.popupCursor];
    sim.popupCursor = (sim.popupCursor + 1) % POPUP_POOL_SIZE;
    pop.active = true;
    pop.x = x;
    pop.y = y;
    pop.vy = -52;
    pop.life = 0.65;
    pop.maxLife = 0.65;
    pop.text = text;
    pop.color = color;
  }, []);

  const syncHudFromSim = useCallback(() => {
    const sim = simRef.current;
    setScore(sim.score);
    setLives(sim.lives);
    setWave(sim.wave);
    setCombo(sim.combo);
    setHighScore(sim.highScore);
  }, []);

  const startGame = useCallback(() => {
    const sim = simRef.current;
    sim.playerX = CANVAS_W / 2;
    sim.playerVx = 0;
    sim.paddleSquash = 0;
    sim.score = 0;
    sim.lives = MAX_LIVES;
    sim.wave = 1;
    sim.combo = 0;
    sim.spawnCooldown = 0.4;
    sim.elapsed = 0;
    sim.hitstopTimer = 0;
    sim.shakeTrauma = 0;
    sim.flashTimer = 0;
    sim.entities = [];
    for (const p of sim.particles) p.active = false;
    for (const pop of sim.popups) pop.active = false;

    keysRef.current.left = false;
    keysRef.current.right = false;

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    gameStateRef.current = 'playing';
    document.body.dataset.state = 'playing';
    syncHudFromSim();
    setGameState('playing');
    playTone(360, 620, 0.14, 'triangle', 0.08);
  }, [playTone, syncHudFromSim]);

  useEffect(() => {
    if (assistantStartKey > 0) startGame();
  }, [assistantStartKey, startGame]);

  const togglePause = useCallback(() => {
    if (gameStateRef.current === 'playing') {
      gameStateRef.current = 'paused';
      document.body.dataset.state = 'paused';
      keysRef.current.left = false;
      keysRef.current.right = false;
      setGameState('paused');
    } else if (gameStateRef.current === 'paused') {
      gameStateRef.current = 'playing';
      document.body.dataset.state = 'playing';
      setGameState('playing');
    }
  }, []);

  const returnToTitle = useCallback(() => {
    gameStateRef.current = 'title';
    document.body.dataset.state = 'title';
    keysRef.current.left = false;
    keysRef.current.right = false;
    setGameState('title');
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      return next;
    });
  }, []);

  // Mirror state machine to document.body.dataset.state
  useEffect(() => {
    gameStateRef.current = gameState;
    document.body.dataset.state = gameState;
    return () => {
      delete document.body.dataset.state;
    };
  }, [gameState]);

  // Unified keyboard & focus-loss input handling
  useEffect(() => {
    const clearHeld = () => {
      keysRef.current.left = false;
      keysRef.current.right = false;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (gameStateRef.current === 'title' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        startGame();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = true;
      } else if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (gameStateRef.current === 'playing' || gameStateRef.current === 'paused') {
          e.preventDefault();
          togglePause();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if ((e.key === 'r' || e.key === 'R') && gameStateRef.current !== 'title') {
        startGame();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = false;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', clearHeld);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearHeld);
      document.removeEventListener('visibilitychange', clearHeld);
    };
  }, [startGame, toggleMute, togglePause]);

  // Single decoupled 60Hz simulation & Canvas2D render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = clampDeltaTime((now - lastTime) / 1000);
      lastTime = now;

      const sim = simRef.current;
      const state = gameStateRef.current;

      if (state === 'playing') {
        sim.elapsed += dt;
        if (sim.flashTimer > 0) sim.flashTimer = Math.max(0, sim.flashTimer - dt);
        if (sim.shakeTrauma > 0) sim.shakeTrauma = Math.max(0, sim.shakeTrauma - dt * 2.4);
        if (sim.paddleSquash > 0) sim.paddleSquash = Math.max(0, sim.paddleSquash - dt * 4.5);

        const isFrozen = sim.hitstopTimer > 0;
        if (isFrozen) {
          sim.hitstopTimer = Math.max(0, sim.hitstopTimer - dt);
        }

        const simDt = isFrozen ? 0 : dt;

        if (simDt > 0) {
          const moveSpeed = 520;
          const dir = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
          sim.playerVx = dir * moveSpeed;
          const halfW = sim.playerW / 2;
          sim.playerX = Math.max(
            halfW + 16,
            Math.min(CANVAS_W - halfW - 16, sim.playerX + sim.playerVx * simDt)
          );

          // Wave-based spawning & difficulty progression
          sim.spawnCooldown -= simDt;
          if (sim.spawnCooldown <= 0) {
            const baseInterval = Math.max(0.28, 0.82 - (sim.wave - 1) * 0.08);
            sim.spawnCooldown = baseInterval * (0.85 + Math.random() * 0.3);

            const roll = Math.random();
            let kind: EntityKind = 'crystal';
            if (sim.wave >= 3 && roll < 0.18) {
              kind = 'seeker';
            } else if (roll < 0.34 + Math.min(0.14, (sim.wave - 1) * 0.025)) {
              kind = 'glitch';
            } else if (sim.wave >= 2 && roll > 0.84) {
              kind = 'nova';
            }

            const speedBoost = 1 + (sim.wave - 1) * 0.14;
            const x = 44 + Math.random() * (CANVAS_W - 88);
            sim.entities.push({
              x,
              baseX: x,
              y: -24,
              radius: kind === 'nova' ? 13 : kind === 'crystal' ? 16 : 15,
              vy:
                (kind === 'nova' ? 230 : kind === 'glitch' ? 185 : 155) *
                speedBoost *
                (0.9 + Math.random() * 0.25),
              phase: Math.random() * Math.PI * 2,
              rot: Math.random() * Math.PI * 2,
              rotSpeed: kind === 'glitch' ? 2.8 : 1.4,
              kind,
            });
          }

          // Advance entities & resolve collisions
          let hudDirty = false;
          const kept: FallingEntity[] = [];
          for (const obj of sim.entities) {
            obj.y += obj.vy * simDt;
            obj.rot += obj.rotSpeed * simDt;
            if (obj.kind === 'seeker') {
              obj.phase += simDt * 3.4;
              obj.x = Math.max(
                28,
                Math.min(CANVAS_W - 28, obj.baseX + Math.sin(obj.phase) * 44)
              );
            }

            const paddleTop = sim.playerY - sim.playerH / 2;
            const paddleBottom = sim.playerY + sim.playerH / 2;
            const paddleLeft = sim.playerX - sim.playerW / 2 - obj.radius * 0.55;
            const paddleRight = sim.playerX + sim.playerW / 2 + obj.radius * 0.55;

            const hit =
              obj.y + obj.radius >= paddleTop &&
              obj.y - obj.radius <= paddleBottom &&
              obj.x >= paddleLeft &&
              obj.x <= paddleRight;

            if (hit) {
              hudDirty = true;
              if (obj.kind === 'crystal' || obj.kind === 'nova') {
                sim.combo += 1;
                const mult = Math.min(4, 1 + Math.floor(sim.combo / 5));
                const pts = (obj.kind === 'nova' ? 250 : 100) * mult;
                sim.score += pts;
                if (sim.score > sim.highScore) sim.highScore = sim.score;
                const nextWave = getArcadeWave(sim.score);
                if (nextWave > sim.wave) {
                  sim.wave = nextWave;
                  playTone(440, 880, 0.22, 'triangle', 0.09);
                  spawnPopup(sim.playerX, sim.playerY - 40, `WAVE ${nextWave}`, '#34d399');
                } else {
                  playTone(obj.kind === 'nova' ? 680 : 520, obj.kind === 'nova' ? 980 : 760, 0.11, 'sine', 0.07);
                }
                sim.paddleSquash = 1;
                sim.flashTimer = 0.07;
                sim.flashColor = obj.kind === 'nova' ? '#fbbf24' : '#818cf8';
                spawnBurst(obj.x, paddleTop, obj.kind === 'nova' ? '#fbbf24' : '#818cf8', 10);
                spawnPopup(obj.x, paddleTop - 10, mult > 1 ? `+${pts} x${mult}` : `+${pts}`, obj.kind === 'nova' ? '#fde68a' : '#c7d2fe');
              } else {
                // Hazard impact
                sim.lives = Math.max(0, sim.lives - 1);
                sim.combo = 0;
                sim.hitstopTimer = 0.055;
                sim.shakeTrauma = 0.75;
                sim.flashTimer = 0.12;
                sim.flashColor = '#f43f5e';
                playTone(170, 68, 0.22, 'sawtooth', 0.1);
                spawnBurst(obj.x, paddleTop, '#f43f5e', 18);
                spawnPopup(obj.x, paddleTop - 12, 'SHIELD HIT', '#fda4af');

                if (sim.lives <= 0) {
                  gameStateRef.current = 'gameover';
                  document.body.dataset.state = 'gameover';
                  syncHudFromSim();
                  setGameState('gameover');
                  playTone(260, 90, 0.45, 'sawtooth', 0.11);
                  break;
                }
              }
              continue;
            }

            if (obj.y < CANVAS_H + 34) {
              kept.push(obj);
            }
          }
          if (gameStateRef.current === 'playing') {
            sim.entities = kept;
            if (hudDirty) syncHudFromSim();
          }
        }
      } else if (state === 'title') {
        sim.elapsed += dt;
      }

      // Advance particles & popups in real dt (continues smoothly during hitstop)
      for (const p of sim.particles) {
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 260 * dt;
      }
      for (const pop of sim.popups) {
        if (!pop.active) continue;
        pop.life -= dt;
        if (pop.life <= 0) {
          pop.active = false;
          continue;
        }
        pop.y += pop.vy * dt;
      }

      // Render Arena
      ctx.save();
      const shakeMag = sim.shakeTrauma * sim.shakeTrauma * 9;
      if (shakeMag > 0.1) {
        ctx.translate(
          (Math.random() - 0.5) * 2 * shakeMag,
          (Math.random() - 0.5) * 2 * shakeMag
        );
      }

      ctx.fillStyle = '#080B16';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle starfield + perspective grid lines
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 80; gx < CANVAS_W; gx += 80) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, CANVAS_H);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
      for (let i = 0; i < 42; i++) {
        const sx = (i * 97 + 19) % CANVAS_W;
        const sy = (i * 61 + sim.elapsed * (18 + (i % 4) * 9)) % CANVAS_H;
        const sz = i % 3 === 0 ? 2.2 : 1.4;
        ctx.fillRect(sx, sy, sz, sz);
      }

      // Render entities
      for (const obj of sim.entities) {
        ctx.save();
        ctx.translate(obj.x, obj.y);
        ctx.rotate(obj.rot);
        if (obj.kind === 'crystal' || obj.kind === 'nova') {
          const isNova = obj.kind === 'nova';
          ctx.fillStyle = isNova ? '#f59e0b' : '#4f46e5';
          ctx.strokeStyle = isNova ? '#fef3c7' : '#c7d2fe';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -obj.radius);
          ctx.lineTo(obj.radius * 0.78, 0);
          ctx.lineTo(0, obj.radius);
          ctx.lineTo(-obj.radius * 0.78, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isNova ? '#fde68a' : '#818cf8';
          ctx.beginPath();
          ctx.moveTo(0, -obj.radius * 0.45);
          ctx.lineTo(obj.radius * 0.35, 0);
          ctx.lineTo(0, obj.radius * 0.45);
          ctx.lineTo(-obj.radius * 0.35, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          // Jagged glitch hazard
          const isSeeker = obj.kind === 'seeker';
          ctx.fillStyle = isSeeker ? '#be123c' : '#e11d48';
          ctx.strokeStyle = isSeeker ? '#f5d0fe' : '#fecdd3';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          const spikes = isSeeker ? 6 : 5;
          for (let s = 0; s < spikes * 2; s++) {
            const r = s % 2 === 0 ? obj.radius : obj.radius * 0.48;
            const a = (Math.PI * s) / spikes;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Render player deflector paddle
      if (state !== 'title') {
        const squashX = 1 + sim.paddleSquash * 0.14;
        const squashY = 1 - sim.paddleSquash * 0.16;
        ctx.save();
        ctx.translate(sim.playerX, sim.playerY);
        ctx.scale(squashX, squashY);
        ctx.fillStyle = '#4338ca';
        ctx.strokeStyle = '#a5b4fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-sim.playerW / 2, -sim.playerH / 2, sim.playerW, sim.playerH, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#818cf8';
        ctx.fillRect(-sim.playerW * 0.28, -3, sim.playerW * 0.56, 4);
        ctx.restore();
      }

      // Render pooled particles
      for (const p of sim.particles) {
        if (!p.active) continue;
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;

      // Render floating score popups
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      for (const pop of sim.popups) {
        if (!pop.active) continue;
        ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;

      // Brief flash feedback on catch or hit
      if (sim.flashTimer > 0) {
        ctx.fillStyle = sim.flashColor;
        ctx.globalAlpha = Math.min(0.22, sim.flashTimer * 1.8);
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.globalAlpha = 1;
      }

      ctx.restore();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [playTone, spawnBurst, spawnPopup, syncHudFromSim]);

  // Smooth pointer/touch steering over the live canvas bounds
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (gameStateRef.current !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const normX = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const halfW = simRef.current.playerW / 2;
    simRef.current.playerX = Math.max(
      halfW + 16,
      Math.min(CANVAS_W - halfW - 16, normX)
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full relative overflow-hidden bg-[#070913] select-none">
      {/* Arena Canvas Stage */}
      <div className="flex-1 relative flex items-center justify-center p-3 sm:p-5 min-h-0">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          data-testid="arcade-canvas"
          onPointerMove={handlePointerMove}
          className="w-full max-w-4xl max-h-full aspect-[10/7] bg-[#080B16] border border-white/12 rounded-2xl shadow-2xl touch-none"
        />

        {/* World-Matched Perimeter HUD Overlay (Zero backdrop-blur) */}
        {gameState === 'playing' && (
          <div className="pointer-events-none absolute inset-0 p-3 sm:p-6 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2 sm:gap-4">
              {/* Top-Left Score & Wave Cluster */}
              <div className="bg-[#0B0E1D]/92 border border-indigo-400/25 rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 flex items-center gap-3 sm:gap-5 shadow-lg">
                <div>
                  <span className="block text-[10px] font-mono uppercase tracking-widest text-slate-400">
                    Score
                  </span>
                  <span
                    data-testid="arcade-score"
                    className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-white"
                  >
                    {score}
                  </span>
                </div>
                <div className="h-6 sm:h-7 w-px bg-white/10" aria-hidden="true" />
                <div>
                  <span className="block text-[10px] font-mono uppercase tracking-widest text-slate-400">
                    Wave
                  </span>
                  <span className="font-mono text-base sm:text-xl font-bold tabular-nums text-indigo-300">
                    {wave}
                  </span>
                </div>
                {combo >= 2 && (
                  <>
                    <div className="h-6 sm:h-7 w-px bg-white/10" aria-hidden="true" />
                    <div>
                      <span className="block text-[10px] font-mono uppercase tracking-widest text-slate-400">
                        Combo
                      </span>
                      <span className="font-mono text-base sm:text-xl font-bold tabular-nums text-amber-300">
                        x{Math.min(4, 1 + Math.floor(combo / 5))}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Top-Right Shields, Best & Utility Controls */}
              <div className="pointer-events-auto flex items-center gap-2 sm:gap-2.5">
                <div className="bg-[#0B0E1D]/92 border border-indigo-400/25 rounded-xl px-2.5 py-2 sm:px-3.5 flex items-center gap-2.5 sm:gap-4 shadow-lg">
                  <div>
                    <span className="block text-[10px] font-mono uppercase tracking-widest text-slate-400 mb-0.5">
                      Shields
                    </span>
                    <div
                      aria-label={`${lives} of ${MAX_LIVES} shields remaining`}
                      className="flex items-center gap-1"
                    >
                      {Array.from({ length: MAX_LIVES }, (_, idx) => (
                        <ShieldCrystalIcon key={idx} filled={idx < lives} />
                      ))}
                    </div>
                  </div>
                  <div className="hidden sm:block h-7 w-px bg-white/10" aria-hidden="true" />
                  <div className="hidden sm:block">
                    <span className="block text-[10px] font-mono uppercase tracking-wider text-slate-400">
                      Best
                    </span>
                    <span className="font-mono text-base font-semibold tabular-nums text-emerald-300">
                      {highScore}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    toggleMute();
                  }}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  title="Mute [M]"
                  className="w-10 h-10 rounded-xl bg-[#0B0E1D]/92 border border-white/15 hover:border-indigo-400/50 text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    {muted ? (
                      <path d="M22 9l-6 6M16 9l6 6" />
                    ) : (
                      <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />
                    )}
                  </svg>
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    togglePause();
                  }}
                  aria-label="Pause game"
                  title="Pause [Esc]"
                  className="w-10 h-10 rounded-xl bg-[#0B0E1D]/92 border border-white/15 hover:border-indigo-400/50 text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Title Screen (Zero backdrop-blur, bespoke SVG Emblem, Start Handshake) */}
        {gameState === 'title' && (
          <div className="absolute inset-0 bg-[#070913]/82 flex flex-col items-center justify-between text-center px-6 py-10">
            <div aria-hidden="true" className="h-4" />

            <div className="flex flex-col items-center max-w-md">
              <svg
                viewBox="0 0 120 120"
                className="w-24 h-24 mb-5 drop-shadow-xl"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="crystal-emblem" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#818cf8" />
                    <stop offset="100%" stopColor="#4338ca" />
                  </linearGradient>
                </defs>
                <circle cx="60" cy="60" r="52" fill="#0f1428" stroke="#4f46e5" strokeWidth="2.5" />
                <path
                  d="M60 18L90 48L60 100L30 48L60 18Z"
                  fill="url(#crystal-emblem)"
                  stroke="#e0e7ff"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M60 32L76 48L60 80L44 48L60 32Z"
                  fill="#c7d2fe"
                  opacity="0.4"
                />
              </svg>

              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
                Neon Crystal Catcher
              </h1>
              <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                Intercept falling indigo Gemini prisms and golden nova shards. Dodge crimson glitch spikes across escalating waves.
              </p>

              <button
                type="button"
                data-start="true"
                onClick={startGame}
                className="mt-7 inline-flex items-center gap-2.5 px-8 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-2xl shadow-lg transition-transform hover:scale-[1.03] cursor-pointer text-sm"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
                  <path d="M6 4l14 8-14 8V4z" />
                </svg>
                <span>Start Game</span>
              </button>
            </div>

            <p className="text-xs text-slate-400 font-mono tracking-wide">
              A / D or Arrows Move · Pointer Drag · Esc Pause · M Mute
            </p>
          </div>
        )}

        {/* Pause Modal */}
        {gameState === 'paused' && (
          <div className="absolute inset-0 bg-[#050711]/86 flex items-center justify-center p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="arcade-pause-title"
              className="w-full max-w-sm bg-[#0E1224] border border-indigo-400/25 rounded-2xl p-6 text-center shadow-2xl space-y-5"
            >
              <h2 id="arcade-pause-title" className="font-display text-2xl font-bold text-white">
                Game Paused
              </h2>

              <div className="grid grid-cols-2 gap-3 text-left font-mono">
                <div className="bg-[#080B16] border border-white/8 rounded-xl px-3.5 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Score
                  </span>
                  <span className="text-lg font-bold tabular-nums text-white">{score}</span>
                </div>
                <div className="bg-[#080B16] border border-white/8 rounded-xl px-3.5 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Wave
                  </span>
                  <span className="text-lg font-bold tabular-nums text-indigo-300">{wave}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={togglePause}
                  className="flex-1 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Resume
                </button>
                <button
                  type="button"
                  onClick={startGame}
                  className="flex-1 px-4 py-2.5 bg-white/10 hover:bg-white/16 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Restart
                </button>
                <button
                  type="button"
                  onClick={returnToTitle}
                  className="px-4 py-2.5 bg-white/6 hover:bg-white/12 text-slate-300 text-sm font-medium rounded-xl cursor-pointer"
                >
                  Title
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Game Over Modal */}
        {gameState === 'gameover' && (
          <div className="absolute inset-0 bg-[#050711]/90 flex items-center justify-center p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="arcade-gameover-title"
              className="w-full max-w-sm bg-[#0E1224] border border-rose-500/30 rounded-2xl p-6 text-center shadow-2xl space-y-5"
            >
              <h2
                id="arcade-gameover-title"
                className="font-display text-3xl font-bold text-rose-400"
              >
                Shields Depleted
              </h2>

              <div className="grid grid-cols-3 gap-2.5 text-left font-mono">
                <div className="bg-[#080B16] border border-white/8 rounded-xl px-3 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Score
                  </span>
                  <span className="text-lg font-bold tabular-nums text-white">{score}</span>
                </div>
                <div className="bg-[#080B16] border border-white/8 rounded-xl px-3 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Best
                  </span>
                  <span className="text-lg font-bold tabular-nums text-emerald-300">
                    {highScore}
                  </span>
                </div>
                <div className="bg-[#080B16] border border-white/8 rounded-xl px-3 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    Wave
                  </span>
                  <span className="text-lg font-bold tabular-nums text-indigo-300">{wave}</span>
                </div>
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  data-start="true"
                  onClick={startGame}
                  className="flex-1 px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Play Again
                </button>
                <button
                  type="button"
                  onClick={returnToTitle}
                  className="px-4 py-3 bg-white/8 hover:bg-white/14 text-slate-200 text-sm font-medium rounded-xl cursor-pointer"
                >
                  Title
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
