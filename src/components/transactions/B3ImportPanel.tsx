'use client';

import * as React from 'react';
import { FileUp, AlertCircle, CheckCircle, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  applyB3ImportBatch,
  parseB3XlsxFiles,
  type B3ImportItem,
  type B3ImportPreview,
} from '@/lib/import/b3-xlsx-parser';
import { D } from '@/lib/finance/decimal';
import { cloneState } from './utils';

export interface B3ImportPanelProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

function getItemDate(item: B3ImportItem): string {
  if (item.kind === 'ORDER' && item.order) return item.order.date;
  if (item.kind === 'DIVIDEND' && item.dividend) return item.dividend.payDate;
  if (item.kind === 'CORPORATE_ACTION' && item.corporateAction) {
    return item.corporateAction.date;
  }
  return '—';
}

function getItemBadgeLabel(item: B3ImportItem): string {
  if (item.kind === 'ORDER' && item.order) {
    if (item.order.side === 'BUY') return 'Compra';
    if (item.order.side === 'SELL') return 'Venda';
    return 'Subscrição';
  }
  if (item.kind === 'DIVIDEND' && item.dividend) {
    if (item.dividend.type === 'JCP') return 'JCP';
    if (item.dividend.type === 'FII_YIELD') return 'Rendimento FII';
    return 'Dividendo';
  }
  if (item.kind === 'CORPORATE_ACTION' && item.corporateAction) {
    return item.corporateAction.type;
  }
  return 'Novo Ativo';
}

function getItemAmount(item: B3ImportItem): string | null {
  if (item.kind === 'ORDER' && item.order) {
    return D(item.order.qty).times(D(item.order.unitPrice)).toFixed(2);
  }
  if (item.kind === 'DIVIDEND' && item.dividend) {
    return item.dividend.netAmount;
  }
  if (item.kind === 'CORPORATE_ACTION' && item.corporateAction?.cashAmount) {
    return item.corporateAction.cashAmount;
  }
  return null;
}

