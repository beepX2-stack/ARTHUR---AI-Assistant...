export type PermissionStateValue = 'granted' | 'denied' | 'unavailable' | 'pending';

export interface UserPermissions {
  camera: PermissionStateValue;
  microphone: PermissionStateValue;
  completedAt: string | null;
  deviceSummary?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'admin';
  permissions: UserPermissions;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageDataUrl?: string;
  model?: string;
  latencyMs?: number;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  userId: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
  createdAt: string;
}

export type LogCategory =
  | 'auth'
  | 'permissions'
  | 'chat'
  | 'voice'
  | 'translate'
  | 'research'
  | 'docs'
  | 'image'
  | 'gps';

export interface ResponseLogEntry {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  category: LogCategory;
  action: string;
  status: 'ok' | 'error' | 'info';
  detail: string;
  model?: string;
  latencyMs?: number;
  metadata?: Record<string, string | number | boolean | null>;
  timestamp: string;
}

export type ImageAspectRatio = '1:1' | '16:9' | '4:3' | '3:4';

export type ImageResolutionTier = '1024px' | '1536px' | '2048px';

export interface ImageResolutionConstraint {
  tier: ImageResolutionTier;
  label: string;
  width: number;
  height: number;
}

export interface GeneratedImageRecord {
  id: string;
  userId: string;
  prompt: string;
  aspectRatio: ImageAspectRatio;
  style?: string;
  resolution?: string;
  resolutionTier?: ImageResolutionTier;
  imageUrl: string;
  model: string;
  createdAt: string;
}

export type WorkspaceTab =
  | 'chat'
  | 'translate'
  | 'images'
  | 'research'
  | 'maps'
  | 'game'
  | 'docs'
  | 'logs';

export type VoiceCompanionState = 'idle' | 'listening' | 'processing' | 'speaking';

export type AssistantReasoningDepth = 'quick' | 'balanced' | 'deep';

export type AssistantAvatarStyle = 'holographic' | 'nebula' | 'pulse';

export type AssistantAccent = 'cyan' | 'indigo' | 'violet' | 'emerald';

export interface AssistantProfile {
  name: string;
  role: string;
  systemInstructions: string;
  reasoningDepth: AssistantReasoningDepth;
  avatarStyle: AssistantAvatarStyle;
  accent: AssistantAccent;
}

export type AssistantAction =
  | { callId: string; action: 'navigate'; destination: WorkspaceTab }
  | { callId: string; action: 'new_chat' }
  | { callId: string; action: 'send_chat_message'; prompt: string }
  | {
      callId: string;
      action: 'start_research';
      topic: string;
      focusNotes?: string;
      formatPreset?: 'comprehensive' | 'executive' | 'technical';
      depthPreset?: AssistantReasoningDepth;
    }
  | { callId: string; action: 'generate_image'; prompt: string }
  | {
      callId: string;
      action: 'translate_text';
      text: string;
      targetLanguage: string;
    }
  | { callId: string; action: 'open_documents' }
  | { callId: string; action: 'start_game' }
  | { callId: string; action: 'open_logs' }
  | { callId: string; action: 'delete_chat'; title: string }
  | { callId: string; action: 'switch_chat'; title: string };

export interface AssistantActionResult {
  success: boolean;
  message: string;
}
