import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import {
  Modality,
  ThinkingLevel,
  Type,
  type GenerateContentResponse,
  type LiveServerMessage,
} from '@google/genai';
import {
  getGeminiClient,
  getInteractionsGeminiClient,
  getLiveGeminiClient,
  getTtsGeminiClient,
} from './src/server/gemini.ts';
import { store } from './src/server/store.ts';
import {
  FACTUAL_ACCURACY_GUIDANCE,
  FRIEND_PROFILE_TEXT,
  MENTOR_PROFILE_TEXT,
  OWNER_PROFILE_LINES,
  PERSONAL_OWNER_CONTEXT,
  TRANSLATION_LANGUAGES,
  buildEngineeredImagePrompt,
  computeRetryDelayMs,
  deriveChatTitle,
  extractDeepResearchOutput,
  getResolutionConstraints,
  isFriendInfoTopic,
  isMentorInfoTopic,
  isPersonalInfoTopic,
  normalizePermissionValue,
  resolveDocumentMimeType,
  sanitizeSvgMarkup,
  validateAuthInput,
} from './src/utils/beaconnLogic.ts';
import type {
  ChatMessage,
  ImageAspectRatio,
  ImageResolutionTier,
  UserProfile,
  AssistantProfile,
} from './src/types.ts';
import {
  normalizeAssistantProfile,
} from './src/utils/assistantProfile.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const APP_ACTION_TOOL = {
  functionDeclarations: [
    {
      name: 'app_action',
      description:
        'Use only when the user explicitly asks you to do something in this app. Navigate, chat, research, generate an image, translate, open docs/game/logs, or manage chats. Never claim an action succeeded before receiving its result. Ask for missing required details rather than guessing.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            enum: [
              'navigate',
              'new_chat',
              'send_chat_message',
              'start_research',
              'generate_image',
              'translate_text',
              'open_documents',
              'start_game',
              'open_logs',
              'delete_chat',
              'switch_chat',
            ],
          },
          destination: {
            type: Type.STRING,
            enum: ['chat', 'translate', 'images', 'research', 'maps', 'game', 'docs', 'logs'],
          },
          prompt: { type: Type.STRING },
          topic: { type: Type.STRING },
          focusNotes: { type: Type.STRING },
          formatPreset: {
            type: Type.STRING,
            enum: ['comprehensive', 'executive', 'technical'],
          },
          depthPreset: {
            type: Type.STRING,
            enum: ['quick', 'balanced', 'deep'],
          },
          text: { type: Type.STRING },
          targetLanguage: { type: Type.STRING },
          title: { type: Type.STRING },
        },
        required: ['action'],
      },
    },
  ],
};

function assistantVoiceInstruction(
  profile: AssistantProfile,
  chatTitles: string[] = []
): string {
  const recentChats = chatTitles.length
    ? `\nThe user's available chat titles are: ${chatTitles.slice(0, 20).join(' | ')}. Use an exact title for switch_chat or delete_chat; ask if the match is ambiguous.`
    : '';
  return `${PERSONAL_OWNER_CONTEXT}\n\n${FACTUAL_ACCURACY_GUIDANCE}\n\nAssistant name: ${profile.name}\nRole: ${profile.role}\nPersonalization instructions: ${profile.systemInstructions}\nReasoning depth: ${profile.reasoningDepth}.\nYou are a composed, responsive voice companion. Keep spoken answers concise. Use app_action for explicit in-app tasks. The app will request confirmation for image generation, deep research, and chat deletion. A document can only be analyzed after the user selects it in the Documents screen. Never say an action was completed until the app confirms its result.${recentChats}`;
}

interface AuthenticatedRequest extends express.Request {
  user?: UserProfile;
  authToken?: string;
}

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim();
}

function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const token = extractBearerToken(req);
  const user = store.getUserByToken(token);
  if (!user || !token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);

  // Extract clean inner message if SDK returned stringified JSON
  let extracted = raw;
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        extracted = parsed.error.message;
      }
    } catch {
      // ignore non-JSON braces
    }
  }

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message:
        'Gemini API permission denied. Please verify your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Rate limit reached for the free Gemini tier. Please wait a moment and try again.',
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.includes('high demand')) {
    return {
      status: 503,
      message:
        'The AI model is temporarily busy due to high demand. Please retry in a few seconds.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      message: 'Requested Gemini model is unavailable or not found.',
    };
  }
  return {
    status: 500,
    message: extracted || 'Unexpected error communicating with Gemini API.',
  };
}

function isTransientGeminiError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('high demand') ||
    raw.includes('500') ||
    raw.includes('internal') ||
    raw.includes('deadline_exceeded') ||
    raw.includes('etimedout') ||
    raw.includes('econnreset') ||
    raw.includes('fetch failed') ||
    raw.includes('und_err') ||
    raw.includes('socket') ||
    raw.includes('eai_again')
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const FREE_TEXT_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const FAST_VOICE_TEXT_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

async function generateContentWithFallback(
  ai: ReturnType<typeof getGeminiClient>,
  paramsBuilder: (model: string) => Parameters<typeof ai.models.generateContent>[0],
  models: readonly string[] = FREE_TEXT_MODELS
): Promise<{ response: GenerateContentResponse; usedModel: string }> {
  let lastError: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent(paramsBuilder(model));
        return { response, usedModel: model };
      } catch (err) {
        lastError = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const isQuotaOrRateLimit = msg.includes('429') || msg.includes('resource_exhausted');
        if (isQuotaOrRateLimit && i < models.length - 1) {
          break; // Immediately try fallback model
        }
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        if (attempt === 0) {
          await sleep(computeRetryDelayMs(attempt, 600));
        }
      }
    }
  }
  throw lastError;
}

