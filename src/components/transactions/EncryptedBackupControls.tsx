'use client';

import * as React from 'react';
import { DatabaseBackup, Download, Upload, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  decryptBackupEnvelope,
  encryptPortfolioBackup,
  isEncryptedBackupJson,
} from '@/lib/storage/backup-crypto';
import {
  EncryptedBackupError,
  type EncryptedBackupErrorCode,
  MIN_PASSPHRASE_LENGTH,
} from '@/lib/storage/backup-crypto-contracts';
import { downloadTextFile } from '@/components/ai/utils';

// Password strength validator
function checkPasswordStrength(passphrase: string): 'weak' | 'reasonable' | 'strong' {
  if (passphrase.length < 8) return 'weak';
  if (passphrase.length >= 14) return 'strong';
  const hasLower = /[a-z]/.test(passphrase);
  const hasUpper = /[A-Z]/.test(passphrase);
  const hasNumber = /[0-9]/.test(passphrase);
  const hasSpecial = /[^A-Za-z0-9]/.test(passphrase);
  const variety = [hasLower, hasUpper, hasNumber, hasSpecial].filter(Boolean).length;
  return variety >= 3 ? 'reasonable' : 'weak';
}

// Error message helper
function getErrorMessage(code: EncryptedBackupErrorCode): string {
  const messages: Record<EncryptedBackupErrorCode, string> = {
    INVALID_ENVELOPE: 'O arquivo ou conteúdo não é um envelope de backup válido.',
    WRONG_PASSPHRASE_OR_CORRUPTED: 'Senha incorreta ou arquivo corrompido.',
    UNSUPPORTED_VERSION: 'Formato de backup não suportado nesta versão.',
    WEAK_PASSPHRASE: 'A senha é muito fraca para criptografia segura.',
    CRYPTO_UNAVAILABLE: 'A criptografia não está disponível neste navegador.',
  };
  return messages[code] ?? 'Erro desconhecido.';
}

export interface EncryptedBackupControlsProps {} // eslint-disable-line @typescript-eslint/no-empty-object-type

