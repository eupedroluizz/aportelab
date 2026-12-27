'use client';

import * as React from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileJson,
  FolderOpen,
  Link2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Unlink,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PortfolioState } from '@/lib/domain/types';
import { getDatabase } from '@/lib/storage/db';
import {
  LocalFileSyncError,
  LocalFileSyncUnsupportedError,
  clearStoredFileHandle,
  detectExternalChanges,
  isFileSystemAccessSupported,
  loadStoredFileHandle,
  pickBackupFile,
  readEnvelopeFromFile,
  readLastKnownFileHash,
  recordLastKnownFile,
  storeFileHandle,
  verifyPermission,
  writeBackupEnvelopeToFile,
  type FileSystemFileHandleLike,
} from '@/lib/storage/local-file-sync';

type SyncStatus =
  | 'unlinked'
  | 'linked'
  | 'synced'
  | 'external-change'
  | 'invalid'
  | 'error';

type BusyAction = 'link' | 'check' | 'push' | 'unlink' | null;

interface PendingExternalChange {
  hash: string;
  rawJson: string;
  state: PortfolioState;
  fileName: string;
}

const subscribeNoop = () => () => {};
const serverFalse = () => false;

const STATUS_LABEL: Record<SyncStatus, string> = {
  unlinked: 'Não vinculado',
  linked: 'Vinculado',
  synced: 'Sincronizado',
  'external-change': 'Alteração externa pendente',
  invalid: 'Arquivo inválido',
  error: 'Erro de sincronização',
};

const STATUS_VARIANT: Record<
  SyncStatus,
  'outline' | 'secondary' | 'positive' | 'warning' | 'negative'
> = {
  unlinked: 'outline',
  linked: 'secondary',
  synced: 'positive',
  'external-change': 'warning',
  invalid: 'negative',
  error: 'negative',
};

function stateCounts(state: PortfolioState) {
  return {
    assets: state.assets.length,
    orders: state.orders.length,
    dividends: state.dividends.length,
    cashEntries: state.cashLedger.length,
    piggyBanks: state.piggyBanks.length,
    custodyPools: state.custodyPools.length,
    piggyBankEntries: state.piggyBankEntries.length,
    completedCells: state.challenge.cells.filter((cell) => cell.status === 'COMPLETED')
      .length,
    appliedPatches: state.appliedPatches.length,
  };
}

function describeIssues(issues: string[]): string {
  if (issues.length === 0) return '';
  return ` (${issues.slice(0, 3).join('; ')})`;
}

