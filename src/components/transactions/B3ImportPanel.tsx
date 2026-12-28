'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { FileUp, AlertCircle, CheckCircle, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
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
import { createEntityId } from '@/lib/storage/repository';
import {
  asCivilDate,
  asDecimalString,
  type AssetClass,
  type Order,
} from '@/lib/domain/types';
import {
  cloneState,
  createDefaultAsset,
  isValidCivilDate,
  isValidTicker,
  normalizeTickerInput,
  parseDecimalInput,
  syncOrderCashEntry,
} from './utils';

/** A parsed B3 statement item, ready to become an order + cash entry. */
export interface B3ImportItem {
  /** Normalized ticker (uppercase, validated). */
  ticker: string;
  /** Civil date YYYY-MM-DD. */
  date: string;
  side: 'BUY' | 'SELL';
  /** Decimal string, e.g. "12.5". */
  qty: string;
  /** Decimal string, e.g. "123.45". */
  unitPrice: string;
  /** Computed gross value = qty * unitPrice. */
  amount: string;
  /** Decimal string, e.g. "0". */
  fees: string;
}

export interface B3ImportWarning {
  item: B3ImportItem;
  reason: string;
}

export interface B3ImportPreview {
  newItems: B3ImportItem[];
  duplicateItems: B3ImportItem[];
  warnings: B3ImportWarning[];
  selectedFiles: string[];
}

interface ColumnMap {
  ticker?: number;
  date?: number;
  side?: number;
  qty?: number;
  unitPrice?: number;
  amount?: number;
  fees?: number;
}

/**
 * Positional fallback used when the worksheet has no detectable header row.
 * Layout follows the common B3 "Movimentação" export:
 * 0 ticker | 1 date | 2 side | 3 qty | 4 unitPrice | 5 amount | 6 fees
 */
const POSITION_COLUMNS: ColumnMap = {
  ticker: 0,
  date: 1,
  side: 2,
  qty: 3,
  unitPrice: 4,
  amount: 5,
  fees: 6,
};

const HEADER_ALIASES: Record<keyof ColumnMap, readonly string[]> = {
  ticker: [
    'ticker', 'codigo', 'código', 'acao', 'ação', 'ativo', 'simbolo',
    'símbolo', 'symbol', 'tick', 'code', 'b3',
  ],
  date: [
    'data', 'date', 'data de operacao', 'data de operação', 'data operacao',
    'data operação', 'data transacao', 'data transação',
  ],
  side: [
    'operacao', 'operação', 'tipo de operacao', 'tipo de operação',
    'operation', 'side', 'tipo', 'operacao b3', 'operação b3',
  ],
  qty: [
    'quantidade', 'qtd', 'qty', 'quantity', 'quant', 'quantidade de cotas',
    'quantidade de ações', 'qtde', 'cotas', 'acoes', 'ações',
  ],
  unitPrice: [
    'preco unitario', 'preço unitário', 'preço unitario', 'unit price',
    'unitprice', 'preço unit.', 'preco unit.', 'preco medio', 'preço médio',
  ],
  amount: [
    'valor total', 'valor', 'amount', 'total', 'valor bruto', 'valor da operacao',
    'valor da operação', 'montante', 'valor transacao', 'valor transação',
  ],
  fees: [
    'taxa', 'fees', 'custos', 'custo', 'corretagem', 'taxa de corretagem',
    'emolumentos', 'tarifa', 'fees', 'taxas',
  ],
};

function normalizeCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return '';
  if (typeof value === 'boolean') return '';
  return String(value).trim().toLowerCase();
}

function isEmptyCell(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime());
  }
  return String(value).trim() === '';
}

function isEmptyRow(row: unknown[] | undefined | null): boolean {
  if (!row || row.length === 0) return true;
  return row.every(isEmptyCell);
}

