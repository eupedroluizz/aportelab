'use client';

import * as React from 'react';
import { Bot, Send, Trash2, User, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { useZenMode } from '@/hooks/useZenMode';
import { generateContextPack } from '@/lib/ai/context-pack';
import {
  type ByokChatConfig,
  type ByokChatResponse,
  DEFAULT_OLLAMA_ENDPOINT,
  DEFAULT_OPENAI_COMPATIBLE_ENDPOINT,
} from '@/lib/ai/byok-chat-contracts';
import { testOllamaConnection, sendByokChatMessage } from '@/lib/ai/byok-chat-client';
import type { ContextPackPrivacyMode } from '@/lib/ai/context-pack';

type ProviderId = 'ollama' | 'openai_compatible' | 'gemini';
interface ChatMessage { role: 'user' | 'assistant'; content: string; }
interface OllamaModelsState { loading: boolean; models: string[]; error?: string; }

export interface AiChatPanelProps { onProposePatch?: (patchJson: string) => void; }

export function AiChatPanel({ onProposePatch }: AiChatPanelProps) {
  const { portfolio, market, evaluation } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;
  const effectivePrivacyMode: ContextPackPrivacyMode = zenMode ? 'relative_only' : 'full';

  const [provider, setProvider] = React.useState<ProviderId>('ollama');
  const [ollamaEndpoint, setOllamaEndpoint] = React.useState(DEFAULT_OLLAMA_ENDPOINT);
  const [ollamaModel, setOllamaModel] = React.useState('llama3.2');
  const [ollamaModels, setOllamaModels] = React.useState<OllamaModelsState>({ loading: false, models: [] });
  const [openaiEndpoint, setOpenaiEndpoint] = React.useState(DEFAULT_OPENAI_COMPATIBLE_ENDPOINT);
  const [openaiModel, setOpenaiModel] = React.useState('gpt-4o-mini');
  const [openaiApiKey, setOpenaiApiKey] = React.useState('');
  const [geminiModel, setGeminiModel] = React.useState('gemini-2.5-flash');
  const [geminiApiKey, setGeminiApiKey] = React.useState('');
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState('');
  const [isSending, setIsSending] = React.useState(false);

  const handleTestOllama = React.useCallback(async () => {
    setOllamaModels({ loading: true, models: [], error: undefined });
    try {
      const result = await testOllamaConnection(ollamaEndpoint);
      if (result.ok) {
        setOllamaModels({ loading: false, models: result.models });
        toast.success('Conexão com Ollama bem-sucedida.');
      } else {
        setOllamaModels({ loading: false, models: [], error: result.error });
        if (result.isCorsError) {
          toast.warning('Erro CORS detectado. Defina: OLLAMA_ORIGINS="https://aportelab.vercel.app,http://localhost:3000"');
        } else {
          toast.error(`Falha na conexão: ${result.error}`);
        }
      }
    } catch (e) {
      setOllamaModels({ loading: false, models: [], error: e instanceof Error ? e.message : 'Erro desconhecido' });
    }
  }, [ollamaEndpoint]);

  const buildConfig = (): ByokChatConfig => {
    const baseConfig: ByokChatConfig = {
      provider,
      model: provider === 'ollama' ? ollamaModel : provider === 'gemini' ? geminiModel : openaiModel,
    };
    if (provider === 'ollama') baseConfig.endpoint = ollamaEndpoint;
    else if (provider === 'openai_compatible') { baseConfig.endpoint = openaiEndpoint; baseConfig.apiKey = openaiApiKey; }
    else if (provider === 'gemini') baseConfig.apiKey = geminiApiKey;
    return baseConfig;
  };

  const handleSend = async () => {
    if (!input.trim() || isSending || !state) return;
    const userMessage: ChatMessage = { role: 'user', content: input.trim() };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsSending(true);
    try {
      const packResult = generateContextPack(state, {
        format: 'markdown', privacyMode: effectivePrivacyMode,
        market: market.context, evaluation: evaluation ?? undefined,
      });
      const response: ByokChatResponse = await sendByokChatMessage({
        config: buildConfig(), messages: [...messages, userMessage],
        contextPackContent: packResult.content, privacyMode: effectivePrivacyMode,
      });
      setMessages((prev) => [...prev, { role: 'assistant', content: response.assistantText }]);
      if (response.extractedPatchJson && onProposePatch) {
        document.getElementById('action-patch-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        onProposePatch(response.extractedPatchJson);
        toast('Patch extraído - revise no painel Action Patch (HITL).');
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Erro ao enviar mensagem.'); }
    finally { setIsSending(false); }
  };

  const handleQuickPrompt = (prompt: string) => {
    if (!prompt.trim() || isSending || !state) return;
    setMessages((prev) => [...prev, { role: 'user', content: prompt }]);
    setInput('');
    setTimeout(() => handleSend(), 0);
  };

  if (!state) return null;

  return (
    <section data-testid="ai-chat-panel" className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Bot aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 id="ai-chat-title" className="text-base font-semibold tracking-tight sm:text-lg">
              2. Chat com Assistente de IA (BYOK)
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Conecte sua própria chave de API ou use Ollama local para conversar com sua carteira.
            </p>
          </div>
        </div>
        {zenMode && <Badge variant="outline" className="border-warning/50 text-warning" data-testid="ai-chat-zen-lock">
          Modo Zen ativo: apenas percentuais/tickers serão enviados (zero R$/US$)
        </Badge>}
      </div>

      {!zenMode && (
        <div className="mt-3 rounded-md border border-border-subtle bg-warning-bg/50 px-3 py-2 text-xs text-warning" data-testid="ai-chat-ram-notice">
          Sua chave fica apenas na memória RAM desta aba e é apagada ao recarregar. Nunca é salva nem enviada ao servidor do AporteLab.
        </div>
      )}

      <div className="mt-4 space-y-3">
        <p className="text-xs font-medium text-muted-foreground">Selecionar provedor</p>
        <div role="group" aria-label="Selecionar provedor de IA" className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={provider === 'ollama' ? 'default' : 'outline'} aria-pressed={provider === 'ollama'}
            data-testid="ai-chat-provider-ollama" onClick={() => setProvider('ollama')}>
            <span className="flex items-center gap-1.5"><Bot aria-hidden="true" className="size-3.5" />Ollama Local (R$ 0)</span>
            <GlossaryHelp termKey="ollama_local" />
          </Button>
          <Button type="button" size="sm" variant={provider === 'openai_compatible' ? 'default' : 'outline'} aria-pressed={provider === 'openai_compatible'}
            data-testid="ai-chat-provider-openai_compatible" onClick={() => setProvider('openai_compatible')}>
            <span className="flex items-center gap-1.5"><Bot aria-hidden="true" className="size-3.5" />OpenAI-compatible (BYOK)</span>
            <GlossaryHelp termKey="byok_chat" />
          </Button>
          <Button type="button" size="sm" variant={provider === 'gemini' ? 'default' : 'outline'} aria-pressed={provider === 'gemini'}
            data-testid="ai-chat-provider-gemini" onClick={() => setProvider('gemini')}>
            <span className="flex items-center gap-1.5"><Bot aria-hidden="true" className="size-3.5" />Google Gemini (BYOK)</span>
            <GlossaryHelp termKey="byok_chat" />
          </Button>
        </div>
      </div>

      {provider === 'ollama' && (
        <div className="mt-3 space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-ollama-endpoint">Endpoint</Label>
              <Input id="ai-chat-ollama-endpoint" data-testid="ai-chat-ollama-endpoint-input" value={ollamaEndpoint}
                onChange={(e) => setOllamaEndpoint(e.target.value)} placeholder="http://localhost:11434" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-chat-ollama-model">Modelo</Label>
              <Input id="ai-chat-ollama-model" data-testid="ai-chat-ollama-model-input" value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)} placeholder="llama3.2" />
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" data-testid="ai-chat-ollama-test-btn"
            onClick={handleTestOllama} disabled={ollamaModels.loading}>
            {ollamaModels.loading ? <><span className="size-4 animate-spin border-2 border-current border-t-transparent rounded-full" /> Testando... </> : 'Testar conexão e listar modelos'}
          </Button>
          {ollamaModels.models.length > 0 && <p className="text-xs text-muted-foreground">Modelos: {ollamaModels.models.join(', ')}</p>}
          {ollamaModels.error && <p className="text-xs text-negative" data-testid="ai-chat-ollama-error">Erro: {ollamaModels.error}</p>}
        </div>
      )}

      {provider === 'openai_compatible' && (
        <div className="mt-3 space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="ai-chat-openai-endpoint">Endpoint</Label>
              <Input id="ai-chat-openai-endpoint" data-testid="ai-chat-openai-endpoint-input" value={openaiEndpoint}
                onChange={(e) => setOpenaiEndpoint(e.target.value)} placeholder="https://api.openai.com/v1" />
            </div>
            <div className="space-y-1.5"><Label htmlFor="ai-chat-openai-model">Modelo</Label>
              <Input id="ai-chat-openai-model" data-testid="ai-chat-openai-model-input" value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)} placeholder="gpt-4o-mini" />
            </div>
            <div className="space-y-1.5"><Label htmlFor="ai-chat-openai-apikey">API Key</Label>
              <Input id="ai-chat-openai-apikey" type="password" autoComplete="off" data-testid="ai-chat-apikey-input"
                value={openaiApiKey} onChange={(e) => setOpenaiApiKey(e.target.value)} placeholder="sk-..." />
            </div>
          </div>
        </div>
      )}

      {provider === 'gemini' && (
        <div className="mt-3 space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <div className="space-y-1.5"><Label htmlFor="ai-chat-gemini-model">Modelo</Label>
            <Input id="ai-chat-gemini-model" data-testid="ai-chat-gemini-model-input" value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)} placeholder="gemini-2.5-flash" />
          </div>
          <div className="space-y-1.5"><Label htmlFor="ai-chat-gemini-apikey">API Key</Label>
            <Input id="ai-chat-gemini-apikey" type="password" autoComplete="off" data-testid="ai-chat-apikey-input"
              value={geminiApiKey} onChange={(e) => setGeminiApiKey(e.target.value)} placeholder="..." />
          </div>
        </div>
      )}

      <div className="mt-4 space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Ações rápidas</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" data-testid="ai-quick-prompt-devios"
            onClick={() => handleQuickPrompt('Resumir desvios de meta: compare pesos-alvo atuais com os definidos e identifique ativos fora da faixa de tolerância.')}>
            Resumir desvios de meta
          </Button>
          <Button type="button" size="sm" variant="outline" data-testid="ai-quick-prompt-patch"
            onClick={() => handleQuickPrompt('Proponha um Action Patch de rebalanceamento para ajustar os pesos da carteira de volta aos pesos-alvo configurados. Retorne apenas o JSON do patch.')}>
            Propor Action Patch de rebalanceamento
          </Button>
        </div>
      </div>

      <div className="mt-4 max-h-80 overflow-y-auto rounded-lg border border-border-subtle bg-background p-3">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center" data-testid="ai-chat-empty-state">
            <MessageCircle aria-hidden="true" className="mb-2 size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Nenhuma mensagem ainda. Envie uma mensagem ou use um prompt rápido.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex items-start gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'assistant' && <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Bot aria-hidden="true" className="size-3.5" /></span>}
                <div className={`rounded-lg px-3 py-2 text-sm ${msg.role === 'user' ? 'bg-primary/10 ml-auto max-w-[80%]' : 'bg-background border border-border-subtle max-w-[80%]'}`}>
                  <p className="break-words text-foreground whitespace-pre-wrap">{msg.content}</p>
                </div>
                {msg.role === 'user' && <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><User aria-hidden="true" className="size-3.5" /></span>}
              </div>
            ))}
            {isSending && (
              <div className="flex items-start gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Bot aria-hidden="true" className="size-3.5" /></span>
                <div className="rounded-lg bg-background border border-border-subtle px-3 py-2"><span className="text-sm text-muted-foreground">Enviando...</span></div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-end gap-2">
        <div className="flex-1"><Input id="ai-chat-input" data-testid="ai-chat-input" value={input}
          onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
          placeholder="Digite sua mensagem..." disabled={isSending} className="w-full" /></div>
        <Button type="button" size="sm" data-testid="ai-chat-send-btn" onClick={handleSend} disabled={isSending || !input.trim()}>
          <Send aria-hidden="true" className="size-4" /><span className="sr-only">Enviar</span>
        </Button>
        {messages.length > 0 && <Button type="button" variant="outline" size="sm" data-testid="ai-chat-clear-btn" onClick={() => window.confirm('Limpar a conversa?') && setMessages([])} disabled={isSending}>
          <Trash2 aria-hidden="true" className="size-4" /><span className="sr-only">Limpar conversa</span>
        </Button>}
      </div>
    </section>
  );
}

export default AiChatPanel;