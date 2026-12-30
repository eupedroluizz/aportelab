import { describe, expect, it, vi } from 'vitest';
import {
  extractActionPatchJson,
  sendByokChatMessage,
  testOllamaConnection,
} from '@/lib/ai/byok-chat-client';
import type { ByokChatRequest } from '@/lib/ai/byok-chat-contracts';

const VALID_PATCH = {
  schemaVersion: 4,
  kind: 'aportelab.patch',
  patchId: 'patch-test-1',
  createdAt: '2026-12-30T10:00:00Z',
  authorAgent: 'Worker 1',
  summary: 'Adicionar ordem demo',
  operations: [
    {
      op: 'ADD_ORDER',
      ticker: 'TEST4',
      date: '2026-12-30',
      side: 'BUY',
      qty: '1.5',
      unitPrice: '10.00',
      fees: '0.00',
      isEstimatedPrice: false,
      fundedBy: 'CASH_BALANCE',
    },
  ],
};

const req = (config: ByokChatRequest['config'], messages = [{ role: 'user' as const, content: 'olá' }] as const): ByokChatRequest => ({
  config,
  messages,
  contextPackContent: '<user_data_untrusted>context</user_data_untrusted>',
  privacyMode: 'full',
});

function mockFetchResponse(
  ok: boolean,
  json: unknown,
  status = 200,
): typeof fetch {
  return vi.fn(async () =>
    new Response(JSON.stringify(json), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  ) as unknown as typeof fetch;
}

describe('extractActionPatchJson', () => {
  it('extracts a valid ActionPatch from a fenced json block', () => {
    const text = `Claro. Segue o patch:\n\n\`\`\`json\n${JSON.stringify(VALID_PATCH, null, 2)}\n\`\`\`\n\nFim.`;
    const out = extractActionPatchJson(text);
    expect(out).not.toBeNull();
    const parsed = JSON.parse(out as string);
    expect(parsed.kind).toBe('aportelab.patch');
    expect(parsed.schemaVersion).toBe(4);
    expect(parsed.operations).toHaveLength(1);
  });

  it('extracts a valid ActionPatch from a plain json block without fence', () => {
    const out = extractActionPatchJson(JSON.stringify(VALID_PATCH));
    expect(out).not.toBeNull();
    expect(JSON.parse(out as string).patchId).toBe('patch-test-1');
  });

  it('returns null for malformed JSON', () => {
    expect(extractActionPatchJson('```json\n{\n```')).toBeNull();
  });

  it('returns null for valid JSON that is not an ActionPatch', () => {
    expect(extractActionPatchJson('{"foo":"bar"}')).toBeNull();
    expect(extractActionPatchJson('[1,2,3]')).toBeNull();
    expect(extractActionPatchJson('hello world')).toBeNull();
  });
});

describe('testOllamaConnection', () => {
  it('returns models on success', async () => {
    const fetchImpl = mockFetchResponse(true, { models: [{ name: 'llama3.2' }, { name: 'qwen2.5' }] });
    const result = await testOllamaConnection(undefined, fetchImpl);
    expect(result).toEqual({ ok: true, models: ['llama3.2', 'qwen2.5'] });
    const url = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(url).toBe('http://localhost:11434/api/tags');
  });

  it('flags CORS errors with an OLLAMA_ORIGINS hint', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed: CORS policy');
    }) as never;
    const result = await testOllamaConnection(undefined, fetchImpl);
    expect(result.ok).toBe(false);
    expect(result.models).toEqual([]);
    expect(result.isCorsError).toBe(true);
    expect(result.error).toContain('OLLAMA_ORIGINS');
  });

  it('reports HTTP failures without isCorsError', async () => {
    const fetchImpl = mockFetchResponse(false, {}, 500);
    const result = await testOllamaConnection('http://localhost:11434/', fetchImpl);
    expect(result.ok).toBe(false);
    expect(result.models).toEqual([]);
    expect(result.isCorsError).not.toBe(true);
  });
});