function detectColumns(rows: unknown[][]): { headerIndex: number; columns: ColumnMap } | null {
  for (let r = 0; r < Math.min(3, rows.length); r++) {
    const row = rows[r];
    if (!row) continue;
    const hits = new Map<keyof ColumnMap, number>();
    for (let c = 0; c < row.length; c++) {
      const text = normalizeCellText(row[c]);
      if (!text) continue;
      for (const key of Object.keys(HEADER_ALIASES) as Array<keyof ColumnMap>) {
        if (hits.has(key)) continue;
        for (const alias of HEADER_ALIASES[key]) {
          if (text === alias || text.includes(alias)) {
            hits.set(key, c);
            break;
          }
        }
      }
    }
    if (hits.size >= 3 && hits.has('ticker')) {
      const columns: ColumnMap = {};
      for (const [key, colIdx] of hits) {
        columns[key] = colIdx;
      }
      return { headerIndex: r, columns };
    }
  }
  return null;
}

/** Normalizes a date cell to YYYY-MM-DD, or returns null when unparseable. */
function normalizeB3Date(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    const iso = `${year}-${month}-${day}`;
    return isValidCivilDate(iso) ? iso : null;
  }
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (!text) return null;
  const slash = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (slash) {
    const day = slash[1]!.padStart(2, '0');
    const month = slash[2]!.padStart(2, '0');
    const year = slash[3]!;
    const iso = `${year}-${month}-${day}`;
    return isValidCivilDate(iso) ? iso : null;
  }
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isValidCivilDate(candidate) ? candidate : null;
  }
  return null;
}

/** Parses a numeric cell, supporting Brazilian and plain decimal formats. */
function parseDecimalCell(value: unknown): Decimal | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return new Decimal(value);
  }
  const text = String(value).trim();
  if (!text) return null;
  const decimal = parseDecimalInput(text);
  return decimal;
}

/** Infers BUY/SELL from the operation cell. Defaults to BUY. */
function parseSideCell(value: unknown): 'BUY' | 'SELL' {
  const text = normalizeCellText(value);
  if (
    text.includes('venda') ||
    text.includes('sell') ||
    text.includes('sale') ||
    text === 'v'
  ) {
    return 'SELL';
  }
  return 'BUY';
}

function placeholderItem(): B3ImportItem {
  return {
    ticker: '(?)',
    date: '—',
    side: 'BUY',
    qty: '0',
    unitPrice: '0',
    amount: '0',
    fees: '0',
  };
}

interface ParsedWorksheet {
  items: B3ImportItem[];
  warnings: B3ImportWarning[];
}

/** Parses one worksheet into valid import items and warnings. */
function parseWorksheet(rows: unknown[][]): ParsedWorksheet {
  const detection = detectColumns(rows);
  const columns: ColumnMap = detection ? detection.columns : POSITION_COLUMNS;
  const firstDataRow = detection ? detection.headerIndex + 1 : 0;

  const items: B3ImportItem[] = [];
  const warnings: B3ImportWarning[] = [];

  for (let r = firstDataRow; r < rows.length; r++) {
    const row = rows[r];
    if (!row || isEmptyRow(row)) continue;

    const tickerRaw =
      columns.ticker !== undefined ? row[columns.ticker] : undefined;
    const dateRaw =
      columns.date !== undefined ? row[columns.date] : undefined;
    const sideRaw =
      columns.side !== undefined ? row[columns.side] : undefined;
    const qtyRaw =
      columns.qty !== undefined ? row[columns.qty] : undefined;
    const unitPriceRaw =
      columns.unitPrice !== undefined ? row[columns.unitPrice] : undefined;
    const feesRaw =
      columns.fees !== undefined ? row[columns.fees] : undefined;

    const ticker = normalizeTickerInput(isEmptyCell(tickerRaw) ? '' : String(tickerRaw));
    const dateISO = normalizeB3Date(dateRaw);
    const side = parseSideCell(sideRaw);
    const qty = parseDecimalCell(qtyRaw);
    const unitPrice = parseDecimalCell(unitPriceRaw);
    const fees = parseDecimalCell(feesRaw);

    const reasons: string[] = [];
    if (!ticker) {
      reasons.push('ticker ausente');
    } else if (!isValidTicker(ticker)) {
      reasons.push('ticker inválido');
    }
    if (!dateISO) {
      reasons.push('data inválida');
    }
    if (!qty || qty.isZero()) {
      reasons.push('quantidade inválida');
    }
    if (!unitPrice || unitPrice.isZero()) {
      reasons.push('preço unitário inválido');
    }

    if (reasons.length > 0) {
      warnings.push({
        item: {
          ticker: ticker || '(?)',
          date: dateISO ?? '—',
          side,
          qty: qty?.toFixed(8) ?? '0',
          unitPrice: unitPrice?.toFixed(8) ?? '0',
          amount: '0',
          fees: '0',
        },
        reason: `Linha ${r + 1}: ${reasons.join(', ')}`,
      });
      continue;
    }

    const amount = qty!.times(unitPrice!);
    const item: B3ImportItem = {
      ticker,
      date: dateISO as string,
      side,
      qty: qty!.toFixed(),
      unitPrice: unitPrice!.toFixed(),
      amount: amount.toFixed(),
      fees: fees?.toFixed() ?? '0',
    };
    items.push(item);
  }

  return { items, warnings };
}

