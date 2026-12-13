import type {
  AssistantAction,
  AssistantAccent,
  AssistantAvatarStyle,
  AssistantProfile,
  AssistantReasoningDepth,
  WorkspaceTab,
} from '../types';

export const ASSISTANT_PROFILE_STORAGE_KEY = 'arthur-assistant-profile';

export const DEFAULT_ASSISTANT_PROFILE: AssistantProfile = {
  name: 'Arthur',
  role: 'Personal AI Assistant',
  systemInstructions:
    'You are calm, capable, and friendly. Give clear, structured, accurate answers without unnecessary filler. Use concise responses for voice, and complete requested actions inside the app when possible.',
  reasoningDepth: 'balanced',
  avatarStyle: 'holographic',
  accent: 'cyan',
};

const WORKSPACE_TABS = new Set<WorkspaceTab>([
  'chat',
  'translate',
  'images',
  'research',
  'maps',
  'game',
  'docs',
  'logs',
]);

export function normalizeAssistantProfile(value: unknown): AssistantProfile {
  if (!value || typeof value !== 'object') return { ...DEFAULT_ASSISTANT_PROFILE };
  const input = value as Record<string, unknown>;
  const reasoningDepth: AssistantReasoningDepth =
    input.reasoningDepth === 'quick' || input.reasoningDepth === 'deep'
      ? input.reasoningDepth
      : 'balanced';
  const avatarStyle: AssistantAvatarStyle =
    input.avatarStyle === 'nebula' || input.avatarStyle === 'pulse'
      ? input.avatarStyle
      : 'holographic';
  const accent: AssistantAccent =
    input.accent === 'indigo' ||
    input.accent === 'violet' ||
    input.accent === 'emerald'
      ? input.accent
      : 'cyan';

  return {
    name:
      typeof input.name === 'string' && input.name.trim()
        ? input.name.trim().slice(0, 40)
        : DEFAULT_ASSISTANT_PROFILE.name,
    role:
      typeof input.role === 'string' && input.role.trim()
        ? input.role.trim().slice(0, 80)
        : DEFAULT_ASSISTANT_PROFILE.role,
    systemInstructions:
      typeof input.systemInstructions === 'string'
        ? input.systemInstructions.trim().slice(0, 4000)
        : DEFAULT_ASSISTANT_PROFILE.systemInstructions,
    reasoningDepth,
    avatarStyle,
    accent,
  };
}

export function readAssistantProfile(): AssistantProfile {
  try {
    const stored = window.localStorage.getItem(ASSISTANT_PROFILE_STORAGE_KEY);
    return stored
      ? normalizeAssistantProfile(JSON.parse(stored))
      : { ...DEFAULT_ASSISTANT_PROFILE };
  } catch {
    return { ...DEFAULT_ASSISTANT_PROFILE };
  }
}

export function parseAssistantAction(
  callId: string,
  name: string,
  args: unknown
): AssistantAction | null {
  if (!args || typeof args !== 'object') return null;
  const input = args as Record<string, unknown>;
  const actionName =
    name === 'app_action' && typeof input.action === 'string'
      ? input.action
      : name;
  const text = (key: string, limit = 2000) =>
    typeof input[key] === 'string' ? input[key].trim().slice(0, limit) : '';

  switch (actionName) {
    case 'navigate': {
      const destination = input.destination;
      return typeof destination === 'string' &&
        WORKSPACE_TABS.has(destination as WorkspaceTab)
        ? { callId, action: 'navigate', destination: destination as WorkspaceTab }
        : null;
    }
    case 'new_chat':
      return { callId, action: 'new_chat' };
    case 'send_chat_message':
      return text('prompt')
        ? { callId, action: 'send_chat_message', prompt: text('prompt') }
        : null;
    case 'start_research': {
      const topic = text('topic');
      if (!topic) return null;
      const formatPreset =
        input.formatPreset === 'executive' || input.formatPreset === 'technical'
          ? input.formatPreset
          : 'comprehensive';
      const depthPreset: AssistantReasoningDepth =
        input.depthPreset === 'quick' || input.depthPreset === 'deep'
          ? input.depthPreset
          : 'balanced';
      return {
        callId,
        action: 'start_research',
        topic,
        focusNotes: text('focusNotes', 600),
        formatPreset,
        depthPreset,
      };
    }
    case 'generate_image':
      return text('prompt')
        ? { callId, action: 'generate_image', prompt: text('prompt', 1200) }
        : null;
    case 'translate_text': {
      const textToTranslate = text('text', 5000);
      const targetLanguage = text('targetLanguage', 40);
      return textToTranslate && targetLanguage
        ? {
            callId,
            action: 'translate_text',
            text: textToTranslate,
            targetLanguage,
          }
        : null;
    }
    case 'open_documents':
      return { callId, action: 'open_documents' };
    case 'start_game':
      return { callId, action: 'start_game' };
    case 'open_logs':
      return { callId, action: 'open_logs' };
    case 'delete_chat':
    case 'switch_chat': {
      const title = text('title', 120);
      return title ? { callId, action: actionName, title } : null;
    }
    default:
      return null;
  }
}

export function requiresActionConfirmation(action: AssistantAction): boolean {
  return (
    action.action === 'start_research' ||
    action.action === 'generate_image' ||
    action.action === 'delete_chat'
  );
}

export function describeAssistantAction(action: AssistantAction): string {
  switch (action.action) {
    case 'start_research':
      return `Start Extensive Research on “${action.topic}”?`;
    case 'generate_image':
      return `Generate an image for “${action.prompt}”?`;
    case 'delete_chat':
      return `Delete the chat “${action.title}”? This cannot be undone.`;
    default:
      return '';
  }
}