export function EncryptedBackupControls({}: EncryptedBackupControlsProps) {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;
  const importBackup = portfolio.importBackup;

  // Export state
  const [exportPassphrase, setExportPassphrase] = React.useState('');
  const [exportConfirmPassphrase, setExportConfirmPassphrase] = React.useState('');
  const [isExporting, setIsExporting] = React.useState(false);

  // Import state
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importPassphrase, setImportPassphrase] = React.useState('');
  const [isImporting, setIsImporting] = React.useState(false);
  const [importError, setImportError] = React.useState<string | null>(null);

  // File input ref
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Password strength for export
  const exportStrength = React.useMemo(() => {
    if (!exportPassphrase) return null;
    return checkPasswordStrength(exportPassphrase);
  }, [exportPassphrase]);

  // Password strength for import
  const importStrength = React.useMemo(() => {
    if (!importPassphrase) return null;
    return checkPasswordStrength(importPassphrase);
  }, [importPassphrase]);

  // Handle export
  const handleExport = async () => {
    if (!state) {
      toast.error('Não há dados de carteira para exportar.');
      return;
    }

    if (exportPassphrase !== exportConfirmPassphrase) {
      toast.error('As senhas não conferem.');
      return;
    }

    if (exportPassphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
      toast.error(`A senha deve ter pelo menos ${MIN_PASSPHRASE_LENGTH} caracteres.`);
      return;
    }

    setIsExporting(true);
    try {
      const result = await encryptPortfolioBackup(state, exportPassphrase);
      if (result) {
        downloadTextFile(result.filename, result.json, 'application/json');
        await portfolio.markBackupExported();
        toast.success('Backup criptografado exportado com sucesso.');
        setExportPassphrase('');
        setExportConfirmPassphrase('');
      } else {
        toast.error('Não foi possível gerar o backup criptografado.');
      }
    } catch (e) {
      const code: EncryptedBackupErrorCode =
        e instanceof EncryptedBackupError ? e.code : 'CRYPTO_UNAVAILABLE';
      toast.error(`Falha na exportação: ${getErrorMessage(code)}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleImport = async () => {
    if (!importFile || !importPassphrase) {
      toast.error('Selecione um arquivo e informe a senha.');
      return;
    }

    setIsImporting(true);
    setImportError(null);

    try {
      const rawText = await importFile.text();
      if (!isEncryptedBackupJson(rawText)) {
        const msg = getErrorMessage('INVALID_ENVELOPE');
        setImportError(msg);
        toast.error(msg);
        return;
      }

      const decryptedEnvelope = await decryptBackupEnvelope(
        rawText,
        importPassphrase,
      );
      const outcome = await importBackup(JSON.stringify(decryptedEnvelope));

      if (!outcome || outcome.status !== 'ok') {
        const message = outcome?.message ?? 'Falha ao restaurar o backup descriptografado.';
        setImportError(message);
        toast.error(message);
        return;
      }

      toast.success('Backup criptografado restaurado com sucesso.');
      setImportFile(null);
      setImportPassphrase('');
      setImportError(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (e) {
      const message =
        e instanceof EncryptedBackupError
          ? getErrorMessage(e.code)
          : e instanceof Error
            ? e.message
            : 'Erro desconhecido ao descriptografar o backup.';
      setImportError(message);
      toast.error(message);
    } finally {
      setIsImporting(false);
    }
  };

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setImportFile(file);
      setImportError(null);
    }
  };

  if (!state) return null;

  return (
    <section
      id="encrypted-backup-section"
      aria-labelledby="encrypted-backup-title"
      data-testid="encrypted-backup-section"
      className="scroll-mt-24 rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning-bg/50 text-warning">
          <DatabaseBackup aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 id="encrypted-backup-title" className="text-base font-semibold tracking-tight sm:text-lg">
            Backup Criptografado (.aportelab.enc)
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Exporte ou importe sua carteira com criptografia AES-256-GCM.
          </p>
        </div>
        <GlossaryHelp termKey="backup_criptografado" className="ml-auto" />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Export Section */}
        <div className="space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Download aria-hidden="true" className="size-4 text-primary" />
            Exportar backup criptografado
          </h3>

          <div className="space-y-1.5">
            <Label htmlFor="enc-export-passphrase">Senha (mín. 8 caracteres)</Label>
            <Input
              id="enc-export-passphrase"
              type="password"
              autoComplete="new-password"
              data-testid="enc-export-passphrase"
              value={exportPassphrase}
              onChange={(e) => setExportPassphrase(e.target.value)}
              placeholder="Crie uma senha forte"
              disabled={isExporting}
            />
            <Input
              id="enc-export-confirm"
              type="password"
              autoComplete="new-password"
              data-testid="enc-export-confirm"
              value={exportConfirmPassphrase}
              onChange={(e) => setExportConfirmPassphrase(e.target.value)}
              placeholder="Confirme a senha"
              disabled={isExporting}
            />
          </div>

          {exportPassphrase && (
            <div className="flex items-center gap-2 text-xs">
              <Badge
                variant={
                  exportStrength === 'strong'
                    ? 'positive'
                    : exportStrength === 'reasonable'
                      ? 'outline'
                      : 'negative'
                }
              >
                Força: {exportStrength ?? '---'}
              </Badge>
              <span className="text-muted-foreground">(mínimo 8 caracteres, recomenda-se ≥14)</span>
            </div>
          )}

          <p className="text-xs text-muted-foreground" data-testid="enc-export-warning">
            Se perder esta senha, não há recuperação — o AporteLab não armazina senhas nem chaves.
          </p>

          <Button
            type="button"
            className="w-full"
            data-testid="enc-export-btn"
            onClick={handleExport}
            disabled={isExporting || !exportPassphrase || !exportConfirmPassphrase}
          >
            {isExporting ? 'Exportando...' : 'Exportar .aportelab.enc'}
          </Button>
        </div>

        {/* Import Section */}
        <div className="space-y-3 rounded-lg border border-border-subtle bg-background p-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Upload aria-hidden="true" className="size-4 text-primary" />
            Importar backup criptografado
          </h3>

          <div className="space-y-1.5">
            <Label htmlFor="enc-import-file">Arquivo</Label>
            <Input
              id="enc-import-file"
              type="file"
              accept=".enc,.aportelab.enc,.json,application/json"
              data-testid="enc-import-file"
              ref={fileInputRef}
              onChange={handleFileChange}
              disabled={isImporting}
              className="cursor-pointer"
            />
            {importFile && (
              <p className="text-xs text-muted-foreground">
                Selecionado: <span className="font-medium">{importFile.name}</span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="enc-import-passphrase">Senha</Label>
            <Input
              id="enc-import-passphrase"
              type="password"
              autoComplete="off"
              data-testid="enc-import-passphrase"
              value={importPassphrase}
              onChange={(e) => setImportPassphrase(e.target.value)}
              placeholder="Digite a senha do backup"
              disabled={isImporting}
            />
          </div>

          {importPassphrase && importStrength && (
            <div className="flex items-center gap-2 text-xs">
              <Badge
                variant={
                  importStrength === 'strong'
                    ? 'positive'
                    : importStrength === 'reasonable'
                      ? 'outline'
                      : 'negative'
                }
              >
                Força: {importStrength}
              </Badge>
            </div>
          )}

          <Button
            type="button"
            className="w-full"
            data-testid="enc-import-btn"
            onClick={handleImport}
            disabled={isImporting || !importFile || !importPassphrase}
          >
            {isImporting ? 'Descriptografando...' : 'Descriptografar e Restaurar'}
          </Button>

          {importError && (
            <div
              role="alert"
              className="rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
              data-testid="enc-import-error"
            >
              <div className="flex items-start gap-2">
                <AlertCircle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
                <p>{importError}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-md bg-warning-bg/30 border border-warning/20 p-3 text-xs text-warning">
        <strong>Nota de segurança:</strong> A criptografia acontece totalmente no seu navegador usando
        Web Crypto API nativa (PBKDF2-SHA256 com 600.000 iterações + AES-256-GCM). A senha nunca
        é transmitida ou armazenada.
      </div>
    </section>
  );
}

export default EncryptedBackupControls;