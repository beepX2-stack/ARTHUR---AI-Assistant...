import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;
let cachedV1BetaClient: GoogleGenAI | null = null;

function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check Settings > Secrets.'
    );
  }
  return apiKey;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

// Live API, Deep Research Interactions, and TTS features require v1beta.
export function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedV1BetaClient) {
    cachedV1BetaClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedV1BetaClient;
}

export const getInteractionsGeminiClient = getLiveGeminiClient;
export const getTtsGeminiClient = getLiveGeminiClient;