export function B3ImportPanel({ open = true, onOpenChange }: B3ImportPanelProps) {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;

  const [preview, setPreview] = React.useState<B3ImportPreview | null>(null);
  const [selectedFileNames, setSelectedFileNames] = React.useState<string[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dragOver, setDragOver] = React.useState(false);

  const processFiles = React.useCallback(
    async (files: FileList | File[]) => {
      const fileArray = Array.from(files);
      if (fileArray.length === 0) return;

      const xlsxFiles = fileArray.filter((f) =>
        f.name.toLowerCase().endsWith('.xlsx'),
      );
      if (xlsxFiles.length === 0) {
        setError('Selecione apenas arquivos .xlsx da Área do Investidor da B3.');
        return;
      }

      if (!state) {
        setError('Carteira ainda não carregada. Tente novamente.');
        return;
      }

      setIsLoading(true);
      setError(null);
      setSelectedFileNames(xlsxFiles.map((f) => f.name));

      try {
        const result = await parseB3XlsxFiles(
          xlsxFiles.map((file) => ({ name: file.name, data: file })),
          state,
        );
        setPreview(result);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Erro ao processar arquivo .xlsx da B3.',
        );
        setPreview(null);
      } finally {
        setIsLoading(false);
      }
    },
    [state],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void processFiles(files);
    }
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const actionableNewItems = React.useMemo(
    () => (preview ? preview.newItems.filter((item) => item.kind !== 'ASSET_CONFIG') : []),
    [preview],
  );

  const actionableDuplicates = React.useMemo(
    () =>
      preview
        ? preview.duplicateItems.filter((item) => item.kind !== 'ASSET_CONFIG')
        : [],
    [preview],
  );

  const handleConfirmImport = async () => {
    if (!preview || preview.newItems.length === 0 || !state) return;

    const snapshot = cloneState(state);
    const count = actionableNewItems.length || preview.newItems.length;
    setIsLoading(true);
    setError(null);

    try {
      const saved = await portfolio.updatePortfolio((current) =>
        applyB3ImportBatch(current, preview),
      );

      if (saved) {
        // Zen-safe toast: never include R$ figures in toast text.
        toast.success(
          `${count} registro${count === 1 ? '' : 's'} da B3 importado${count === 1 ? '' : 's'}.`,
          {
            action: {
              label: 'Desfazer',
              onClick: async () => {
                await portfolio.saveState(snapshot);
                toast.success('Importação da B3 desfeita.');
              },
            },
          },
        );
        setPreview(null);
        setSelectedFileNames([]);
        onOpenChange?.(false);
      } else {
        setError('Não foi possível salvar os registros importados.');
      }
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : 'Erro ao gravar importação. Tente novamente.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setPreview(null);
    setSelectedFileNames([]);
    setError(null);
    onOpenChange?.(false);
  };

  if (!open) return null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            Importar planilhas B3 (.xlsx)
            <GlossaryHelp
              termKey="importacao_b3"
              ariaLabel="Explicação sobre importação local de planilhas da B3"
            />
          </CardTitle>
          <CardDescription>
            Suporta arquivos de Negociação (compras/vendas) e Movimentação
            (proventos, bonificações, desdobramentos, Tesouro Direto e Renda Fixa).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            role="note"
            className="mb-4 flex items-start gap-2 rounded-md border border-positive/30 bg-positive/5 p-3 text-sm text-positive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Processamento 100% local no seu navegador — seus arquivos nunca são
              enviados a servidores.
            </p>
          </div>

          <div
            data-testid="b3-import-dropzone"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-lg p-6 sm:p-8 text-center transition-colors cursor-pointer hover:border-primary/50 ${
              dragOver ? 'border-primary bg-primary/5' : 'border-border'
            }`}
          >
            <FileUp
              className="h-8 w-8 mx-auto mb-2 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-medium mb-1">
              Arraste arquivos .xlsx ou clique para selecionar
            </p>
            <p className="text-xs text-muted-foreground mb-3">
              Área do Investidor B3 → Extratos → Negociação / Movimentação (.xlsx)
            </p>
            <input
              type="file"
              accept=".xlsx"
              multiple
              className="sr-only"
              id="b3-xlsx-input"
              onChange={handleFileChange}
              data-testid="b3-xlsx-file-input"
            />
            <label
              htmlFor="b3-xlsx-input"
              className="inline-block px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 cursor-pointer"
            >
              Selecionar arquivos .xlsx
            </label>
          </div>

          {error ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-md border border-negative/30 bg-negative/10 p-3 text-sm text-negative"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : null}

          {isLoading ? (
            <div className="mt-4 flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span className="text-sm">Processando planilhas localmente...</span>
            </div>
          ) : null}

          {preview && preview.newItems.length > 0 && !isLoading ? (
            <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button
                variant="outline"
                onClick={handleReset}
                className="w-full sm:w-auto"
              >
                <X className="h-4 w-4 mr-2" aria-hidden="true" /> Cancelar
              </Button>
              <Button
                data-testid="b3-import-confirm-btn"
                onClick={handleConfirmImport}
                disabled={isLoading}
                className="w-full sm:w-auto"
              >
                <CheckCircle className="h-4 w-4 mr-2" aria-hidden="true" />{' '}
                Confirmar importação
              </Button>
            </div>
          ) : null}

          {preview && preview.newItems.length === 0 && !isLoading ? (
            <div className="mt-4 text-center">
              <p className="text-sm text-muted-foreground">
                Nenhum novo registro encontrado (todos os itens já existem na carteira ou foram ignorados).
              </p>
              <Button variant="outline" onClick={handleReset} className="mt-2">
                Limpar prévia
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {preview ? (
        <Tabs defaultValue="summary" className="w-full">
          <TabsList className="mb-4 flex-wrap h-auto">
            <TabsTrigger value="summary">Resumo</TabsTrigger>
            <TabsTrigger value="new" data-testid="b3-tab-new">
              Novos registros ({actionableNewItems.length})
            </TabsTrigger>
            <TabsTrigger value="duplicates" data-testid="b3-tab-duplicates">
              Duplicatas ignoradas ({actionableDuplicates.length})
            </TabsTrigger>
            <TabsTrigger value="warnings" data-testid="b3-tab-warnings">
              Avisos ({preview.warnings.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="summary">
            <Card>
              <CardContent className="pt-6">
                {selectedFileNames.length > 0 ? (
                  <p className="mb-3 text-xs text-muted-foreground">
                    Arquivos ({selectedFileNames.length}):{' '}
                    {selectedFileNames.join(', ')}
                  </p>
                ) : null}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="text-center" data-testid="b3-summary-new">
                    <p className="text-2xl font-bold text-positive">
                      {actionableNewItems.length}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Novos registros
                    </p>
                  </div>
                  <div className="text-center" data-testid="b3-summary-duplicates">
                    <p className="text-2xl font-bold text-warning">
                      {actionableDuplicates.length}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Duplicatas ignoradas
                    </p>
                  </div>
                  <div className="text-center" data-testid="b3-summary-warnings">
                    <p className="text-2xl font-bold text-negative">
                      {preview.warnings.length}
                    </p>
                    <p className="text-sm text-muted-foreground">Avisos</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="new">
            <Card>
              <CardHeader>
                <CardTitle>Novos registros</CardTitle>
                <CardDescription>
                  Operações, proventos e eventos corporativos prontos para gravação local.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {actionableNewItems.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    Nenhum novo registro a importar.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {actionableNewItems.map((item, idx) => {
                      const amount = getItemAmount(item);
                      return (
                        <div
                          key={`${item.fingerprint}-${idx}`}
                          className="border rounded-lg p-3"
                          data-testid={`import-item-${idx}`}
                        >
                          <div className="flex items-center justify-between mb-2 gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-medium">{item.ticker}</span>
                              <span className="text-xs text-muted-foreground">
                                ({getItemBadgeLabel(item)})
                              </span>
                            </div>
                            <span className="text-xs text-muted-foreground shrink-0">
                              {getItemDate(item)}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                            {item.order ? (
                              <>
                                <div>
                                  <span className="text-muted-foreground">Qtd:</span>{' '}
                                  <MoneyValue value={item.order.qty} kind="quantity" />
                                </div>
                                <div>
                                  <span className="text-muted-foreground">PU:</span>{' '}
                                  <MoneyValue value={item.order.unitPrice} kind="currency" />
                                </div>
                              </>
                            ) : null}
                            {amount ? (
                              <div>
                                <span className="text-muted-foreground">Valor:</span>{' '}
                                <MoneyValue value={amount} kind="currency" />
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="duplicates">
            <Card>
              <CardHeader>
                <CardTitle>Duplicatas ignoradas</CardTitle>
                <CardDescription>
                  Itens já presentes na carteira ou repetidos nos arquivos selecionados.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {actionableDuplicates.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    Nenhum registro duplicado.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {actionableDuplicates.map((item, idx) => {
                      const amount = getItemAmount(item);
                      return (
                        <div
                          key={`dup-${item.fingerprint}-${idx}`}
                          className="border-l-4 border-warning/60 rounded-r-lg p-3 text-sm"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">{item.ticker}</span>
                            <span className="text-xs text-muted-foreground">
                              {getItemBadgeLabel(item)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-muted-foreground">
                            <span>{getItemDate(item)}</span>
                            {item.order ? (
                              <span>
                                Qtd <MoneyValue value={item.order.qty} kind="quantity" />
                              </span>
                            ) : null}
                            {amount ? (
                              <span>
                                Valor <MoneyValue value={amount} kind="currency" />
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="warnings">
            <Card>
              <CardHeader>
                <CardTitle>Avisos</CardTitle>
                <CardDescription>
                  Linhas ignoradas ou alertas de normalização.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {preview.warnings.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    Nenhum aviso.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {preview.warnings.map((warning, idx) => (
                      <div
                        key={`warn-${idx}`}
                        role="alert"
                        className="flex items-start gap-2 rounded-md border border-negative/30 bg-negative/10 p-3 text-sm text-negative"
                      >
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <p>{warning}</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  );
}
