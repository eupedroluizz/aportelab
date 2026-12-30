/**
 * Deterministic chronological position state machine per assetId (B3 / RFB rules).
 * Separates fiscal accumulators (qty, fiscalCostBasis, averagePrice, realizedPnL)
 * from external pocket cash-flow basis (netExternalCostBasis).
 */

import { EVENT_PRIORITY } from '@/lib/domain/constants';
import type {
  AssetConfig,
  AssetId,
  CivilDate,
  CorporateAction,
  DividendEvent,
  Order,
  TickerSymbol,
} from '@/lib/domain/types';
import {
  D,
  ONE,
  ZERO,
  addMonthsToCivilDate,
  clampMinZero,
  compareCivilDates,
  getCivilDateMonth,
  type Decimal,
} from './decimal';

export class InsufficientPositionError extends Error {
  readonly assetId: AssetId;
  readonly sellQty: Decimal;
  readonly availableQty: Decimal;
  readonly date: CivilDate;

  constructor(
    assetId: AssetId,
    sellQty: Decimal,
    availableQty: Decimal,
    date: CivilDate,
  ) {
    super(
      `Cannot sell ${sellQty.toFixed()} shares of ${assetId} on ${date}; only ${availableQty.toFixed()} available.`,
    );
    this.name = 'InsufficientPositionError';
    this.assetId = assetId;
    this.sellQty = sellQty;
    this.availableQty = availableQty;
    this.date = date;
  }
}

export interface MonthlyPerShareIncome {
  /** YYYY-MM */
  month: string;
  amountPerShare: Decimal;
}

export interface AssetPositionState {
  assetId: AssetId;
  activeTicker: TickerSymbol;
  tickerHistory: TickerSymbol[];
  qty: Decimal;
  fiscalCostBasis: Decimal;
  averagePrice: Decimal;
  netExternalCostBasis: Decimal;
  realizedPnL: Decimal;
  netDividendsReceived: Decimal;
  netDividends12m: Decimal;
  netDividends12mPerShare: Decimal;
  monthlyDividends12mPerShare: MonthlyPerShareIncome[];
  amortizationTotalReceived: Decimal;
  amortizationExcessTaxable: Decimal;
  fractionalSharesRemoved: Decimal;
  fractionalCostRemoved: Decimal;
}

type TimelineEvent =
  | {
      kind: 'CORPORATE_ACTION';
      date: CivilDate;
      priority: number;
      sequence: number;
      id: string;
      action: CorporateAction;
    }
  | {
      kind: 'ORDER';
      date: CivilDate;
      priority: number;
      sequence: number;
      id: string;
      order: Order;
    }
  | {
      kind: 'DIVIDEND';
      date: CivilDate;
      priority: number;
      sequence: number;
      id: string;
      dividend: DividendEvent;
    };

export interface ComputePositionParams {
  asset: Pick<AssetConfig, 'id' | 'ticker' | 'tickerHistory' | 'currency'>;
  orders: ReadonlyArray<Order>;
  corporateActions: ReadonlyArray<CorporateAction>;
  dividends: ReadonlyArray<DividendEvent>;
  asOfDate?: CivilDate;
}

function getActionPriority(action: CorporateAction): number {
  return action.type === 'AMORTIZATION'
    ? EVENT_PRIORITY.AMORTIZATION
    : EVENT_PRIORITY.CORPORATE_ACTION;
}

function getOrderPriority(order: Order): number {
  if (order.side === 'SELL') {
    return EVENT_PRIORITY.SELL;
  }
  return order.side === 'SUBSCRIPTION'
    ? EVENT_PRIORITY.SUBSCRIPTION
    : EVENT_PRIORITY.BUY;
}

function compareTimelineEvents(a: TimelineEvent, b: TimelineEvent): number {
  const dateCmp = compareCivilDates(a.date, b.date);
  if (dateCmp !== 0) return dateCmp;
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.sequence !== b.sequence) return a.sequence - b.sequence;
  return a.id.localeCompare(b.id);
}

/**
 * Replays all chronological events for a single assetId and produces the exact
 * fiscal and pocket-cash position state.
 */
