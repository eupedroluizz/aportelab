'use client';

import { formatCivilDateShort } from '@/components/charts/chart-format';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import {
  type AssetConfig,
  type DividendEvent,
  type Order,
} from '@/lib/domain/types';
import {
  DIVIDEND_TYPE_LABELS,
  ORDER_SIDE_LABELS,
} from './asset-detail-helpers';

interface AssetDetailOrdersDividendsProps {
  asset: AssetConfig;
  isFixedIncomeOrFund: boolean;
  assetOrders: Order[];
  assetDividends: DividendEvent[];
  assetIsUsd: boolean;
}

export function AssetDetailOrdersDividends({
  asset,
  isFixedIncomeOrFund,
  assetOrders,
  assetDividends,
  assetIsUsd,
}: AssetDetailOrdersDividendsProps) {
  return (
    <>
      <section
        aria-label={`Operações de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de operações
        </h2>
        {assetOrders.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhuma operação registrada para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-orders-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Data</th>
                  <th scope="col" className="px-3 py-2 font-medium">Operação</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Qtd</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Preço unitário
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Taxas</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Estimado
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(order.date)}
                    </td>
                    <td className="px-3 py-2">
                      {ORDER_SIDE_LABELS[order.side] ?? order.side}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={order.qty} kind="quantity" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={order.unitPrice}
                        kind="currency"
                        currency={order.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={order.fees}
                        kind="currency"
                        currency={order.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {order.isEstimatedPrice ? (
                        <Badge variant="warning">Estimado</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!isFixedIncomeOrFund ? (
      <section
        aria-label={`Proventos de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de proventos
        </h2>
        {assetDividends.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhum provento registrado para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-dividends-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Pagamento</th>
                  <th scope="col" className="px-3 py-2 font-medium">Tipo</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor bruto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">IR</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor líquido
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetDividends.map((dividend) => (
                  <tr
                    key={dividend.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(dividend.payDate)}
                    </td>
                    <td className="px-3 py-2">
                      {DIVIDEND_TYPE_LABELS[dividend.type] ?? dividend.type}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.grossAmount}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.withholdingTax}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.netAmount}
                        kind="currency"
                        currency={dividend.currency === 'USD' || assetIsUsd ? 'USD' : 'BRL'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      ) : null}
    </>
  );
}
