/**
 * Frozen v1.2d contracts for the opt-in internal BYOK / local Ollama chat.
 *
 * Security & compliance guarantees:
 * - `apiKey` lives exclusively in React RAM state and must NEVER be persisted
 *   to localStorage, sessionStorage, IndexedDB, cookies, URLs, or error logs.
 * - The chat never mutates IndexedDB directly; any proposed portfolio change
 *   is returned as an `extractedPatchJson` string for human-in-the-loop review
 *   inside `ActionPatchPanel` / `PatchDiffModal`.
 */

import type { ContextPackPrivacyMode } from '@/lib/ai/context-pack';

export type ByokProviderId = 'ollama' | 'openai_compatible' | 'gemini';

export const DEFAULT_OLLAMA_ENDPOINT = 'http://localhost:11434';
export const DEFAULT_OPENAI_COMPATIBLE_ENDPOINT = 'https://api.openai.com/v1';

export interface ByokChatConfig {
  provider: ByokProviderId;
  endpoint?: string;
  model: string;
  /** RAM-only API key (optional for Ollama). NEVER persist or log. */
  apiKey?: string;
}

export interface ByokChatMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
}

export interface ByokChatRequest {
  config: ByokChatConfig;
  messages: readonly ByokChatMessage[];
  contextPackContent: string;
  privacyMode: ContextPackPrivacyMode;
  signal?: AbortSignal;
}

export interface ByokChatResponse {
  assistantText: string;
  extractedPatchJson: string | null;
  provider: ByokProviderId;
  model: string;
}

export interface OllamaConnectionResult {
  ok: boolean;
  models: string[];
  error?: string;
  isCorsError?: boolean;
}