export function computeAssetPosition(
  params: ComputePositionParams,
): AssetPositionState {
  const { asset, orders, corporateActions, dividends, asOfDate } = params;

  const events: TimelineEvent[] = [];

  for (const action of corporateActions) {
    if (action.assetId !== asset.id) continue;
    if (asOfDate && compareCivilDates(action.date, asOfDate) > 0) continue;
    events.push({
      kind: 'CORPORATE_ACTION',
      date: action.date,
      priority: getActionPriority(action),
      sequence: action.sequence ?? 0,
      id: action.id,
      action,
    });
  }

  for (const order of orders) {
    if (order.assetId !== asset.id) continue;
    if (asOfDate && compareCivilDates(order.date, asOfDate) > 0) continue;
    events.push({
      kind: 'ORDER',
      date: order.date,
      priority: getOrderPriority(order),
      sequence: order.sequence ?? 0,
      id: order.id,
      order,
    });
  }

  for (const dividend of dividends) {
    if (dividend.assetId !== asset.id) continue;
    if (asOfDate && compareCivilDates(dividend.payDate, asOfDate) > 0) continue;
    events.push({
      kind: 'DIVIDEND',
      date: dividend.payDate,
      priority: EVENT_PRIORITY.DIVIDEND,
      sequence: 0,
      id: dividend.id,
      dividend,
    });
  }

  events.sort(compareTimelineEvents);

  // Determine the 12-month trailing dividend window cutoff.
  const effectiveAsOf =
    asOfDate ?? (events.length > 0 ? events[events.length - 1]!.date : undefined);
  const window12mStart = effectiveAsOf
    ? addMonthsToCivilDate(effectiveAsOf, -12)
    : undefined;

  let activeTicker: TickerSymbol = asset.ticker;
  const tickerHistory: TickerSymbol[] = [...asset.tickerHistory];

  let qty = ZERO;
  let fiscalCostBasis = ZERO;
  let averagePrice = ZERO;
  let netExternalCostBasis = ZERO;
  let realizedPnL = ZERO;
  let netDividendsReceived = ZERO;
  let netDividends12m = ZERO;
  let netDividends12mPerShare = ZERO;
  const monthlyPerShareMap = new Map<string, Decimal>();
  let amortizationTotalReceived = ZERO;
  let amortizationExcessTaxable = ZERO;
  let fractionalSharesRemoved = ZERO;
  let fractionalCostRemoved = ZERO;

  const scaleTrailingPerShareMetrics = (ratio: Decimal): void => {
    if (ratio.lte(ZERO) || ratio.equals(ONE)) return;
    netDividends12mPerShare = netDividends12mPerShare.div(ratio);
    for (const [month, val] of monthlyPerShareMap.entries()) {
      monthlyPerShareMap.set(month, val.div(ratio));
    }
  };

  for (const event of events) {
    if (event.kind === 'ORDER') {
      const { order } = event;
      const q = D(order.qty);
      const p = D(order.unitPrice);
      const f = D(order.fees);

      if (q.lte(ZERO)) {
        throw new RangeError(`Order ${order.id} quantity must be positive.`);
      }
      if (p.isNegative() || f.isNegative()) {
        throw new RangeError(
          `Order ${order.id} price and fees must be non-negative.`,
        );
      }

      // Resolve USD -> BRL fx rate.
      // - order.currency === 'USD' with fxRateToBrl -> use it.
      // - order.currency === 'USD' without fxRateToBrl -> defensive factor 1 (never invent, never NaN).
      // - asset.currency === 'USD' with fxRateToBrl -> use it.
      let fxRate = ONE;
      if (order.currency === 'USD') {
        fxRate = order.fxRateToBrl ? D(order.fxRateToBrl) : ONE;
      } else if (asset.currency === 'USD' && order.fxRateToBrl) {
        fxRate = D(order.fxRateToBrl);
      }

      if (order.side === 'BUY' || order.side === 'SUBSCRIPTION') {
        // totalCost in native currency, converted to BRL when USD.
        const totalCostNative = q.times(p).plus(f);
        const totalCost = totalCostNative.times(fxRate);
        qty = qty.plus(q);
        fiscalCostBasis = fiscalCostBasis.plus(totalCost);
        netExternalCostBasis = netExternalCostBasis.plus(totalCost);
        averagePrice = fiscalCostBasis.div(qty);
      } else {
        // SELL
        if (q.gt(qty)) {
          throw new InsufficientPositionError(asset.id, q, qty, order.date);
        }
        // netProceeds in native currency, converted to BRL when USD.
        const netProceedsNative = q.times(p).minus(f);
        const netProceeds = netProceedsNative.times(fxRate);
        if (q.equals(qty)) {
          // Full zero-out: exact reset with zero floating/decimal residual.
          const costOut = fiscalCostBasis;
          realizedPnL = realizedPnL.plus(netProceeds.minus(costOut));
          qty = ZERO;
          fiscalCostBasis = ZERO;
          averagePrice = ZERO;
          netExternalCostBasis = ZERO;
        } else {
          // Partial sell: averagePrice remains strictly unchanged.
          const costOut = q.times(averagePrice);
          const extCostOut = netExternalCostBasis.times(q).div(qty);
          realizedPnL = realizedPnL.plus(netProceeds.minus(costOut));
          qty = qty.minus(q);
          fiscalCostBasis = fiscalCostBasis.minus(costOut);
          netExternalCostBasis = clampMinZero(
            netExternalCostBasis.minus(extCostOut),
          );
        }
      }
    } else if (event.kind === 'CORPORATE_ACTION') {
      const { action } = event;
      const factor = D(action.factor);

      switch (action.type) {
        case 'SPLIT': {
          if (factor.lte(ONE)) {
            throw new RangeError(
              `SPLIT factor for ${action.id} must be > 1 (got ${action.factor}).`,
            );
          }
          if (qty.gt(ZERO)) {
            qty = qty.times(factor);
            averagePrice = fiscalCostBasis.div(qty);
          }
          scaleTrailingPerShareMetrics(factor);
          break;
        }
        case 'REVERSE_SPLIT': {
          if (factor.lte(ZERO) || factor.gte(ONE)) {
            throw new RangeError(
              `REVERSE_SPLIT factor for ${action.id} must be in (0, 1) (got ${action.factor}).`,
            );
          }
          if (qty.gt(ZERO)) {
            const qTeor = qty.times(factor);
            const qNew = qTeor.floor();
            const qFrac = qTeor.minus(qNew);
            const fracRatio = qFrac.div(qTeor);
            const cFrac = fiscalCostBasis.times(fracRatio);
            const extFrac = netExternalCostBasis.times(fracRatio);

            fractionalSharesRemoved = fractionalSharesRemoved.plus(qFrac);
            fractionalCostRemoved = fractionalCostRemoved.plus(cFrac);

            qty = qNew;
            if (qty.isZero()) {
              fiscalCostBasis = ZERO;
              averagePrice = ZERO;
              netExternalCostBasis = ZERO;
            } else {
              fiscalCostBasis = fiscalCostBasis.minus(cFrac);
              averagePrice = fiscalCostBasis.div(qty);
              netExternalCostBasis = clampMinZero(
                netExternalCostBasis.minus(extFrac),
              );
            }
          }
          scaleTrailingPerShareMetrics(factor);
          break;
        }
        case 'BONUS': {
          if (factor.lte(ZERO)) {
            throw new RangeError(
              `BONUS factor for ${action.id} must be > 0 (got ${action.factor}).`,
            );
          }
          const attributedUnitCost = D(action.attributedUnitCost ?? '0');
          if (attributedUnitCost.isNegative()) {
            throw new RangeError(
              `BONUS attributedUnitCost for ${action.id} cannot be negative.`,
            );
          }
          if (qty.gt(ZERO)) {
            const qBonif = qty.times(factor).floor();
            if (qBonif.gt(ZERO)) {
              const bonusCost = qBonif.times(attributedUnitCost);
              const bonusFactor = qty.plus(qBonif).div(qty);
              fiscalCostBasis = fiscalCostBasis.plus(bonusCost);
              qty = qty.plus(qBonif);
              averagePrice = fiscalCostBasis.div(qty);
              scaleTrailingPerShareMetrics(bonusFactor);
              // netExternalCostBasis intentionally NOT increased (IN RFB 1.585/2015).
            }
          }
          break;
        }
        case 'AMORTIZATION': {
          const totalAmortization =
            action.cashAmount !== undefined
              ? D(action.cashAmount)
              : qty.times(D(action.unitCashAmount ?? '0'));
          if (totalAmortization.isNegative()) {
            throw new RangeError(
              `AMORTIZATION amount for ${action.id} cannot be negative.`,
            );
          }
          if (totalAmortization.gt(ZERO)) {
            amortizationTotalReceived =
              amortizationTotalReceived.plus(totalAmortization);
            if (totalAmortization.lte(fiscalCostBasis)) {
              fiscalCostBasis = fiscalCostBasis.minus(totalAmortization);
              averagePrice = qty.gt(ZERO) ? fiscalCostBasis.div(qty) : ZERO;
            } else {
              const excess = totalAmortization.minus(fiscalCostBasis);
              fiscalCostBasis = ZERO;
              averagePrice = ZERO;
              amortizationExcessTaxable =
                amortizationExcessTaxable.plus(excess);
            }
            netExternalCostBasis = clampMinZero(
              netExternalCostBasis.minus(totalAmortization),
            );
          }
          break;
        }
        case 'TICKER_CHANGE': {
          if (factor.lte(ZERO)) {
            throw new RangeError(
              `TICKER_CHANGE factor for ${action.id} must be > 0.`,
            );
          }
          if (qty.gt(ZERO) && !factor.equals(ONE)) {
            qty = qty.times(factor);
            averagePrice = fiscalCostBasis.div(qty);
          }
          scaleTrailingPerShareMetrics(factor);
          if (action.newTicker && action.newTicker !== activeTicker) {
            if (!tickerHistory.includes(activeTicker)) {
              tickerHistory.push(activeTicker);
            }
            activeTicker = action.newTicker;
          }
          break;
        }
        case 'COME_COTAS': {
          if (factor.lte(ZERO) || factor.gt(ONE)) {
            throw new RangeError(
              `COME_COTAS factor for ${action.id} must be in (0, 1] (got ${action.factor}).`,
            );
          }
          if (qty.gt(ZERO)) {
            // Semi-annual fund withholding tax retains a fraction of quotas.
            // fiscalCostBasis and netExternalCostBasis remain intact, raising
            // residual averagePrice without realizing B3 DARF 6015 gain/loss.
            qty = qty.times(factor);
            averagePrice = fiscalCostBasis.div(qty);
          }
          break;
        }
      }
    } else {
      // DIVIDEND
      const { dividend } = event;
      // netAmount is already net in the event's currency; never subtract
      // foreignWithholdingTax twice. Convert to BRL when currency is USD.
      let net = D(dividend.netAmount);
      if (
        (dividend.currency === 'USD' || asset.currency === 'USD') &&
        dividend.fxRateToBrl &&
        D(dividend.fxRateToBrl).gt(ZERO)
      ) {
        net = net.times(D(dividend.fxRateToBrl));
      }
      netDividendsReceived = netDividendsReceived.plus(net);

      const isIn12mWindow =
        window12mStart === undefined ||
        compareCivilDates(dividend.payDate, window12mStart) > 0;

      if (isIn12mWindow) {
        netDividends12m = netDividends12m.plus(net);

        let unitNet = ZERO;
        if (dividend.perUnitGross !== undefined) {
          const grossPerUnit = D(dividend.perUnitGross);
          const taxRate = D(dividend.taxRate);
          unitNet = grossPerUnit.times(ONE.minus(taxRate));
        } else if (
          dividend.qtyAtExDate !== undefined &&
          D(dividend.qtyAtExDate).gt(ZERO)
        ) {
          unitNet = net.div(D(dividend.qtyAtExDate));
        } else if (qty.gt(ZERO)) {
          unitNet = net.div(qty);
        }

        if (unitNet.gt(ZERO)) {
          netDividends12mPerShare = netDividends12mPerShare.plus(unitNet);
          const month = getCivilDateMonth(dividend.payDate);
          const prev = monthlyPerShareMap.get(month) ?? ZERO;
          monthlyPerShareMap.set(month, prev.plus(unitNet));
        }
      }
    }
  }

  const monthlyDividends12mPerShare: MonthlyPerShareIncome[] = Array.from(
    monthlyPerShareMap.entries(),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amountPerShare]) => ({ month, amountPerShare }));

  return {
    assetId: asset.id,
    activeTicker,
    tickerHistory,
    qty,
    fiscalCostBasis,
    averagePrice,
    netExternalCostBasis,
    realizedPnL,
    netDividendsReceived,
    netDividends12m,
    netDividends12mPerShare,
    monthlyDividends12mPerShare,
    amortizationTotalReceived,
    amortizationExcessTaxable,
    fractionalSharesRemoved,
    fractionalCostRemoved,
  };
}
