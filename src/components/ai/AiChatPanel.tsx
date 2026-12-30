'use client';

import * as React from 'react';
import { Bot, FileCheck2, MessageCircle, Send, Shield, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { redactMoneyText } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useZenMode } from '@/hooks/useZenMode';
import {
  sendByokChatMessage,
  testOllamaConnection,
} from '@/lib/ai/byok-chat-client';
import {
  type ByokChatConfig,
  type ByokChatResponse,
  type ByokProviderId,
  DEFAULT_OLLAMA_ENDPOINT,
  DEFAULT_OPENAI_COMPATIBLE_ENDPOINT,
} from '@/lib/ai/byok-chat-contracts';
import {
  type ContextPackPrivacyMode,
  generateContextPack,
} from '@/lib/ai/context-pack';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  extractedPatchJson?: string | null;
}

interface OllamaModelsState {
  loading: boolean;
  models: string[];
  error?: string;
  isCorsError?: boolean;
}

export interface AiChatPanelProps {
  onProposePatch?: (patchJson: string) => void;
}

export function AiChatPanel({ onProposePatch }: AiChatPanelProps) {
  const { portfolio, market, evaluation } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const [preferredPrivacy, setPreferredPrivacy] =
    React.useState<ContextPackPrivacyMode>('relative_only');
  const effectivePrivacyMode: ContextPackPrivacyMode = zenMode
    ? 'relative_only'
    : preferredPrivacy;

  const [provider, setProvider] = React.useState<ByokProviderId>('ollama');
  const [ollamaEndpoint, setOllamaEndpoint] = React.useState(DEFAULT_OLLAMA_ENDPOINT);
  const [ollamaModel, setOllamaModel] = React.useState('llama3.2');
  const [ollamaModels, setOllamaModels] = React.useState<OllamaModelsState>({
    loading: false,
    models: [],
  });
  const [openaiEndpoint, setOpenaiEndpoint] = React.useState(
    DEFAULT_OPENAI_COMPATIBLE_ENDPOINT,
  );
  const [openaiModel, setOpenaiModel] = React.useState('gpt-4o-mini');
  const [openaiApiKey, setOpenaiApiKey] = React.useState('');
  const [geminiModel, setGeminiModel] = React.useState('gemini-2.5-flash');
  const [geminiApiKey, setGeminiApiKey] = React.useState('');
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState('');
  const [isSending, setIsSending] = React.useState(false);

  const handleTestOllama = React.useCallback(async () => {
    setOllamaModels({ loading: true, models: [], error: undefined, isCorsError: false });
    try {
      const result = await testOllamaConnection(ollamaEndpoint);
      if (result.ok) {
        setOllamaModels({ loading: false, models: result.models });
        if (result.models[0] && !result.models.includes(ollamaModel)) {
          setOllamaModel(result.models[0]);
        }
        toast.success('Conexão com Ollama bem-sucedida.');
      } else {
        setOllamaModels({
          loading: false,
          models: [],
          error: result.error,
          isCorsError: result.isCorsError,
        });
        if (result.isCorsError) {
          toast.warning(
            'Erro CORS detectado. Inicie com OLLAMA_ORIGINS="https://aportelab.vercel.app,http://localhost:3000".',
          );
        } else {
          toast.error(`Falha na conexão: ${result.error ?? 'verifique o endpoint.'}`);
        }
      }
    } catch (e) {
      setOllamaModels({
        loading: false,
        models: [],
        error: e instanceof Error ? e.message : 'Erro desconhecido',
      });
    }
  }, [ollamaEndpoint, ollamaModel]);

  const buildConfig = (): ByokChatConfig => {
    const baseConfig: ByokChatConfig = {
      provider,
      model:
        provider === 'ollama'
          ? ollamaModel
          : provider === 'gemini'
            ? geminiModel
            : openaiModel,
    };
    if (provider === 'ollama') {
      baseConfig.endpoint = ollamaEndpoint;
    } else if (provider === 'openai_compatible') {
      baseConfig.endpoint = openaiEndpoint;
      baseConfig.apiKey = openaiApiKey;
    } else {
      baseConfig.apiKey = geminiApiKey;
    }
    return baseConfig;
  };

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending || !state) return;

    const userMessage: ChatMessage = { role: 'user', content: trimmed };
    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setInput('');
    setIsSending(true);

    try {
      const packResult = generateContextPack(state, {
        format: 'markdown',
        privacyMode: effectivePrivacyMode,
        market: market.context,
        evaluation: evaluation ?? undefined,
      });
      const response: ByokChatResponse = await sendByokChatMessage({
        config: buildConfig(),
        messages: nextHistory.map(({ role, content }) => ({
          role,
          content: zenMode ? redactMoneyText(content) : content,
        })),
        contextPackContent: packResult.content,
        privacyMode: effectivePrivacyMode,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: response.assistantText,
          extractedPatchJson: response.extractedPatchJson,
        },
      ]);
      if (response.extractedPatchJson) {
        toast.info('Proposta de Action Patch detectada — clique para revisar (HITL).');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao enviar mensagem.');
    } finally {
      setIsSending(false);
    }
  };

  if (!state) return null;

  return (
    <section
      aria-labelledby="ai-chat-title"
      data-testid="ai-chat-panel"
      className="min-w-0 rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Bot aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2
                id="ai-chat-title"
                className="text-base font-semibold tracking-tight sm:text-lg"
              >
                Chat Interno (Ollama Local / BYOK)
              </h2>
              <GlossaryHelp termKey="byok_chat" />
              <GlossaryHelp termKey="ollama_local" />
            </div>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Opt-in: converse com Ollama local (R$ 0) ou traga sua própria chave de API.
              Nenhuma alteração é gravada sem revisão humana no Action Patch.
            </p>
          </div>
        </div>
        {zenMode && (
          <Badge
            variant="outline"
            className="border-warning/50 text-warning"
            data-testid="ai-chat-zen-lock"
          >
            Modo Zen ativo: apenas percentuais/tickers serão enviados (zero R$/US$)
          </Badge>
        )}
      </div>

      <div
        className="mt-3 rounded-md border border-border-subtle bg-warning-bg/50 px-3 py-2 text-xs text-warning"
        data-testid="ai-chat-ram-notice"
      >
        Sua chave fica apenas na memória RAM desta aba e é apagada ao recarregar. Nunca é
        salva nem enviada ao servidor do AporteLab.
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Provedor</p>
          <div
            role="group"
            aria-label="Selecionar provedor de IA"
            className="flex flex-wrap gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={provider === 'ollama' ? 'default' : 'outline'}
              aria-pressed={provider === 'ollama'}
              data-testid="ai-chat-provider-ollama"
              onClick={() => setProvider('ollama')}
            >
              Ollama Local (R$ 0)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={provider === 'openai_compatible' ? 'default' : 'outline'}
              aria-pressed={provider === 'openai_compatible'}
              data-testid="ai-chat-provider-openai_compatible"
              onClick={() => setProvider('openai_compatible')}
            >
              OpenAI-compatible (BYOK)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={provider === 'gemini' ? 'default' : 'outline'}
              aria-pressed={provider === 'gemini'}
              data-testid="ai-chat-provider-gemini"
              onClick={() => setProvider('gemini')}
            >
              Google Gemini (BYOK)
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Shield aria-hidden="true" className="size-3.5" />
            Privacidade do contexto enviado
          </p>
          <div
            role="group"
            aria-label="Modo de privacidade do contexto"
            className="flex flex-wrap gap-1.5"
          >
            <Button
              type="button"
              size="sm"
              variant={effectivePrivacyMode === 'relative_only' ? 'default' : 'outline'}
              aria-pressed={effectivePrivacyMode === 'relative_only'}
              data-testid="ai-chat-privacy-relative"
              onClick={() => setPreferredPrivacy('relative_only')}
            >
              Relativo (zero R$)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={effectivePrivacyMode === 'full' ? 'default' : 'outline'}
              aria-pressed={effectivePrivacyMode === 'full'}
              disabled={zenMode}
              data-testid="ai-chat-privacy-full"
              onClick={() => setPreferredPrivacy('full')}
            >
              Completo
            </Button>
          </div>
        </div>
      </div>

      {provider === 'ollama' && (
        <div className="mt-3 space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-ollama-endpoint">Endpoint</Label>
              <Input
                id="ai-chat-ollama-endpoint"
                data-testid="ai-chat-ollama-endpoint-input"
                value={ollamaEndpoint}
                onChange={(e) => setOllamaEndpoint(e.target.value)}
                placeholder="http://localhost:11434"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-ollama-model">Modelo</Label>
              <Input
                id="ai-chat-ollama-model"
                data-testid="ai-chat-ollama-model-input"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="llama3.2"
              />
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="ai-chat-ollama-test-btn"
            onClick={() => void handleTestOllama()}
            disabled={ollamaModels.loading}
          >
            {ollamaModels.loading ? 'Testando...' : 'Testar conexão e listar modelos'}
          </Button>
          {ollamaModels.models.length > 0 && (
            <p className="break-words text-xs text-muted-foreground">
              Modelos disponíveis: {ollamaModels.models.join(', ')}
            </p>
          )}
          {ollamaModels.error && (
            <p
              className="break-words text-xs text-negative"
              data-testid="ai-chat-ollama-error"
            >
              {ollamaModels.error}
            </p>
          )}
        </div>
      )}

      {provider === 'openai_compatible' && (
        <div className="mt-3 space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-openai-endpoint">Endpoint</Label>
              <Input
                id="ai-chat-openai-endpoint"
                data-testid="ai-chat-openai-endpoint-input"
                value={openaiEndpoint}
                onChange={(e) => setOpenaiEndpoint(e.target.value)}
                placeholder="https://api.openai.com/v1"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-openai-model">Modelo</Label>
              <Input
                id="ai-chat-openai-model"
                data-testid="ai-chat-openai-model-input"
                value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)}
                placeholder="gpt-4o-mini"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-openai-apikey">API Key (apenas RAM)</Label>
              <Input
                id="ai-chat-openai-apikey"
                type="password"
                autoComplete="off"
                data-testid="ai-chat-apikey-input"
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
                placeholder="sk-..."
              />
            </div>
          </div>
        </div>
      )}

      {provider === 'gemini' && (
        <div className="mt-3 grid gap-3 rounded-lg border border-border-subtle bg-background p-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ai-chat-gemini-model">Modelo</Label>
            <Input
              id="ai-chat-gemini-model"
              data-testid="ai-chat-gemini-model-input"
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              placeholder="gemini-2.5-flash"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-chat-gemini-apikey">API Key (apenas RAM)</Label>
            <Input
              id="ai-chat-gemini-apikey"
              type="password"
              autoComplete="off"
              data-testid="ai-chat-apikey-input"
              value={geminiApiKey}
              onChange={(e) => setGeminiApiKey(e.target.value)}
              placeholder="AIza..."
            />
          </div>
        </div>
      )}

      <div className="mt-4 space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Prompts rápidos</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSending}
            data-testid="ai-quick-prompt-desvios"
            onClick={() =>
              void sendMessageText(
                'Resuma os desvios matemáticos de peso em relação às minhas metas configuradas, sem recomendações de compra ou venda.',
              )
            }
          >
            Resumir desvios de meta
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSending}
            data-testid="ai-quick-prompt-patch"
            onClick={() =>
              void sendMessageText(
                'Proponha um Action Patch v4 de ajuste de metas para revisão humana (HITL) em bloco JSON.',
              )
            }
          >
            Propor Action Patch de rebalanceamento
          </Button>
        </div>
      </div>

      <div className="mt-4 max-h-80 overflow-y-auto rounded-lg border border-border-subtle bg-background p-3">
        {messages.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center py-6 text-center"
            data-testid="ai-chat-empty-state"
          >
            <MessageCircle
              aria-hidden="true"
              className="mb-2 size-6 text-muted-foreground"
            />
            <p className="text-sm text-muted-foreground">
              Nenhuma mensagem ainda. Envie uma pergunta ou use um prompt rápido.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex items-start gap-2 ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                {msg.role === 'assistant' && (
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Bot aria-hidden="true" className="size-3.5" />
                  </span>
                )}
                <div
                  className={`min-w-0 max-w-[85%] space-y-2 rounded-lg px-3 py-2 text-sm ${
                    msg.role === 'user'
                      ? 'ml-auto bg-primary/10'
                      : 'border border-border-subtle bg-surface'
                  }`}
                >
                  <p className="break-words whitespace-pre-wrap text-foreground">
                    {zenMode ? redactMoneyText(msg.content) : msg.content}
                  </p>
                  {msg.role === 'assistant' && msg.extractedPatchJson && onProposePatch && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      data-testid="ai-chat-review-patch-btn"
                      onClick={() => onProposePatch(msg.extractedPatchJson!)}
                    >
                      <FileCheck2 aria-hidden="true" className="mr-1.5 size-4" />
                      Revisar proposta no Action Patch (HITL)
                    </Button>
                  )}
                </div>
                {msg.role === 'user' && (
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <User aria-hidden="true" className="size-3.5" />
                  </span>
                )}
              </div>
            ))}
            {isSending && (
              <div className="flex items-start gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Bot aria-hidden="true" className="size-3.5" />
                </span>
                <div className="rounded-lg border border-border-subtle bg-surface px-3 py-2">
                  <span className="text-sm text-muted-foreground">Enviando...</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            id="ai-chat-input"
            data-testid="ai-chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessageText(input);
              }
            }}
            placeholder="Digite sua pergunta matemática sobre a carteira..."
            disabled={isSending}
            className="w-full"
          />
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="ai-chat-send-btn"
          onClick={() => void sendMessageText(input)}
          disabled={isSending || !input.trim()}
        >
          <Send aria-hidden="true" className="size-4" />
          <span className="sr-only">Enviar</span>
        </Button>
        {messages.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="ai-chat-clear-btn"
            onClick={() => setMessages([])}
            disabled={isSending}
          >
            <Trash2 aria-hidden="true" className="size-4" />
            <span className="sr-only">Limpar conversa</span>
          </Button>
        )}
      </div>
    </section>
  );
}

export default AiChatPanel;
