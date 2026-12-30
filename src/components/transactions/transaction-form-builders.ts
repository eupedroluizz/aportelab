import Decimal from 'decimal.js';

import {
  asCivilDate,
  asDecimalString,
  type AssetCurrency,
  type DividendType,
  type PortfolioState,
} from '@/lib/domain/types';
import { computeJcpWithholding } from '@/lib/finance/tax';
import { createEntityId } from '@/lib/storage/repository';
import {
  cloneState,
  isValidCivilDate,
  moneyToInput,
  parseDecimalInput,
  syncDividendCashEntry,
} from './utils';

export type DraftBuildResult =
  | { ok: true; draft: PortfolioState }
  | { ok: false; error: string };

export interface DividendDraftInput {
  dividendAssetId: string;
  dividendType: DividendType;
  exDate: string;
  payDate: string;
  grossAmount: string;
  withholdingTax: string;
  dividendFxRateToBrl: string;
  dividendNote: string;
  editingId: string | null;
  isDividendUsdOrInternational: boolean;
  dividendAssetCurrency: AssetCurrency;
}

export function buildDividendDraft(
  current: PortfolioState,
  input: DividendDraftInput,
): DraftBuildResult {
  const {
    dividendAssetId,
    dividendType,
    exDate,
    payDate,
    grossAmount,
    withholdingTax,
    dividendFxRateToBrl,
    dividendNote,
    editingId,
    isDividendUsdOrInternational,
    dividendAssetCurrency,
  } = input;

  if (!isValidCivilDate(payDate)) {
    return { ok: false, error: 'Informe uma data de pagamento válida (AAAA-MM-DD).' };
  }
  if (exDate && !isValidCivilDate(exDate)) {
    return { ok: false, error: 'Informe uma data ex válida (AAAA-MM-DD) ou deixe em branco.' };
  }
  if (exDate && exDate > payDate) {
    return { ok: false, error: 'A data ex não pode ser posterior à data de pagamento.' };
  }
  if (!current.assets.some((asset) => asset.id === dividendAssetId)) {
    return { ok: false, error: 'Selecione um ativo para o provento.' };
  }
  const gross = parseDecimalInput(grossAmount);
  if (!gross || !gross.gt(0)) {
    return { ok: false, error: 'Valor bruto deve ser um número positivo.' };
  }

  let withholding = new Decimal(0);
  let net = gross;
  let taxRate = '0';

  if (dividendType === 'JCP') {
    try {
      const result = computeJcpWithholding(gross.toFixed(), asCivilDate(payDate));
      withholding = new Decimal(String(result.withholdingTax));
      net = new Decimal(String(result.netAmount));
      taxRate = String(result.taxRate);
    } catch {
      return {
        ok: false,
        error: 'Não foi possível calcular o IRRF do JCP para a data informada.',
      };
    }
  } else {
    // Para ativos USD/Exterior, o campo de retenção é o imposto retido na
    // fonte EUA (30% padrão); não há IRRF brasileiro sobre esses proventos.
    const totalWithholding = withholdingTax.trim()
      ? (parseDecimalInput(withholdingTax) ?? new Decimal(-1))
      : new Decimal(0);
    if (totalWithholding.isNegative()) {
      return {
        ok: false,
        error: 'Imposto retido deve ser um número maior ou igual a zero.',
      };
    }
    if (totalWithholding.gt(gross)) {
      return { ok: false, error: 'Imposto retido não pode ser maior que o valor bruto.' };
    }
    net = gross.minus(totalWithholding);
    taxRate = totalWithholding.div(gross).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed();
    withholding = totalWithholding;
  }

  if (dividendNote.length > 500) {
    return { ok: false, error: 'A observação deve ter no máximo 500 caracteres.' };
  }

  const draft = cloneState(current);
  const dividendId = editingId ?? createEntityId('dividend');
  const existing = editingId
    ? draft.dividends.find((dividend) => dividend.id === editingId)
    : undefined;
  const note = dividendNote.trim();
  const grossStr = moneyToInput(gross);
  const withholdingStr = moneyToInput(withholding);
  const netStr = moneyToInput(net);
  const taxRateStr = asDecimalString(taxRate);

  let parsedDividendFxRate: Decimal | undefined;
  if (isDividendUsdOrInternational && dividendFxRateToBrl.trim().length > 0) {
    const parsed = parseDecimalInput(dividendFxRateToBrl);
    if (!parsed || !parsed.gt(0)) {
      return { ok: false, error: 'Informe um câmbio USD/BRL válido e maior que zero.' };
    }
    parsedDividendFxRate = parsed;
  }

  const dividendFields = {
    assetId: dividendAssetId as PortfolioState['dividends'][number]['assetId'],
    type: dividendType,
    payDate: asCivilDate(payDate),
    grossAmount: asDecimalString(grossStr),
    withholdingTax: asDecimalString(withholdingStr),
    netAmount: asDecimalString(netStr),
    taxRate: taxRateStr,
    ...(isDividendUsdOrInternational
      ? {
          currency: dividendAssetCurrency,
          ...(parsedDividendFxRate
            ? {
                fxRateToBrl: asDecimalString(
                  parsedDividendFxRate.toFixed(),
                ),
              }
            : {}),
          foreignWithholdingTax: asDecimalString(withholdingStr),
        }
      : {}),
    ...(exDate ? { exDate: asCivilDate(exDate) } : {}),
    ...(note ? { note: note.slice(0, 500) } : {}),
  };

  if (existing) {
    Object.assign(existing, dividendFields);
    if (isDividendUsdOrInternational) {
      if (!parsedDividendFxRate) {
        delete existing.fxRateToBrl;
      }
    } else {
      delete existing.currency;
      delete existing.fxRateToBrl;
      delete existing.foreignWithholdingTax;
    }
    if (!exDate) {
      delete existing.exDate;
    }
    if (!note) {
      delete existing.note;
    }
  } else {
    draft.dividends.push({
      id: dividendId,
      ...dividendFields,
    });
  }

  syncDividendCashEntry(draft, {
    dividendId,
    payDate,
    netAmount: net,
    ...(parsedDividendFxRate ? { fxRateToBrl: parsedDividendFxRate } : {}),
  });

  return { ok: true, draft };
}