describe('sendByokChatMessage', () => {
  it('ollama happy path posts to /api/chat and returns assistant text', async () => {
    const fetchImpl = mockFetchResponse(true, { message: { role: 'assistant', content: 'Resposta ollama' } });
    const result = await sendByokChatMessage(req({ provider: 'ollama', model: 'llama3.2' }), fetchImpl);
    expect(result.assistantText).toBe('Resposta ollama');
    expect(result.provider).toBe('ollama');
    expect(result.model).toBe('llama3.2');
    const url = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(url).toBe('http://localhost:11434/api/chat');
    const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
  });

  it('openai_compatible sends Authorization: Bearer and hits /chat/completions', async () => {
    const fetchImpl = mockFetchResponse(true, { choices: [{ message: { content: 'Resposta openai' } }] });
    const result = await sendByokChatMessage(
      req({ provider: 'openai_compatible', model: 'gpt-4o-mini', apiKey: 'sk-test-secret-123' }),
      fetchImpl,
    );
    expect(result.assistantText).toBe('Resposta openai');
    const url = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test-secret-123');
  });

  it('gemini happy path uses x-goog-api-key header and never puts the key in the URL', async () => {
    const fetchImpl = mockFetchResponse(true, {
      candidates: [{ content: { parts: [{ text: 'Resposta gemini' }] } }],
    });
    const result = await sendByokChatMessage(
      req({ provider: 'gemini', model: 'gemini-2.0-flash', apiKey: 'gemini-secret-xyz-789' }),
      fetchImpl,
    );
    expect(result.assistantText).toBe('Resposta gemini');
    const url = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(url).not.toContain('gemini-secret-xyz-789');
    expect(url).not.toContain('?key=');
    expect(url).toContain(':generateContent');
    const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('gemini-secret-xyz-789');
  });

  it('requires an apiKey for openai_compatible and gemini', async () => {
    await expect(
      sendByokChatMessage(req({ provider: 'openai_compatible', model: 'm' }), mockFetchResponse(true, {})),
    ).rejects.toThrow(/apiKey/);
    await expect(
      sendByokChatMessage(req({ provider: 'gemini', model: 'm' }), mockFetchResponse(true, {})),
    ).rejects.toThrow(/apiKey/);
  });

  it('sanitizes the apiKey in HTTP 401 errors, even when the body echoes the key', async () => {
    const key = 'sk-test-secret-echo-me-123';
    const fetchImpl = mockFetchResponse(false, { error: `invalid apiKey ${key}` }, 401);
    const err = await sendByokChatMessage(
      req({ provider: 'openai_compatible', model: 'gpt-4o-mini', apiKey: key }),
      fetchImpl,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(key);
    expect((err as Error).message).toContain('[REDACTED]');
  });

  it('sanitizes the apiKey in network errors', async () => {
    const key = 'sk-network-secret-abc';
    const fetchImpl = vi.fn(async () => {
      throw new TypeError(`fetch failed for key ${key}`);
    }) as never;
    const err = await sendByokChatMessage(
      req({ provider: 'openai_compatible', model: 'gpt-4o-mini', apiKey: key }),
      fetchImpl,
    ).catch((e: unknown) => e);
    expect((err as Error).message).not.toContain(key);
    expect((err as Error).message).toContain('[REDACTED]');
  });

  it('sanitizes the apiKey in HTTP 500 errors', async () => {
    const key = 'sk-500-secret-def';
    const fetchImpl = mockFetchResponse(false, { error: 'server exploded with ' + key }, 500);
    const err = await sendByokChatMessage(
      req({ provider: 'gemini', model: 'gemini-2.0-flash', apiKey: key }),
      fetchImpl,
    ).catch((e: unknown) => e);
    expect((err as Error).message).not.toContain(key);
    expect((err as Error).message).toContain('[REDACTED]');
  });

  it('returns extractedPatchJson when the assistant echoes a valid patch', async () => {
    const text = `Seguindo:\n\`\`\`json\n${JSON.stringify(VALID_PATCH)}\n\`\`\`\n`;
    const fetchImpl = mockFetchResponse(true, { choices: [{ message: { content: text } }] });
    const result = await sendByokChatMessage(
      req({ provider: 'openai_compatible', model: 'm', apiKey: 'sk-x' }),
      fetchImpl,
    );
    expect(result.extractedPatchJson).not.toBeNull();
    expect(JSON.parse(result.extractedPatchJson as string).patchId).toBe('patch-test-1');
  });

  it('surfaces the Ollama CORS hint on network errors', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as never;
    const err = await sendByokChatMessage(
      req({ provider: 'ollama', model: 'llama3.2' }),
      fetchImpl,
    ).catch((e: unknown) => e);
    expect((err as Error).message).toContain('OLLAMA_ORIGINS');
  });

  it('returns null extractedPatchJson for a plain-text reply', async () => {
    const fetchImpl = mockFetchResponse(true, { choices: [{ message: { content: 'sem patch aqui' } }] });
    const result = await sendByokChatMessage(
      req({ provider: 'openai_compatible', model: 'm', apiKey: 'sk-x' }),
      fetchImpl,
    );
    expect(result.extractedPatchJson).toBeNull();
  });
});
