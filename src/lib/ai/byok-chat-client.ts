/**
 * Pure client for opt-in BYOK / local Ollama chat in `/ia`.
 * Phase 0 typed seam — full implementation and TDD suite owned by Worker 1.
 */

import type {
  ByokChatRequest,
  ByokChatResponse,
  OllamaConnectionResult,
} from './byok-chat-contracts';

export function extractActionPatchJson(_assistantText: string): string | null {
  return null;
}

export async function testOllamaConnection(
  _endpoint?: string,
  _fetchImpl?: typeof fetch,
): Promise<OllamaConnectionResult> {
  return { ok: false, models: [], error: 'Not yet implemented.' };
}

export async function sendByokChatMessage(
  _request: ByokChatRequest,
  _fetchImpl?: typeof fetch,
): Promise<ByokChatResponse> {
  throw new Error('sendByokChatMessage not yet implemented.');
}