export function LocalFileSyncPanel() {
  const { portfolio, openBackupModal } = useAppWorkspace();
  const state = portfolio.state;

  const supported = React.useSyncExternalStore(
    subscribeNoop,
    isFileSystemAccessSupported,
    serverFalse,
  );
  const [linkedHandle, setLinkedHandle] = React.useState<FileSystemFileHandleLike | null>(
    null,
  );
  const [linkedName, setLinkedName] = React.useState<string | null>(null);
  const [lastHash, setLastHash] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<SyncStatus>('unlinked');
  const [busy, setBusy] = React.useState<BusyAction>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pendingExternal, setPendingExternal] =
    React.useState<PendingExternalChange | null>(null);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [isApplyingExternal, setIsApplyingExternal] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    async function restoreLinkedFile() {
      try {
        const db = getDatabase(portfolio.mode);
        const [stored, hash] = await Promise.all([
          loadStoredFileHandle(db),
          readLastKnownFileHash(db),
        ]);
        if (cancelled) return;
        if (stored) {
          setLinkedHandle(stored);
          setLinkedName(stored.name);
          setLastHash(hash);
          setStatus('linked');
        } else {
          setLinkedHandle(null);
          setLinkedName(null);
          setLastHash(null);
          setStatus('unlinked');
        }
      } catch {
        // Storage unavailable: keep the manual export/import path.
      }
    }

    void restoreLinkedFile();
    return () => {
      cancelled = true;
    };
  }, [portfolio.mode]);

  function describeError(caught: unknown, fallback: string): string {
    if (caught instanceof LocalFileSyncUnsupportedError) {
      return 'Este navegador não suporta a File System Access API.';
    }
    if (caught instanceof LocalFileSyncError) {
      return `${caught.message}${describeIssues(caught.issues)}`;
    }
    return fallback;
  }

  async function handleLinkFile() {
    if (!supported || busy) return;
    setBusy('link');
    setError(null);
    try {
      const picked = await pickBackupFile();
      const allowed = await verifyPermission(picked, 'readwrite', true);
      if (!allowed) {
        setError('Permissão de leitura e escrita negada para o arquivo selecionado.');
        return;
      }
      const read = await readEnvelopeFromFile(picked);
      if (read.status !== 'ok') {
        setStatus('invalid');
        setError(
          `O arquivo selecionado não é um backup AporteLab válido${describeIssues(read.issues)}.`,
        );
        toast.error('Arquivo selecionado não é um backup AporteLab válido.');
        return;
      }
      const db = getDatabase(portfolio.mode);
      await storeFileHandle(db, picked);
      await recordLastKnownFile(db, { hash: read.hash, name: picked.name });
      setLinkedHandle(picked);
      setLinkedName(picked.name);
      setLastHash(read.hash);
      setStatus('linked');
      setError(null);
      toast.success('Arquivo local vinculado.');
    } catch (caught) {
      const message = describeError(
        caught,
        'Não foi possível vincular o arquivo local selecionado.',
      );
      setStatus('error');
      setError(message);
      toast.error('Não foi possível vincular o arquivo local.');
    } finally {
      setBusy(null);
    }
  }

  async function handleCheckExternalChanges() {
    if (!linkedHandle || busy) return;
    setBusy('check');
    setError(null);
    try {
      const allowed = await verifyPermission(linkedHandle, 'readwrite', true);
      if (!allowed) {
        setStatus('error');
        setError('Permissão de leitura e escrita negada para o arquivo vinculado.');
        return;
      }
      const result = await detectExternalChanges(linkedHandle, lastHash);
      if (result.status === 'unchanged') {
        setStatus('synced');
        toast.success('Nenhuma alteração externa detectada.');
        return;
      }
      if (result.status === 'invalid') {
        setStatus('invalid');
        setError(
          `O arquivo local está inválido ou foi corrompido${describeIssues(result.issues)}.`,
        );
        toast.error('Arquivo local inválido ou corrompido.');
        return;
      }
      setPendingExternal({
        hash: result.hash,
        rawJson: result.rawJson,
        state: result.state,
        fileName: linkedHandle.name,
      });
      setStatus('external-change');
      setReviewOpen(true);
      toast('Alterações externas encontradas. Revise antes de aplicar.');
    } catch (caught) {
      setStatus('error');
      setError(
        describeError(caught, 'Não foi possível verificar alterações no arquivo local.'),
      );
      toast.error('Não foi possível verificar alterações externas.');
    } finally {
      setBusy(null);
    }
  }

  async function handlePushCurrentState() {
    if (!linkedHandle || busy) return;
    setBusy('push');
    setError(null);
    try {
      const allowed = await verifyPermission(linkedHandle, 'readwrite', true);
      if (!allowed) {
        setStatus('error');
        setError('Permissão de leitura e escrita negada para o arquivo vinculado.');
        return;
      }
      const detection = await detectExternalChanges(linkedHandle, lastHash);
      if (detection.status === 'changed') {
        setPendingExternal({
          hash: detection.hash,
          rawJson: detection.rawJson,
          state: detection.state,
          fileName: linkedHandle.name,
        });
        setStatus('external-change');
        setReviewOpen(true);
        toast('O arquivo mudou externamente. Revise antes de sobrescrever.');
        return;
      }
      if (detection.status === 'invalid') {
        setStatus('invalid');
        setError(
          `O arquivo local está inválido${describeIssues(detection.issues)}. Corrija ou vincule outro arquivo antes de gravar.`,
        );
        toast.error('Arquivo local inválido; nada foi sobrescrito.');
        return;
      }
      const exported = await portfolio.exportBackup();
      if (!exported) {
        setError('Não foi possível gerar o backup da carteira atual.');
        return;
      }
      const written = await writeBackupEnvelopeToFile(linkedHandle, exported.json);
      const db = getDatabase(portfolio.mode);
      await recordLastKnownFile(db, {
        hash: written.hash,
        name: linkedHandle.name,
      });
      setLastHash(written.hash);
      setStatus('synced');
      setError(null);
      toast.success('Carteira atual gravada no arquivo local.');
    } catch (caught) {
      setStatus('error');
      setError(
        describeError(caught, 'Não foi possível gravar a carteira no arquivo local.'),
      );
      toast.error('Não foi possível gravar no arquivo local.');
    } finally {
      setBusy(null);
    }
  }

  async function handleUnlink() {
    if (!linkedHandle || busy) return;
    setBusy('unlink');
    setError(null);
    try {
      const db = getDatabase(portfolio.mode);
      await clearStoredFileHandle(db);
      setLinkedHandle(null);
      setLinkedName(null);
      setLastHash(null);
      setPendingExternal(null);
      setReviewOpen(false);
      setStatus('unlinked');
      toast.success('Arquivo local desvinculado.');
    } catch {
      setStatus('error');
      setError('Não foi possível desvincular o arquivo local.');
    } finally {
      setBusy(null);
    }
  }

  async function handleApplyExternalChange() {
    if (!pendingExternal || isApplyingExternal) return;
    setIsApplyingExternal(true);
    setError(null);
    try {
      const outcome = await portfolio.importBackup(pendingExternal.rawJson);
      if (!outcome || outcome.status !== 'ok') {
        const message =
          outcome && outcome.status === 'invalid'
            ? `O arquivo externo não pôde ser aplicado: ${outcome.message}${describeIssues(outcome.issues)}`
            : 'O arquivo externo não pôde ser aplicado.';
        setError(message);
        setReviewOpen(false);
        setStatus('error');
        toast.error('Não foi possível aplicar as alterações externas.');
        return;
      }
      if (linkedHandle) {
        const db = getDatabase(portfolio.mode);
        await recordLastKnownFile(db, {
          hash: pendingExternal.hash,
          name: linkedHandle.name,
        });
      }
      setLastHash(pendingExternal.hash);
      setPendingExternal(null);
      setReviewOpen(false);
      setStatus('synced');
      setError(null);
      toast.success('Alterações externas aplicadas após revisão.');
    } catch {
      setReviewOpen(false);
      setStatus('error');
      setError('Não foi possível aplicar as alterações externas.');
      toast.error('Não foi possível aplicar as alterações externas.');
    } finally {
      setIsApplyingExternal(false);
    }
  }

  if (!state) return null;

  const currentCounts = stateCounts(state);
  const externalCounts = pendingExternal ? stateCounts(pendingExternal.state) : null;

  return (
    <section
      aria-labelledby="local-file-sync-title"
      data-testid="ai-local-file-sync-panel"
      className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-positive-bg text-positive">
            <FileJson aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2
              id="local-file-sync-title"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              3. Arquivo Local Compartilhado
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Opcional no Chromium: vincule um arquivo{' '}
              <code className="rounded bg-muted px-1">carteira.aportelab.json</code>{' '}
              para compartilhar com um agente local. Alterações externas sempre
              passam por revisão antes de qualquer aplicação.
            </p>
          </div>
        </div>
        <Badge
          data-testid="local-file-sync-status"
          variant={STATUS_VARIANT[status]}
          title={linkedName ? `Arquivo: ${linkedName}` : undefined}
        >
          {STATUS_LABEL[status]}
        </Badge>
      </div>

      {!supported ? (
        <div className="mt-4 space-y-3">
          <Button
            type="button"
            variant="outline"
            data-testid="ai-link-local-file-btn"
            disabled
          >
            <Link2 aria-hidden="true" className="size-4" />
            Vincular arquivo local (.json)
          </Button>
          <p
            data-testid="local-file-unsupported-note"
            className="rounded-md border border-border-subtle bg-background px-3 py-2 text-xs leading-relaxed text-muted-foreground"
          >
            Seu navegador não suporta a File System Access API (disponível em
            navegadores Chromium). Use o fallback manual: exporte o backup JSON e
            importe o arquivo atualizado em Lançamentos → Configurações &amp;
            Backup.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="ai-fallback-export-btn"
              onClick={() => openBackupModal()}
            >
              <ArrowUpFromLine aria-hidden="true" className="size-4" />
              Exportar backup JSON
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="ai-fallback-import-btn"
              onClick={() => openBackupModal()}
            >
              <ArrowDownToLine aria-hidden="true" className="size-4" />
              Importar backup JSON
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={linkedHandle ? 'outline' : 'default'}
              data-testid="ai-link-local-file-btn"
              disabled={busy !== null}
              onClick={() => void handleLinkFile()}
            >
              {busy === 'link' ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <FolderOpen aria-hidden="true" className="size-4" />
              )}
              {busy === 'link'
                ? 'Abrindo…'
                : linkedHandle
                  ? 'Trocar arquivo local (.json)'
                  : 'Vincular arquivo local (.json)'}
            </Button>

            {linkedHandle ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="ai-check-external-btn"
                  disabled={busy !== null || isApplyingExternal}
                  onClick={() => void handleCheckExternalChanges()}
                >
                  {busy === 'check' ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <RefreshCw aria-hidden="true" className="size-4" />
                  )}
                  {busy === 'check' ? 'Verificando…' : 'Verificar alterações externas'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="ai-push-local-file-btn"
                  disabled={busy !== null || isApplyingExternal}
                  onClick={() => void handlePushCurrentState()}
                >
                  {busy === 'push' ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <ArrowUpFromLine aria-hidden="true" className="size-4" />
                  )}
                  {busy === 'push'
                    ? 'Gravando…'
                    : 'Salvar carteira atual no arquivo'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="ai-unlink-local-file-btn"
                  disabled={busy !== null}
                  onClick={() => void handleUnlink()}
                >
                  <Unlink aria-hidden="true" className="size-4" />
                  Desvincular
                </Button>
              </>
            ) : null}
          </div>

          {linkedName ? (
            <p className="text-xs text-muted-foreground">
              Arquivo vinculado: <code className="rounded bg-muted px-1">{linkedName}</code>
              {lastHash ? ` · hash ${lastHash.slice(0, 12)}…` : ''}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nenhum arquivo vinculado. O arquivo precisa conter um backup JSON
              válido do AporteLab.
            </p>
          )}

          {linkedHandle && status === 'linked' ? (
            <p className="text-xs text-muted-foreground">
              Use “Salvar carteira atual no arquivo” para enviar o estado do app
              ao arquivo ou “Verificar alterações externas” para detectar edições
              feitas por um agente local via SHA-256.
            </p>
          ) : null}

          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            O AporteLab nunca sobrescreve automaticamente um arquivo alterado por
            fora e nunca aplica alterações externas sem sua confirmação no painel
            de revisão.
          </p>
        </div>
      )}

      {error ? (
        <p
          role="alert"
          data-testid="local-file-sync-error"
          className="mt-3 rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
        >
          {error}
        </p>
      ) : null}

      {reviewOpen && pendingExternal && externalCounts ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isApplyingExternal) {
              setReviewOpen(false);
              setStatus('linked');
              setPendingExternal(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="external-review-title"
            data-testid="ai-external-change-review"
            className="my-6 w-full max-w-lg rounded-xl border border-border-subtle bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="external-review-title" className="text-base font-semibold">
                  Revisar alterações externas
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  O arquivo <code className="rounded bg-muted px-1">{pendingExternal.fileName}</code>{' '}
                  mudou desde a última sincronização. Nada foi aplicado ainda.
                </p>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Fechar revisão"
                disabled={isApplyingExternal}
                onClick={() => {
                  setReviewOpen(false);
                  setStatus('linked');
                  setPendingExternal(null);
                }}
              >
                <span aria-hidden="true">×</span>
              </Button>
            </div>

            <div className="mt-4 overflow-x-auto rounded-lg border border-border-subtle">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Registro
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Carteira atual
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Arquivo local
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {(
                    [
                      ['Ativos', 'assets'],
                      ['Ordens', 'orders'],
                      ['Proventos', 'dividends'],
                      ['Lançamentos na Caixinha', 'cashEntries'],
                      ['Cofrinhos', 'piggyBanks'],
                      ['Pools de custódia', 'custodyPools'],
                      ['Lançamentos de cofrinhos', 'piggyBankEntries'],
                      ['Casas do Desafio concluídas', 'completedCells'],
                      ['Patches aplicados', 'appliedPatches'],
                    ] as const
                  ).map(([label, key]) => (
                    <tr key={key}>
                      <td className="px-3 py-1.5">{label}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">
                        {currentCounts[key]}
                      </td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                        {externalCounts[key]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="mt-3 text-xs text-muted-foreground">
              Confirmar aplica o backup validado do arquivo sobre a carteira atual.
              Essa operação registra um ponto de desfazer no repositório local.
            </p>

            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={isApplyingExternal}
                data-testid="discard-external-change-btn"
                onClick={() => {
                  setReviewOpen(false);
                  setStatus('linked');
                  setPendingExternal(null);
                }}
              >
                Descartar por agora
              </Button>
              <Button
                type="button"
                disabled={isApplyingExternal}
                data-testid="apply-external-change-btn"
                onClick={() => void handleApplyExternalChange()}
              >
                {isApplyingExternal ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <RefreshCw aria-hidden="true" className="size-4" />
                )}
                {isApplyingExternal ? 'Aplicando…' : 'Aplicar alterações externas'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default LocalFileSyncPanel;