const decimalEquals = (a: string, b: string): boolean =>
  new Decimal(a).eq(new Decimal(b));

interface B3ImportPanelProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function B3ImportPanel({
  open = true,
  onOpenChange,
}: B3ImportPanelProps) {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;

  const [preview, setPreview] = React.useState<B3ImportPreview | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dragOver, setDragOver] = React.useState(false);

  const handleFiles = React.useCallback(
    async (files: File[]) => {
      if (!files || files.length === 0) return;
      const accepted = files.filter((file) =>
        file.name.toLowerCase().endsWith('.xlsx'),
      );
      if (accepted.length === 0) {
        setError('Por favor, selecione ao menos um arquivo .xlsx válido.');
        return;
      }

      setIsLoading(true);
      setError(null);

      const newItems: B3ImportItem[] = [];
      const duplicateItems: B3ImportItem[] = [];
      const warnings: B3ImportWarning[] = [];
      const selectedFiles: string[] = [];
      const seenInBatch = new Set<string>();

      const existingOrders = state?.orders ?? [];
      const tickerByAssetId = new Map<string, string>(
        (state?.assets ?? []).map((asset) => [
          String(asset.id),
          asset.ticker.toUpperCase(),
        ]),
      );

      for (const file of accepted) {
        selectedFiles.push(file.name);
        try {
          const XLSX = await import('read-excel-file/browser');
          const rows = (await XLSX.readSheet(file)) as unknown[][];
          if (!rows || rows.length === 0) {
            warnings.push({
              item: placeholderItem(),
              reason: `Arquivo "${file.name}" vazio — nenhuma linha encontrada`,
            });
            continue;
          }
          const parsed = parseWorksheet(rows);
          for (const item of parsed.items) {
            const key = `${item.ticker}|${item.date}|${item.side}|${item.qty}|${item.unitPrice}`;
            const existingOrder = existingOrders.find((order) => {
              const assetTicker = tickerByAssetId.get(String(order.assetId));
              return (
                assetTicker === item.ticker &&
                order.date === item.date &&
                order.side === item.side &&
                decimalEquals(order.qty, item.qty) &&
                decimalEquals(order.unitPrice, item.unitPrice)
              );
            });
            if (seenInBatch.has(key) || existingOrder) {
              duplicateItems.push(item);
              continue;
            }
            seenInBatch.add(key);
            newItems.push(item);
          }
          warnings.push(...parsed.warnings);
        } catch (fileError) {
          console.error('Erro ao ler arquivo', file.name, fileError);
          warnings.push({
            item: placeholderItem(),
            reason: `Arquivo "${file.name}" ilegível ou em formato inválido`,
          });
        }
      }

      const byDateThenTicker = (a: B3ImportItem, b: B3ImportItem) =>
        b.date.localeCompare(a.date) || a.ticker.localeCompare(b.ticker);
      newItems.sort(byDateThenTicker);
      duplicateItems.sort(byDateThenTicker);

      setPreview({ newItems, duplicateItems, warnings, selectedFiles });
      setIsLoading(false);
    },
    [state],
  );

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    await handleFiles(files);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    await handleFiles(files);
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.newItems.length === 0) return;
    if (!state) {
      setError('Status da carteira não disponível.');
      return;
    }

    const snapshot = cloneState(state);
    setIsLoading(true);
    setError(null);

    try {
      const saved = await portfolio.updatePortfolio((current) => {
        const next = cloneState(current);

        for (const item of preview.newItems) {
          let asset = next.assets.find(
            (a) => a.ticker.toUpperCase() === item.ticker,
          );
          if (!asset) {
            asset = createDefaultAsset({
              ticker: item.ticker,
              assetClass: 'STOCK' as AssetClass,
            });
            next.assets.push(asset);
          }

          const orderId = createEntityId('order');
          const order: Order = {
            id: orderId,
            assetId: asset.id,
            date: asCivilDate(item.date),
            side: item.side,
            qty: asDecimalString(item.qty),
            unitPrice: asDecimalString(item.unitPrice),
            fees: asDecimalString(item.fees),
            isEstimatedPrice: false,
            fundedBy: 'NEW_CASH',
            sequence: next.orders.length + 1,
          };
          next.orders.push(order);

          try {
            syncOrderCashEntry(next, {
              orderId,
              date: item.date,
              side: item.side,
              qty: new Decimal(item.qty),
              unitPrice: new Decimal(item.unitPrice),
              fees: new Decimal(item.fees),
              note: 'Importado via B3',
            });
          } catch (syncError) {
            console.error('Erro ao sincronizar ledger de caixa:', syncError);
          }
        }

        return next;
      });

      if (saved) {
        toast.success(
          `${preview.newItems.length} registro${preview.newItems.length === 1 ? '' : 's'} importado${preview.newItems.length === 1 ? '' : 's'}.`,
          {
            action: {
              label: 'Desfazer',
              onClick: async () => {
                await portfolio.saveState(snapshot);
                toast.success('Importação desfeita.');
              },
            },
          },
        );
        onOpenChange?.(false);
        setPreview(null);
      } else {
        setError('Não foi possível salvar os lançamentos.');
      }
    } catch (importError) {
      console.error('Erro na importação:', importError);
      setError('Erro ao importar os lançamentos. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setPreview(null);
    setError(null);
    onOpenChange?.(false);
  };

  if (!open) return null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Importar movimentos B3</CardTitle>
          <CardDescription>
            Upload de arquivos .xlsx com movimentos da B3. O processamento é feito
            100% localmente no seu navegador.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            role="note"
            className="mb-4 flex items-start gap-2 rounded-md border border-positive/30 bg-positive/5 p-3 text-sm text-positive"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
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
            className={`
              border-2 border-dashed rounded-lg p-6 sm:p-8 text-center transition-colors
              ${dragOver ? 'border-primary bg-primary/5' : 'border-border'}
              cursor-pointer hover:border-primary/50
            `}
          >
            <FileUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
            <p className="text-sm font-medium mb-1">
              Arraste arquivos .xlsx ou clique para selecionar
            </p>
            <p className="text-xs text-muted-foreground mb-3">
              Suporta arquivos do extrato B3 (Download &gt; Extrato &gt;
              Movimentação)
            </p>
            <input
              type="file"
              accept=".xlsx"
              multiple
              className="hidden"
              id="b3-xlsx-input"
              onChange={handleFileChange}
              data-testid="b3-xlsx-file-input"
            />
            <label
              htmlFor="b3-xlsx-input"
              className="inline-block px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 cursor-pointer"
            >
              Selecionar arquivos
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-md border border-negative/30 bg-negative/10 p-3 text-sm text-negative"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          {isLoading && (
            <div className="mt-4 flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="text-sm">Processando arquivo...</span>
            </div>
          )}

          {preview && preview.newItems.length > 0 && !isLoading && (
            <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="outline" onClick={handleReset} className="w-full sm:w-auto">
                <X className="h-4 w-4 mr-2" /> Cancelar
              </Button>
              <Button onClick={handleConfirmImport} disabled={isLoading} className="w-full sm:w-auto">
                <CheckCircle className="h-4 w-4 mr-2" /> Confirmar importação
              </Button>
            </div>
          )}

          {preview && preview.newItems.length === 0 && !isLoading && (
            <div className="mt-4 text-center">
              <p className="text-sm text-muted-foreground">
                Nenhum novo registro encontrado no arquivo.
              </p>
              <Button variant="outline" onClick={handleReset} className="mt-2">
                Limpar prévia
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {preview && (
        <Tabs defaultValue="summary" className="w-full">
          <TabsList className="mb-4 flex-wrap h-auto">
            <TabsTrigger value="summary">Resumo</TabsTrigger>
            <TabsTrigger value="new">Novos registros ({preview.newItems.length})</TabsTrigger>
            <TabsTrigger value="duplicates">Duplicatas ignoradas ({preview.duplicateItems.length})</TabsTrigger>
            <TabsTrigger value="warnings">Avisos ({preview.warnings.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="summary">
            <Card>
              <CardContent className="pt-6">
                {preview.selectedFiles.length > 0 && (
                  <p className="mb-3 text-xs text-muted-foreground">
                    Selecionados: {preview.selectedFiles.length} arquivo
                    {preview.selectedFiles.length === 1 ? '' : 's'} —{' '}
                    {preview.selectedFiles.join(', ')}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="text-center">
                    <p className="text-2xl font-bold text-positive">{preview.newItems.length}</p>
                    <p className="text-sm text-muted-foreground">Novos lançamentos</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-warning">{preview.duplicateItems.length}</p>
                    <p className="text-sm text-muted-foreground">Duplicatas ignoradas</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-negative">{preview.warnings.length}</p>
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
                <CardDescription>Lançamentos que serão adicionados à carteira.</CardDescription>
              </CardHeader>
              <CardContent>
                {preview.newItems.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">Nenhum novo registro a importar.</p>
                ) : (
                  <div className="space-y-3">
                    {preview.newItems.map((item, idx) => (
                      <div
                        key={`${item.ticker}-${item.date}-${item.qty}-${idx}`}
                        className="border rounded-lg p-3"
                        data-testid={`import-item-${idx}`}
                      >
                        <div className="flex items-center justify-between mb-2 gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium">{item.ticker}</span>
                            <span className="text-xs text-muted-foreground">({item.side})</span>
                          </div>
                          <span className="text-xs text-muted-foreground shrink-0">{item.date}</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div>
                            <span className="text-muted-foreground">Qtd:</span>{' '}
                            <MoneyValue value={item.qty} kind="quantity" />
                          </div>
                          <div>
                            <span className="text-muted-foreground">Preço:</span>{' '}
                            <MoneyValue value={item.unitPrice} kind="currency" />
                          </div>
                          <div>
                            <span className="text-muted-foreground">Total:</span>{' '}
                            <MoneyValue value={item.amount} kind="currency" />
                          </div>
                          <div>
                            <span className="text-muted-foreground">Taxas:</span>{' '}
                            <MoneyValue value={item.fees} kind="currency" />
                          </div>
                        </div>
                      </div>
                    ))}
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
                  Itens já existentes na carteira ou duplicados dentro da prévia.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {preview.duplicateItems.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">Nenhum registro duplicado.</p>
                ) : (
                  <div className="space-y-2">
                    {preview.duplicateItems.map((item, idx) => (
                      <div
                        key={`dup-${item.ticker}-${item.date}-${idx}`}
                        className="border-l-4 border-warning/60 rounded-r-lg p-3 text-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{item.ticker}</span>
                          <span className="text-xs text-muted-foreground">{item.side}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-muted-foreground">
                          <span>{item.date}</span>
                          <span>
                            Qtd <MoneyValue value={item.qty} kind="quantity" />
                          </span>
                          <span>
                            Preço <MoneyValue value={item.unitPrice} kind="currency" />
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="warnings">
            <Card>
              <CardHeader>
                <CardTitle>Avisos</CardTitle>
                <CardDescription>Linhas com problemas foram ignoradas.</CardDescription>
              </CardHeader>
              <CardContent>
                {preview.warnings.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">Nenhum aviso.</p>
                ) : (
                  <div className="space-y-2">
                    {preview.warnings.map((warning, idx) => (
                      <div
                        key={`warn-${idx}`}
                        role="alert"
                        className="flex items-start gap-2 rounded-md border border-negative/30 bg-negative/10 p-3 text-sm text-negative"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <p>
                          <strong>{warning.item.ticker}</strong>: {warning.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