async function streamContentWithFallback(
  ai: ReturnType<typeof getGeminiClient>,
  paramsBuilder: (model: string) => Parameters<typeof ai.models.generateContentStream>[0],
  onChunk: (delta: string) => void
): Promise<{ fullText: string; usedModel: string }> {
  let lastError: unknown;
  for (let i = 0; i < FREE_TEXT_MODELS.length; i++) {
    const model = FREE_TEXT_MODELS[i];
    for (let attempt = 0; attempt < 2; attempt++) {
      let emittedText = '';
      try {
        const stream = await ai.models.generateContentStream(paramsBuilder(model));
        for await (const chunk of stream) {
          const c = chunk as GenerateContentResponse;
          const delta = c.text ?? '';
          if (delta) {
            emittedText += delta;
            onChunk(delta);
          }
        }
        return { fullText: emittedText, usedModel: model };
      } catch (err) {
        lastError = err;
        if (emittedText.length > 0) {
          throw err;
        }
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const isQuotaOrRateLimit = msg.includes('429') || msg.includes('resource_exhausted');
        if (isQuotaOrRateLimit && i < FREE_TEXT_MODELS.length - 1) {
          break;
        }
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        if (attempt === 0) {
          await sleep(computeRetryDelayMs(attempt, 600));
        }
      }
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'beaconn-api' });
  });

  // Auth routes
  app.post('/api/auth/register', (req, res) => {
    const { name, email, password } = req.body ?? {};
    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Name, email, and password are required.' });
      return;
    }
    const validation = validateAuthInput('register', email, password, name);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    try {
      const result = store.registerUser(name, email, password);
      res.status(201).json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      res.status(409).json({ error: msg });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const validation = validateAuthInput('login', email, password);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    try {
      const result = store.loginUser(email, password);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid credentials.';
      res.status(401).json({ error: msg });
    }
  });

  app.post('/api/auth/demo', (req, res) => {
    const skipOnboarding = Boolean(req.body?.skipOnboarding);
    try {
      const result = store.loginDemoStudent(skipOnboarding);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Demo login failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authToken) {
      store.revokeSession(req.authToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // First-visit permissions & device setup endpoint
  app.post('/api/permissions', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const camera = normalizePermissionValue(body.camera);
    const microphone = normalizePermissionValue(body.microphone);
    const deviceSummary =
      typeof body.deviceSummary === 'string'
        ? body.deviceSummary.slice(0, 200)
        : undefined;

    const updated = store.updatePermissions(
      user.id,
      {
        camera,
        microphone,
        completedAt: new Date().toISOString(),
        deviceSummary,
      }
    );
    res.json({ user: updated });
  });

  // Chat threads CRUD
  app.get('/api/chats', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ threads: store.getThreads(req.user!.id) });
  });

  app.post('/api/chats', requireAuth, (req: AuthenticatedRequest, res) => {
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 80)
        : 'New conversation';
    const thread = store.createThread(req.user!.id, title);
    res.status(201).json({ thread });
  });

  app.delete('/api/chats/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const idParam = req.params.id;
    const threadId = Array.isArray(idParam) ? idParam[0] : idParam;
    const deleted = store.deleteThread(req.user!.id, threadId);
    if (!deleted) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Streaming AI chat endpoint (Gemini 4 Hydrogen)
  app.post('/api/chat/stream', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const {
      threadId,
      message,
      imageBase64,
      imageMimeType,
      assistantProfile: assistantProfileInput,
    } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    let thread =
      typeof threadId === 'string' ? store.getThread(user.id, threadId) : undefined;
    if (!thread) {
      thread = store.createThread(user.id, deriveChatTitle(message));
    }

    const userMsg: ChatMessage = {
      id: `msg-${crypto.randomUUID()}`,
      role: 'user',
      content: message.trim(),
      imageDataUrl:
        typeof imageBase64 === 'string' && imageBase64.length > 0
          ? `data:${typeof imageMimeType === 'string' ? imageMimeType : 'image/jpeg'};base64,${imageBase64}`
          : undefined,
      createdAt: new Date().toISOString(),
    };

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const startedAt = Date.now();
    sendEvent('meta', { threadId: thread.id, userMessage: userMsg });

    try {
      const ai = getGeminiClient();
      const assistantProfile = normalizeAssistantProfile(assistantProfileInput);
      const historyContents = thread.messages.slice(-12).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      const currentParts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];
      if (typeof imageBase64 === 'string' && imageBase64.length > 0) {
        currentParts.push({
          inlineData: {
            mimeType:
              typeof imageMimeType === 'string' && imageMimeType.startsWith('image/')
                ? imageMimeType
                : 'image/jpeg',
            data: imageBase64,
          },
        });
      }
      currentParts.push({ text: message.trim() });

      const personalHint = isPersonalInfoTopic(message)
        ? `\n\nIMPORTANT: The user message touches on the owner profile. Provide the supplied details accurately:\n${OWNER_PROFILE_LINES.join('\n')}`
        : '';
      const mentorHint = isMentorInfoTopic(message)
        ? `\n\nIMPORTANT: The user message touches on mentor Ved Vrutt. Provide the supplied profile:\n${MENTOR_PROFILE_TEXT}`
        : '';
      const friendHint = isFriendInfoTopic(message)
        ? `\n\nIMPORTANT: The user message touches on the owner's friend Master Reyansh. Explicitly provide this profile:\n${FRIEND_PROFILE_TEXT}`
        : '';

      const { fullText, usedModel } = await streamContentWithFallback(
        ai,
        (model) => ({
          model,
          contents: [...historyContents, { role: 'user', parts: currentParts }],
          config: {
            systemInstruction: `${PERSONAL_OWNER_CONTEXT}\n\n${FACTUAL_ACCURACY_GUIDANCE}\n\nYou are ${assistantProfile.name}, ${assistantProfile.role}. ${assistantProfile.systemInstructions} Give clear, structured, well-reasoned answers at a ${assistantProfile.reasoningDepth} reasoning depth.${personalHint}${mentorHint}${friendHint}`,
          },
        }),
        (delta) => {
          sendEvent('chunk', { text: delta });
        }
      );
      if (!fullText.trim()) {
        throw new Error('The AI model returned an empty response. Please retry.');
      }

      const latencyMs = Date.now() - startedAt;
      const assistantMsg: ChatMessage = {
        id: `msg-${crypto.randomUUID()}`,
        role: 'assistant',
        content: fullText,
        model: usedModel,
        latencyMs,
        createdAt: new Date().toISOString(),
      };

      const shouldRename = thread.messages.length === 0;
      const updatedThread = store.appendMessages(
        user.id,
        thread.id,
        [userMsg, assistantMsg],
        shouldRename ? deriveChatTitle(message) : undefined
      );

      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'chat',
        action: 'Chat Completion',
        status: 'ok',
        detail: `Prompt: "${deriveChatTitle(message)}" · ${fullText.length} chars streamed`,
        model: usedModel,
        latencyMs,
      });

      sendEvent('done', { thread: updatedThread, assistantMessage: assistantMsg });
      res.end();
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const formatted = formatGeminiError(err);
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'chat',
        action: 'Chat Error',
        status: 'error',
        detail: formatted.message,
        model: 'gemini-4-hydrogen',
        latencyMs,
      });
      sendEvent('error', { error: formatted.message, status: formatted.status });
      res.end();
    }
  });

  // Image Generation Bar endpoint
  app.get('/api/images', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ images: store.getImages(req.user!.id) });
  });

  app.post('/api/images/generate', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const {
      prompt,
      engineeredPrompt,
      aspectRatio,
      style,
      styleDescriptor,
      resolution,
    } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Please describe the image you want to generate.' });
      return;
    }

    const validRatios = new Set<ImageAspectRatio>(['1:1', '16:9', '4:3', '3:4']);
    const ratio: ImageAspectRatio =
      typeof aspectRatio === 'string' && validRatios.has(aspectRatio as ImageAspectRatio)
        ? (aspectRatio as ImageAspectRatio)
        : '1:1';

    const rawTier =
      resolution && typeof resolution === 'object' && 'tier' in resolution
        ? (resolution as { tier?: unknown }).tier
        : undefined;
    const validTiers = new Set<ImageResolutionTier>(['1024px', '1536px', '2048px']);
    const tier: ImageResolutionTier =
      typeof rawTier === 'string' && validTiers.has(rawTier as ImageResolutionTier)
        ? (rawTier as ImageResolutionTier)
        : '1536px';

    const engineered = buildEngineeredImagePrompt({
      prompt: prompt.trim(),
      style: typeof style === 'string' ? style : undefined,
      aspectRatio: ratio,
      resolutionTier: tier,
    });
    const resConstraint = getResolutionConstraints(ratio, tier);
    const { width, height } = resConstraint;
    const safeMargin = Math.round(Math.min(width, height) * 0.05);
    const baseStroke = (width / 800).toFixed(2);
    const effectiveDescriptor =
      typeof styleDescriptor === 'string' && styleDescriptor.trim()
        ? styleDescriptor.trim().slice(0, 320)
        : engineered.styleDescriptor;
    const effectiveBrief =
      typeof engineeredPrompt === 'string' && engineeredPrompt.trim()
        ? engineeredPrompt.trim().slice(0, 2400)
        : engineered.engineeredPrompt;

    const startedAt = Date.now();
    let logModel = 'gemini-4-hydrogen';

    try {
      const ai = getGeminiClient();
      const { response, usedModel } = await generateContentWithFallback(ai, (model) => ({
        model,
        contents: `Generate a master-grade, cohesive, layered standalone SVG artwork following this artistic brief:

${effectiveBrief}

Explicit Visual & Technical Constraints:
- Target Style: ${engineered.styleName} (${effectiveDescriptor}).
- Exact Resolution Canvas: viewBox="0 0 ${width} ${height}" width="${width}" height="${height}".
- Safe Framing & Scale: Keep all primary geometry inside a ${safeMargin}px inset margin so nothing clips at canvas boundaries; scale structural stroke-width relative to ~${baseStroke}x baseline crispness.
- Layer Architecture:
  1. Output ONLY valid <svg>...</svg> markup (no markdown fences or commentary).
  2. Build structured <defs> with 3-5 rich <linearGradient>/<radialGradient> stops (and optional subtle <filter> glow or drop-shadow) matched to the lighting palette.
  3. Render 4 cohesive depth layers: atmospheric backdrop -> distant midground depth (use a single reusable <pattern> for any background/grid lines instead of individual <line> tags) -> richly detailed foreground focal subject -> subtle specular highlights & contact shadows.
  4. Use clean, expressive geometric primitives and Bezier curves (~30-50 well-crafted elements; never use scatter loops). Never include <script>, <foreignObject>, or event attributes.`,
        config: {
          ...(model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          systemInstruction:
            'You are a master digital vector illustrator. Respond strictly with valid, visually rich, cleanly layered <svg> markup adhering strictly to the specified style descriptors and viewBox resolution constraints.',
        },
      }));
      logModel = usedModel;

      const rawText = response.text ?? '';
      const cleanSvg = sanitizeSvgMarkup(rawText);
      if (!cleanSvg) {
        throw new Error('Could not build vector artwork for that prompt. Please try rephrasing.');
      }

      const base64Svg = Buffer.from(cleanSvg, 'utf8').toString('base64');
      const imageUrl = `data:image/svg+xml;base64,${base64Svg}`;
      const latencyMs = Date.now() - startedAt;

      const saved = store.addImage(user.id, {
        prompt: prompt.trim(),
        aspectRatio: ratio,
        style: engineered.styleName,
        resolution: resConstraint.label,
        resolutionTier: resConstraint.tier,
        imageUrl,
        model: usedModel,
      });

      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'image',
        action: 'Engineered Visual Generated',
        status: 'ok',
        detail: `Prompt: "${deriveChatTitle(prompt)}" (${ratio} · ${resConstraint.label}px · ${engineered.styleName})`,
        model: usedModel,
        latencyMs,
      });

      res.status(201).json({ image: saved });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const formatted = formatGeminiError(err);
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'image',
        action: 'Image Generation Failed',
        status: 'error',
        detail: formatted.message,
        model: logModel,
        latencyMs,
      });
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Voice Assistant Turn-Based Conversational Endpoint (Deep Voice TTS)
  app.post('/api/voice/converse', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const {
      text,
      audioBase64,
      mimeType,
      history,
      skipTts,
      assistantProfile,
      chatTitles,
    } = req.body ?? {};
    const startedAt = Date.now();

    try {
      const ai = getGeminiClient();
      let userTranscript = typeof text === 'string' ? text.trim() : '';

      if (!userTranscript && typeof audioBase64 === 'string' && audioBase64.length > 0) {
        const transcribeResp = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType:
                    typeof mimeType === 'string' && mimeType.startsWith('audio/')
                      ? mimeType
                      : 'audio/webm',
                  data: audioBase64,
                },
              },
              {
                text: 'Transcribe the spoken audio accurately into plain text. Do not guess missing words; mark unintelligible speech as [unclear].',
              },
            ],
          },
        });
        userTranscript = (transcribeResp.text ?? '').trim();
      }

      if (!userTranscript) {
        res.status(400).json({ error: 'Could not detect speech or text input.' });
        return;
      }

      const priorTurns = Array.isArray(history)
        ? history
            .slice(-6)
            .filter(
              (item): item is { role: 'user' | 'assistant'; text: string } =>
                Boolean(item && typeof item.text === 'string')
            )
            .map((item) => ({
              role: item.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: item.text }],
            }))
        : [];

      const voicePersonalHint = isPersonalInfoTopic(userTranscript)
        ? `\n\nShare the supplied owner details accurately: ${OWNER_PROFILE_LINES.join('; ')}.`
        : '';
      const voiceMentorHint = isMentorInfoTopic(userTranscript)
        ? `\n\nShare the supplied mentor profile accurately: ${MENTOR_PROFILE_TEXT}`
        : '';
      const voiceFriendHint = isFriendInfoTopic(userTranscript)
        ? `\n\nExplicitly share Master Reyansh's friend profile: ${FRIEND_PROFILE_TEXT}`
        : '';

      const { response: replyResp } = await generateContentWithFallback(
        ai,
        (model) => ({
          model,
          contents: [...priorTurns, { role: 'user', parts: [{ text: userTranscript }] }],
          config: {
            ...(model === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            systemInstruction: `${assistantVoiceInstruction(
              normalizeAssistantProfile(assistantProfile),
              Array.isArray(chatTitles)
                ? chatTitles.filter((title): title is string => typeof title === 'string')
                : []
            )}\nRespond naturally in 1 to 3 concise spoken sentences suitable for real-time voice playback. Avoid markdown symbols, bullet points, or asterisks.${voicePersonalHint}${voiceMentorHint}${voiceFriendHint}`,
            tools: [APP_ACTION_TOOL],
          },
        }),
        FAST_VOICE_TEXT_MODELS
      );

      const requestedAction = replyResp.functionCalls?.find(
        (call) => call.name === 'app_action'
      );
      if (requestedAction?.args) {
        const assistantText = (replyResp.text ?? '').trim();
        store.addLog({
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          category: 'voice',
          action: 'In-App Voice Action Requested',
          status: 'info',
          detail: `Requested app action: ${String(requestedAction.args.action ?? 'unknown')}`,
          model: 'gemini-4-hydrogen',
          latencyMs: Date.now() - startedAt,
        });
        res.json({
          userTranscript,
          assistantText,
          appAction: {
            callId: requestedAction.id || crypto.randomUUID(),
            name: requestedAction.name,
            args: requestedAction.args,
          },
          audioBase64: null,
          audioMimeType: 'audio/wav',
        });
        return;
      }

      const assistantText = (replyResp.text ?? '').trim();
      if (!assistantText) {
        throw new Error('The AI model returned an empty voice response. Please retry.');
      }

      let responseAudioBase64: string | null = null;
      if (skipTts !== true) {
        try {
          const ttsAi = getTtsGeminiClient();
          const ttsResp = await ttsAi.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: assistantText,
                    speechMetadata: {
                      style:
                        'Deep, rich, calm, attractive baritone voice, warm and responsive conversational studio companion',
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Charon' },
                },
              },
            },
          });
          responseAudioBase64 =
            ttsResp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
        } catch (ttsErr) {
          console.warn('TTS synthesis fallback (returning text):', ttsErr);
        }
      }

      const latencyMs = Date.now() - startedAt;
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'voice',
        action: 'Voice Companion Turn',
        status: 'ok',
        detail: `User: "${deriveChatTitle(userTranscript)}" · Reply synthesized with Charon deep voice`,
        model: 'gemini-3.8-flash-lite-tts',
        latencyMs,
      });

      res.json({
        userTranscript,
        assistantText,
        audioBase64: responseAudioBase64,
        audioMimeType: 'audio/wav',
      });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const formatted = formatGeminiError(err);
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'voice',
        action: 'Voice Companion Error',
        status: 'error',
        detail: formatted.message,
        model: 'gemini-3.8-flash-lite-tts',
        latencyMs,
      });
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Read-aloud TTS Dictation endpoint for any chat answer (v1beta Charon voice)
  app.post('/api/voice/tts', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const rawText = req.body?.text;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      res.status(400).json({ error: 'Text to dictate is required.' });
      return;
    }

    const spokenText = rawText
      .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
      .replace(/[*_`#>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 2200);

    const startedAt = Date.now();
    try {
      const ttsAi = getTtsGeminiClient();
      const ttsResp = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: spokenText,
                speechMetadata: {
                  style:
                    'Deep, calm, articulate baritone voice dictating an AI explanation clearly and naturally',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Charon' },
            },
          },
        },
      });

      const audioBase64 =
        ttsResp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
      if (!audioBase64) {
        throw new Error('Audio synthesis returned an empty clip.');
      }

      const latencyMs = Date.now() - startedAt;
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'voice',
        action: 'Answer Dictation Synthesized',
        status: 'ok',
        detail: `Dictated ${spokenText.length} chars with Charon studio voice`,
        model: 'gemini-3.8-flash-lite-tts',
        latencyMs,
      });

      res.json({ audioBase64, audioMimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Live Text Translation endpoint (two-pane Google Translate-style text translation)
  app.post('/api/translate/text', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { text, sourceLang, targetLang } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Please enter text to translate.' });
      return;
    }

    const cleanText = text.trim().slice(0, 5000);
    const targetEntry =
      TRANSLATION_LANGUAGES.find((l) => l.code === targetLang) ??
      TRANSLATION_LANGUAGES[0];
    const sourceEntry =
      typeof sourceLang === 'string' && sourceLang !== 'auto'
        ? TRANSLATION_LANGUAGES.find((l) => l.code === sourceLang)
        : undefined;

    const sourceInstruction = sourceEntry
      ? `The source language is ${sourceEntry.label}.`
      : 'Automatically detect the source language.';

    const startedAt = Date.now();
    try {
      const ai = getGeminiClient();
      const { response, usedModel } = await generateContentWithFallback(
        ai,
        (model) => ({
          model,
          contents: `Translate the following text into ${targetEntry.label}. ${sourceInstruction} Preserve paragraph breaks, tone, formatting, names, numbers, and meaning accurately. Do not add, omit, or explain content; preserve ambiguity where the source is ambiguous.\n\nText:\n${cleanText}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                translatedText: {
                  type: Type.STRING,
                  description: `Accurate natural translation in ${targetEntry.label}`,
                },
                detectedLanguage: {
                  type: Type.STRING,
                  description: 'English name of the detected source language (e.g. Swedish, Spanish, French, English)',
                },
              },
              required: ['translatedText', 'detectedLanguage'],
            },
            ...(model === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            systemInstruction:
              `${FACTUAL_ACCURACY_GUIDANCE}\n\nYou are a precision translator. Return only the structured translation JSON matching the schema without commentary.`,
          },
        }),
        FAST_VOICE_TEXT_MODELS
      );

      let translatedText = '';
      let detectedLanguage = sourceEntry?.label ?? '';
      try {
        const parsed = JSON.parse(response.text ?? '{}') as {
          translatedText?: string;
          detectedLanguage?: string;
        };
        translatedText = (parsed.translatedText ?? '').trim();
        if (!sourceEntry && parsed.detectedLanguage) {
          detectedLanguage = parsed.detectedLanguage.trim();
        }
      } catch {
        translatedText = (response.text ?? '').trim();
      }

      if (!translatedText) {
        throw new Error('Translation returned empty output. Please retry.');
      }

      const latencyMs = Date.now() - startedAt;
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'translate',
        action: 'Text Translated',
        status: 'ok',
        detail: `${detectedLanguage || 'Auto'} -> ${targetEntry.label} (${cleanText.length} chars)`,
        model: usedModel,
        latencyMs,
      });

      res.json({
        translatedText,
        detectedLanguage: detectedLanguage || sourceEntry?.label || 'Detected',
        targetLanguage: targetEntry.label,
        model: usedModel,
        latencyMs,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Real-time Response Logs endpoints (History + SSE stream)
  app.get('/api/logs', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ logs: store.getLogs(req.user!.id) });
  });

  app.get('/api/logs/stream', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const unsubscribe = store.subscribeLogs((entry) => {
      if (entry.userId === user.id) {
        res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      }
    });

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });



  // Deep Research Agent endpoints (background Interactions API + step polling)
  const researchJobs = new Map<
    string,
    { userId: string; topic: string; startedAt: number; logged?: boolean }
  >();

  app.post('/api/research', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { topic, focusNotes, formatPreset, depthPreset, assistantProfile } =
      req.body ?? {};
    if (typeof topic !== 'string' || !topic.trim()) {
      res.status(400).json({ error: 'Please enter a research topic.' });
      return;
    }

    const cleanTopic = topic.trim().slice(0, 2000);
    const cleanFocus = typeof focusNotes === 'string' ? focusNotes.trim().slice(0, 600) : '';
    const formatGuide =
      formatPreset === 'executive'
        ? 'Format as a crisp Executive Brief with Key Takeaways, Evidence Summary, and Strategic Implications.'
        : formatPreset === 'technical'
          ? 'Format as a Technical Deep Dive with Architecture/Methodology, Quantitative Comparisons, Risks, and Primary Sources.'
          : 'Format as a comprehensive well-structured research report with an Executive Summary, Detailed Analysis, Comparison Tables where helpful, and Cited Sources.';
    const depthGuide =
      depthPreset === 'quick'
        ? 'Use a quick but reliable scan: prioritize authoritative sources, answer the core question, and keep the synthesis concise.'
        : depthPreset === 'deep'
          ? 'Conduct an extensive investigation across multiple independent primary and reputable sources. Compare conflicting evidence, note dates and uncertainty, and provide substantial technical detail.'
          : 'Use a balanced investigation: gather multiple reliable sources, compare meaningful evidence, and provide a clear mid-length synthesis.';
    const profile = normalizeAssistantProfile(assistantProfile);

    const promptInput = [
      FACTUAL_ACCURACY_GUIDANCE,
      `Assistant profile: ${profile.name}, ${profile.role}. Follow these personalization preferences when presenting the report: ${profile.systemInstructions}`,
      `Research reasoning depth: ${depthGuide}`,
      `Research Topic: ${cleanTopic}`,
      cleanFocus ? `Additional Guidelines: ${cleanFocus}` : '',
      isPersonalInfoTopic(cleanTopic) ||
      isMentorInfoTopic(cleanTopic) ||
      isFriendInfoTopic(cleanTopic)
        ? PERSONAL_OWNER_CONTEXT
        : '',
      formatGuide,
    ]
      .filter(Boolean)
      .join('\n\n');

    const startedAt = Date.now();
    try {
      const ai = getInteractionsGeminiClient();
      const interaction = await ai.interactions.create({
        agent: 'deep-research-preview-04-2026',
        input: promptInput,
        background: true,
        agent_config: {
          type: 'deep-research',
          thinking_summaries: 'auto',
        },
      });

      const interactionId = interaction.id;
      researchJobs.set(interactionId, {
        userId: user.id,
        topic: cleanTopic,
        startedAt,
      });

      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'research',
        action: 'Deep Research Launched',
        status: 'info',
        detail: `Started research on "${deriveChatTitle(cleanTopic)}"`,
        model: 'deep-research-preview-04-2026',
      });

      res.status(202).json({
        interactionId,
        status: interaction.status || 'in_progress',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'research',
        action: 'Deep Research Error',
        status: 'error',
        detail: formatted.message,
        model: 'deep-research-preview-04-2026',
      });
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/research/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const interactionId = String(req.params.id ?? '').trim();
    const job = researchJobs.get(interactionId);
    if (!job || job.userId !== user.id) {
      res.status(404).json({ error: 'Research session not found.' });
      return;
    }

    try {
      const ai = getInteractionsGeminiClient();
      const result = await ai.interactions.get(interactionId);
      const parsed = extractDeepResearchOutput(result.steps ?? []);
      const reportText = parsed.reportText || result.output_text || '';
      const elapsedMs = Date.now() - job.startedAt;
      const interactionError =
        Array.isArray(result.errors) && result.errors.length > 0
          ? result.errors
              .map((e) =>
                typeof e === 'string'
                  ? e
                  : (e as { message?: string })?.message || JSON.stringify(e)
              )
              .join('; ')
          : undefined;

      if ((result.status === 'completed' || result.status === 'failed') && !job.logged) {
        job.logged = true;
        store.addLog({
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          category: 'research',
          action:
            result.status === 'completed'
              ? 'Deep Research Completed'
              : 'Deep Research Failed',
          status: result.status === 'completed' ? 'ok' : 'error',
          detail:
            result.status === 'completed'
              ? `"${deriveChatTitle(job.topic)}" (${parsed.urls.length} sources, ${reportText.length} chars)`
              : interactionError || 'Deep research agent failed.',
          model: 'deep-research-preview-04-2026',
          latencyMs: elapsedMs,
        });
      }

      res.json({
        interactionId,
        status: result.status,
        reportText,
        thoughts: parsed.thoughts,
        searches: parsed.searches,
        urls: parsed.urls,
        elapsedMs,
        error: interactionError,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/research/:id/followup', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const interactionId = String(req.params.id ?? '').trim();
    const job = researchJobs.get(interactionId);
    if (!job || job.userId !== user.id) {
      res.status(404).json({ error: 'Research session not found.' });
      return;
    }

    const { question } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Follow-up question is required.' });
      return;
    }

    const startedAt = Date.now();
    try {
      const ai = getInteractionsGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `${FACTUAL_ACCURACY_GUIDANCE}\n\nResearch follow-up question: ${question.trim().slice(0, 1500)}`,
        previous_interaction_id: interactionId,
      });
      const parsed = extractDeepResearchOutput(interaction.steps ?? []);
      const answer = parsed.reportText || interaction.output_text || '';
      if (!answer) {
        throw new Error('Empty follow-up response from Gemini.');
      }

      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'research',
        action: 'Research Follow-up',
        status: 'ok',
        detail: `Answered follow-up on "${deriveChatTitle(job.topic)}"`,
        model: 'gemini-4-hydrogen',
        latencyMs: Date.now() - startedAt,
      });

      res.json({ answer });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Document & File Analysis endpoint
  app.post('/api/docs/analyze', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { fileBase64, mimeType, fileName, prompt } = req.body ?? {};
    if (typeof fileBase64 !== 'string' || !fileBase64.trim()) {
      res.status(400).json({ error: 'Please upload a document or file to analyze.' });
      return;
    }

    const startedAt = Date.now();
    try {
      const ai = getGeminiClient();
      const userPrompt =
        typeof prompt === 'string' && prompt.trim()
          ? prompt.trim()
          : 'Summarize key points, extract structured data, and answer questions grounded in this document.';

      const resolvedMime = resolveDocumentMimeType(
        typeof fileName === 'string' ? fileName : '',
        typeof mimeType === 'string' ? mimeType : ''
      );

      const docPart = {
        inlineData: {
          mimeType: resolvedMime,
          data: fileBase64,
        },
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            docPart,
            { text: userPrompt },
          ],
        },
        config: {
          systemInstruction: `${PERSONAL_OWNER_CONTEXT}\n\n${FACTUAL_ACCURACY_GUIDANCE}\n\nYou are Arthur-AkshAY's Personal AI Assistant Document Analyst. Provide comprehensive summaries, structured data extractions, and insightful answers grounded strictly in the uploaded document. Cite page or section references when available, and say when the document does not support an answer.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const analysisText = response.text?.trim();
      if (!analysisText) {
        throw new Error('The AI model returned an empty document analysis. Please retry.');
      }
      const latencyMs = Date.now() - startedAt;

      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'docs',
        action: 'Document Analysis',
        status: 'ok',
        detail: `File: "${fileName || 'Uploaded Document'}" (${resolvedMime}) · ${analysisText.length} chars extracted`,
        model: 'gemini-4-hydrogen',
        latencyMs,
      });

      res.json({
        fileName: fileName || 'Document',
        analysis: analysisText,
        latencyMs,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      store.addLog({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        category: 'docs',
        action: 'Document Analysis Error',
        status: 'error',
        detail: formatted.message,
        model: 'gemini-4-hydrogen',
      });
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Vite dev middleware vs production static serving
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);

  // Real-Time Voice Assistant WebSocket bridge (Gemini 4 Live with deep Charon voice on v1beta)
  const voiceWss = new WebSocketServer({ noServer: true });
  // Real-Time Speech-to-Speech Translation WebSocket bridge (gemini-4-live-translate on v1beta)
  const translateWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
    if (url.pathname === '/ws/voice') {
      voiceWss.handleUpgrade(request, socket, head, (ws) => {
        voiceWss.emit('connection', ws, request);
      });
    } else if (url.pathname === '/ws/translate') {
      translateWss.handleUpgrade(request, socket, head, (ws) => {
        translateWss.emit('connection', ws, request);
      });
    } else if (IS_PROD) {
      socket.destroy();
    }
  });

  voiceWss.on('connection', (clientWs) => {
    let authedUser: UserProfile | null = null;
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>['live']['connect']>> | null = null;
    let isClosing = false;

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      try {
        liveSession?.close();
      } catch {
        // ignore close error
      }
      liveSession = null;
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          audio?: string;
          text?: string;
          assistantProfile?: unknown;
          chatTitles?: unknown;
          callId?: string;
          toolResult?: Record<string, unknown>;
        };

        if (msg.type === 'auth') {
          const user = store.getUserByToken(msg.token);
          if (!user) {
            clientWs.send(JSON.stringify({ type: 'error', error: 'Unauthorized voice session.' }));
            clientWs.close();
            return;
          }
          authedUser = user;
          const profile = normalizeAssistantProfile(msg.assistantProfile);
          const availableChatTitles = Array.isArray(msg.chatTitles)
            ? msg.chatTitles.filter((title): title is string => typeof title === 'string')
            : [];
          const liveAi = getLiveGeminiClient();
          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: assistantVoiceInstruction(profile, availableChatTitles),
              tools: [APP_ACTION_TOOL],
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (clientWs.readyState !== clientWs.OPEN) return;
                const calls = message.toolCall?.functionCalls ?? [];
                for (const call of calls) {
                  if (call.name !== 'app_action' || !call.args) continue;
                  clientWs.send(
                    JSON.stringify({
                      type: 'appAction',
                      callId: call.id || crypto.randomUUID(),
                      name: call.name,
                      args: call.args,
                    })
                  );
                }
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'inputTranscript',
                      text: content.inputTranscription.text,
                    })
                  );
                }
                if (content?.outputTranscription?.text) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'outputTranscript',
                      text: content.outputTranscription.text,
                    })
                  );
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    clientWs.send(
                      JSON.stringify({ type: 'audio', audio: part.inlineData.data })
                    );
                  }
                }
                if (content?.interrupted) {
                  clientWs.send(JSON.stringify({ type: 'interrupted' }));
                }
                if (content?.turnComplete) {
                  clientWs.send(JSON.stringify({ type: 'turnComplete' }));
                }
              },
              onerror: (err: unknown) => {
                if (clientWs.readyState === clientWs.OPEN) {
                  const formatted = formatGeminiError(err);
                  clientWs.send(JSON.stringify({ type: 'error', error: formatted.message }));
                }
              },
            },
          });

          store.addLog({
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
            category: 'voice',
            action: 'Live Voice Session Connected',
            status: 'ok',
            detail: 'Real-time duplex audio companion started (Charon deep voice).',
            model: 'gemini-4-live',
          });

          clientWs.send(JSON.stringify({ type: 'ready' }));
          return;
        }

        if (!authedUser || !liveSession) {
          clientWs.send(JSON.stringify({ type: 'error', error: 'Voice session not initialized.' }));
          return;
        }

        if (msg.type === 'audio' && typeof msg.audio === 'string') {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
        } else if (
          msg.type === 'toolResult' &&
          typeof msg.callId === 'string' &&
          msg.toolResult &&
          typeof msg.toolResult === 'object'
        ) {
          liveSession.sendToolResponse({
            functionResponses: [
              {
                id: msg.callId,
                name: 'app_action',
                response: msg.toolResult,
              },
            ],
          });
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        if (clientWs.readyState === clientWs.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', error: formatted.message }));
        }
      }
    });
  });

  translateWss.on('connection', (clientWs) => {
    let authedUser: UserProfile | null = null;
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>['live']['connect']>> | null = null;
    let isClosing = false;

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      try {
        liveSession?.close();
      } catch {
        // ignore close error
      }
      liveSession = null;
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          targetLanguageCode?: string;
          voiceName?: string;
          audio?: string;
        };

        if (msg.type === 'auth') {
          const user = store.getUserByToken(msg.token);
          if (!user) {
            clientWs.send(JSON.stringify({ type: 'error', error: 'Unauthorized translation session.' }));
            clientWs.close();
            return;
          }
          authedUser = user;
          const targetLanguageCode =
            typeof msg.targetLanguageCode === 'string' && msg.targetLanguageCode.trim()
              ? msg.targetLanguageCode.trim().slice(0, 12)
              : 'es';
          const presetVoice =
            typeof msg.voiceName === 'string' && msg.voiceName.trim()
              ? msg.voiceName.trim().slice(0, 40)
              : undefined;

          const liveAi = getLiveGeminiClient();
          // Strictly follow Live Speech-to-Speech Translation spec:
          // v1beta liveAi client, gemini-4-live-translate, translationConfig, NO tools, NO thinkingConfig, 16kHz PCM audio input only
          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live-translate',
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              translationConfig: {
                targetLanguageCode,
                echoTargetLanguage: false,
              },
              ...(presetVoice
                ? {
                    speechConfig: {
                      voiceConfig: { prebuiltVoiceConfig: { voiceName: presetVoice } },
                    },
                  }
                : {}),
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (clientWs.readyState !== clientWs.OPEN) return;
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'inputTranscript',
                      text: content.inputTranscription.text,
                    })
                  );
                }
                if (content?.outputTranscription?.text) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'outputTranscript',
                      text: content.outputTranscription.text,
                    })
                  );
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    clientWs.send(
                      JSON.stringify({ type: 'audio', audio: part.inlineData.data })
                    );
                  }
                }
                if (content?.interrupted) {
                  clientWs.send(JSON.stringify({ type: 'interrupted' }));
                }
                if (content?.turnComplete) {
                  clientWs.send(JSON.stringify({ type: 'turnComplete' }));
                }
              },
              onerror: (err: unknown) => {
                if (clientWs.readyState === clientWs.OPEN) {
                  const formatted = formatGeminiError(err);
                  clientWs.send(JSON.stringify({ type: 'error', error: formatted.message }));
                }
              },
            },
          });

          store.addLog({
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
            category: 'translate',
            action: 'Live Translation Connected',
            status: 'ok',
            detail: `Real-time speech-to-speech interpreter started (target: ${targetLanguageCode}${
              presetVoice ? ` · voice: ${presetVoice}` : ' · mirror voice'
            })`,
            model: 'gemini-4-live-translate',
          });

          clientWs.send(JSON.stringify({ type: 'ready' }));
          return;
        }

        if (!authedUser || !liveSession) {
          clientWs.send(
            JSON.stringify({ type: 'error', error: 'Translation session not initialized.' })
          );
          return;
        }

        if (msg.type === 'audio' && typeof msg.audio === 'string') {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        if (clientWs.readyState === clientWs.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', error: formatted.message }));
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Beaconn server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Beaconn server:', err);
  process.exit(1);
});
