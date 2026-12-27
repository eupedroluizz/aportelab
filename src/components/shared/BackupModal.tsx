'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Info,
  Loader2,
  Upload,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface BackupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Downloads the current state as a versioned JSON backup. */
  onExport?: () => void | Promise<void>;
  /** Receives the validated file selected by the user. */
  onImport?: (file: File) => void | Promise<void>;
  lastBackupAt?: string | null;
  /** Unexported mutations tracked by the storage layer. */
  pendingMutations?: number;
}

interface BackupPreview {
  app?: string;
  schemaVersion?: number;
  exportedAt?: string;
  portfolioName?: string;
  assets: number;
  orders: number;
  dividends: number;
  cashEntries: number;
  piggyBanks: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readArrayLength(container: Record<string, unknown>, key: string): number {
  const value = container[key];
  return Array.isArray(value) ? value.length : 0;
}

function buildPreview(parsed: unknown): BackupPreview | null {
  if (!isRecord(parsed)) return null;

  const payload = isRecord(parsed.payload) ? parsed.payload : null;
  if (!payload) return null;

  const portfolio = isRecord(payload.portfolio) ? payload.portfolio : null;

  return {
    app: typeof parsed.app === 'string' ? parsed.app : undefined,
    schemaVersion:
      typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : undefined,
    exportedAt:
      typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
    portfolioName:
      portfolio && typeof portfolio.name === 'string'
        ? portfolio.name
        : undefined,
    assets: readArrayLength(payload, 'assets'),
    orders: readArrayLength(payload, 'orders'),
    dividends: readArrayLength(payload, 'dividends'),
    cashEntries: readArrayLength(payload, 'cashLedger'),
    piggyBanks: readArrayLength(payload, 'piggyBanks'),
  };
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Nenhum backup registrado';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Data inválida';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Export/Import JSON backup flow with preview, explicit overwrite warning
 * (offering a download of the current state first) and the Safari/iOS PWA
 * persistence note.
 */
export function BackupModal({
  open,
  onOpenChange,
  onExport,
  onImport,
  lastBackupAt,
  pendingMutations = 0,
}: BackupModalProps) {
  const [activeTab, setActiveTab] = React.useState('export');
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<BackupPreview | null>(null);
  const [parseError, setParseError] = React.useState<string | null>(null);
  const [isImporting, setIsImporting] = React.useState(false);

  const resetImportState = React.useCallback(() => {
    setFile(null);
    setPreview(null);
    setParseError(null);
    setIsImporting(false);
  }, []);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetImportState();
      setActiveTab('export');
    }
    onOpenChange(nextOpen);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setPreview(null);
    setParseError(null);

    if (!selected) return;

    try {
      const text = await selected.text();
      const parsed: unknown = JSON.parse(text);
      const nextPreview = buildPreview(parsed);

      if (!nextPreview) {
        setParseError('O arquivo não contém um envelope de backup válido do AporteLab.');
        return;
      }

      if (
        nextPreview.app !== 'aportelab' ||
        (nextPreview.schemaVersion !== 1 &&
          nextPreview.schemaVersion !== 2 &&
          nextPreview.schemaVersion !== 3 &&
          nextPreview.schemaVersion !== 4)
      ) {
        setParseError(
          'Envelope não reconhecido. Esperado app "aportelab" com schemaVersion 1, 2, 3 ou 4.',
        );
        return;
      }

      setPreview(nextPreview);
    } catch {
      setParseError('Não foi possível ler o JSON. Verifique o arquivo e tente novamente.');
    }
  };

  const previewIsValid =
    preview !== null &&
    preview.app === 'aportelab' &&
    (preview.schemaVersion === 1 ||
      preview.schemaVersion === 2 ||
      preview.schemaVersion === 3 ||
      preview.schemaVersion === 4);

  const handleImport = async () => {
    if (!file || !previewIsValid || !onImport) return;

    setIsImporting(true);
    try {
      await onImport(file);
      handleOpenChange(false);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-testid="backup-modal"
        className="sm:max-w-xl"
        aria-describedby="backup-modal-description"
      >
        <DialogHeader>
          <DialogTitle>Backup dos seus dados</DialogTitle>
          <DialogDescription id="backup-modal-description">
            Exporte um JSON versionado ou importe um arquivo existente. Os dados
            ficam somente no seu navegador.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-3 text-xs text-muted-foreground">
          <span>
            Último backup: <strong className="text-foreground">{formatDateTime(lastBackupAt)}</strong>
          </span>
          {pendingMutations >= 3 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-bg px-2 py-0.5 font-medium text-warning">
              <AlertTriangle aria-hidden="true" className="size-3" />
              {pendingMutations} alterações não exportadas
            </span>
          ) : null}
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="w-full">
            <TabsTrigger value="export">Exportar</TabsTrigger>
            <TabsTrigger value="import">Importar</TabsTrigger>
          </TabsList>

          <TabsContent value="export" className="space-y-3 pt-2">
            <p className="text-sm text-muted-foreground">
              O arquivo de backup preserva os valores reais mesmo com o Modo Zen
              ativo, para garantir uma restauração íntegra.
            </p>
            <Button
              type="button"
              data-testid="backup-export-btn"
              disabled={!onExport}
              onClick={() => {
                void onExport?.();
              }}
              className="w-full sm:w-auto"
            >
              <Download aria-hidden="true" />
              Baixar backup JSON
            </Button>
          </TabsContent>

          <TabsContent value="import" className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="backup-file-input">Arquivo de backup (.json)</Label>
              <Input
                id="backup-file-input"
                data-testid="backup-import-input"
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  void handleFileChange(event);
                }}
              />
            </div>

            {parseError ? (
              <p
                role="alert"
                className="flex items-start gap-1.5 rounded-lg border border-negative/30 bg-negative-bg p-3 text-xs text-negative"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{parseError}</span>
              </p>
            ) : null}

            {previewIsValid && preview ? (
              <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <FileJson aria-hidden="true" className="size-4 text-primary" />
                  Prévia do backup
                </p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">Carteira</dt>
                  <dd className="text-foreground">
                    {preview.portfolioName ?? 'Sem nome'}
                  </dd>
                  <dt className="text-muted-foreground">Exportado em</dt>
                  <dd className="text-foreground">
                    {formatDateTime(preview.exportedAt)}
                  </dd>
                  <dt className="text-muted-foreground">Ativos</dt>
                  <dd className="tabular-nums text-foreground">{preview.assets}</dd>
                  <dt className="text-muted-foreground">Ordens</dt>
                  <dd className="tabular-nums text-foreground">{preview.orders}</dd>
                  <dt className="text-muted-foreground">Proventos</dt>
                  <dd className="tabular-nums text-foreground">{preview.dividends}</dd>
                  <dt className="text-muted-foreground">Movimentos da Caixinha</dt>
                  <dd className="tabular-nums text-foreground">
                    {preview.cashEntries}
                  </dd>
                  {preview.piggyBanks > 0 ? (
                    <>
                      <dt className="text-muted-foreground">Cofrinhos</dt>
                      <dd className="tabular-nums text-foreground">
                        {preview.piggyBanks}
                      </dd>
                    </>
                  ) : null}
                </dl>
              </div>
            ) : null}

            {previewIsValid ? (
              <div className="space-y-2 rounded-lg border border-warning/30 bg-warning-bg p-3">
                <p className="flex items-start gap-1.5 text-xs font-semibold text-warning">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  A importação substitui todos os dados atuais do navegador.
                </p>
                <p className="text-xs text-warning">
                  Baixe o backup atual antes de continuar, para poder voltar atrás.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="warning"
                  data-testid="backup-download-current-btn"
                  disabled={!onExport}
                  onClick={() => {
                    void onExport?.();
                  }}
                >
                  <Download aria-hidden="true" />
                  Baixar backup atual antes
                </Button>
              </div>
            ) : null}

            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>
                No Safari/iOS, o armazenamento local do PWA pode ser removido após
                7 dias sem uso. Exporte o JSON regularmente e mantenha uma cópia
                fora do navegador.
              </span>
            </p>

            <DialogFooter className="border-t border-border pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isImporting}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                data-testid="backup-import-confirm-btn"
                disabled={!previewIsValid || !onImport || isImporting}
                onClick={() => {
                  void handleImport();
                }}
              >
                {isImporting ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Upload aria-hidden="true" />
                )}
                {isImporting ? 'Importando...' : 'Confirmar importação'}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>

        {pendingMutations > 0 && pendingMutations < 3 ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 aria-hidden="true" className="size-3.5" />
            {pendingMutations} alteração(ões) aguardando exportação.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
