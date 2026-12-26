'use client';

import * as React from 'react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  CIVIL_DATE_REGEX,
  DECIMAL_STRING_REGEX,
  NON_NEGATIVE_DECIMAL_STRING_REGEX,
  POSITIVE_DECIMAL_STRING_REGEX,
} from '@/lib/domain/constants';
import {
  asCivilDate,
  asDecimalString,
  type AssetConfig,
  type AssetManualOverrides,
} from '@/lib/domain/types';

export interface AssetEditPanelProps {
  asset: AssetConfig;
}

function normalizeDecimalInput(raw: string): string {
  return raw.trim().replace(/\s+/g, '').replace(',', '.');
}

export function AssetEditPanel({ asset }: AssetEditPanelProps) {
  const { portfolio } = useAppWorkspace();

  const [thesis, setThesis] = React.useState(asset.thesisNotes ?? '');
  const [savingThesis, setSavingThesis] = React.useState(false);

  const overrides = asset.manualOverrides;
  const [vpReference, setVpReference] = React.useState(overrides?.vpReference ?? '');
  const [vpReferenceDate, setVpReferenceDate] = React.useState(
    overrides?.vpReferenceDate ?? '',
  );
  const [lpa, setLpa] = React.useState(overrides?.lpa ?? '');
  const [vpa, setVpa] = React.useState(overrides?.vpa ?? '');
  const [dpaBase, setDpaBase] = React.useState(overrides?.dpaBase ?? '');
  const [manualCeiling, setManualCeiling] = React.useState(
    overrides?.manualCeiling ?? '',
  );
  const [pvpCap, setPvpCap] = React.useState(overrides?.pvpCap ?? '');
  const [savingOverrides, setSavingOverrides] = React.useState(false);
  const [clearingOverrides, setClearingOverrides] = React.useState(false);

  const fieldPrefix = `asset-${asset.id}`;

  const handleSaveThesis = async () => {
    setSavingThesis(true);
    try {
      const trimmed = thesis.trim().slice(0, 4000);
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== asset.id) return item;
          const next = { ...item };
          if (trimmed.length > 0) {
            next.thesisNotes = trimmed;
          } else {
            delete next.thesisNotes;
          }
          return next;
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível salvar a tese.');
        return;
      }
      toast.success('Tese e notas pessoais atualizadas.');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar a tese.',
      );
    } finally {
      setSavingThesis(false);
    }
  };

  const handleSaveOverrides = async () => {
    const nextOverrides: AssetManualOverrides = {};
    const errors: string[] = [];

    const validate = (
      raw: string,
      regex: RegExp,
      label: string,
    ): string | null => {
      const trimmed = raw.trim();
      if (trimmed.length === 0) return null;
      const normalized = normalizeDecimalInput(trimmed);
      if (!regex.test(normalized)) {
        errors.push(`${label} inválido.`);
        return null;
      }
      return normalized;
    };

    const vpRefNormalized = validate(vpReference, POSITIVE_DECIMAL_STRING_REGEX, 'VP de referência');
    if (vpRefNormalized) nextOverrides.vpReference = asDecimalString(vpRefNormalized);

    const dateTrimmed = vpReferenceDate.trim();
    if (dateTrimmed.length > 0) {
      if (!CIVIL_DATE_REGEX.test(dateTrimmed)) {
        errors.push('Data-base do VP inválida (use AAAA-MM-DD).');
      } else {
        nextOverrides.vpReferenceDate = asCivilDate(dateTrimmed);
      }
    }

    const lpaNormalized = validate(lpa, DECIMAL_STRING_REGEX, 'LPA');
    if (lpaNormalized) nextOverrides.lpa = asDecimalString(lpaNormalized);

    const vpaNormalized = validate(vpa, DECIMAL_STRING_REGEX, 'VPA');
    if (vpaNormalized) nextOverrides.vpa = asDecimalString(vpaNormalized);

    const dpaNormalized = validate(dpaBase, NON_NEGATIVE_DECIMAL_STRING_REGEX, 'DPA base');
    if (dpaNormalized) nextOverrides.dpaBase = asDecimalString(dpaNormalized);

    const ceilingNormalized = validate(manualCeiling, POSITIVE_DECIMAL_STRING_REGEX, 'Teto manual');
    if (ceilingNormalized) nextOverrides.manualCeiling = asDecimalString(ceilingNormalized);

    const pvpNormalized = validate(pvpCap, POSITIVE_DECIMAL_STRING_REGEX, 'Cap P/VP');
    if (pvpNormalized) nextOverrides.pvpCap = asDecimalString(pvpNormalized);

    if (errors.length > 0) {
      toast.error(errors[0]);
      return;
    }

    const hasAny = Object.keys(nextOverrides).length > 0;
    if (hasAny) nextOverrides.updatedAt = new Date().toISOString();

    setSavingOverrides(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== asset.id) return item;
          const next = { ...item };
          if (hasAny) {
            next.manualOverrides = nextOverrides;
          } else {
            delete next.manualOverrides;
          }
          return next;
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível salvar os overrides manuais.');
        return;
      }
      toast.success(
        hasAny
          ? 'Overrides manuais salvos.'
          : 'Overrides manuais removidos (campos vazios).',
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar os overrides manuais.',
      );
    } finally {
      setSavingOverrides(false);
    }
  };

  const handleClearOverrides = async () => {
    setClearingOverrides(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== asset.id) return item;
          const next = { ...item };
          delete next.manualOverrides;
          return next;
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível limpar os overrides manuais.');
        return;
      }
      setVpReference('');
      setVpReferenceDate('');
      setLpa('');
      setVpa('');
      setDpaBase('');
      setManualCeiling('');
      setPvpCap('');
      toast.success('Overrides manuais removidos.');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível limpar os overrides manuais.',
      );
    } finally {
      setClearingOverrides(false);
    }
  };

  return (
    <section
      data-testid="asset-edit-panel"
      className="grid grid-cols-1 gap-4 lg:grid-cols-2"
    >
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold text-foreground">
          Tese &amp; Notas Pessoais
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Registre sua tese de investimento e observações sobre {asset.ticker}.
        </p>
        <div className="mt-3 space-y-2">
          <Label htmlFor={`${fieldPrefix}-thesis`}>Notas pessoais</Label>
          <Textarea
            id={`${fieldPrefix}-thesis`}
            data-testid="thesis-notes-input"
            value={thesis}
            onChange={(event) => setThesis(event.target.value)}
            maxLength={4000}
            rows={6}
            placeholder="Escreva sua tese, riscos acompanhados e critérios de revisão…"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {thesis.length}/4000
            </span>
            <Button
              type="button"
              size="sm"
              data-testid="save-thesis-button"
              disabled={savingThesis}
              onClick={() => {
                void handleSaveThesis();
              }}
            >
              {savingThesis ? 'Salvando…' : 'Salvar tese'}
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Overrides Manuais
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Valores informados manualmente para os critérios de valuation.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid="clear-overrides-button"
            disabled={clearingOverrides || !overrides}
            onClick={() => {
              void handleClearOverrides();
            }}
          >
            {clearingOverrides ? 'Limpando…' : 'Limpar'}
          </Button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-vp-ref`}>VP de referência</Label>
            <Input
              id={`${fieldPrefix}-vp-ref`}
              data-testid="override-vpReference"
              inputMode="decimal"
              placeholder="Ex.: 10.50"
              value={vpReference}
              onChange={(event) => setVpReference(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-vp-date`}>Data-base do VP</Label>
            <Input
              id={`${fieldPrefix}-vp-date`}
              data-testid="override-vpReferenceDate"
              type="date"
              value={vpReferenceDate}
              onChange={(event) => setVpReferenceDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-lpa`}>LPA</Label>
            <Input
              id={`${fieldPrefix}-lpa`}
              data-testid="override-lpa"
              inputMode="decimal"
              placeholder="Ex.: 1.20"
              value={lpa}
              onChange={(event) => setLpa(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-vpa`}>VPA</Label>
            <Input
              id={`${fieldPrefix}-vpa`}
              data-testid="override-vpa"
              inputMode="decimal"
              placeholder="Ex.: 8.40"
              value={vpa}
              onChange={(event) => setVpa(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-dpa`}>DPA base</Label>
            <Input
              id={`${fieldPrefix}-dpa`}
              data-testid="override-dpaBase"
              inputMode="decimal"
              placeholder="Ex.: 0.80"
              value={dpaBase}
              onChange={(event) => setDpaBase(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-ceiling`}>Teto manual (R$)</Label>
            <Input
              id={`${fieldPrefix}-ceiling`}
              data-testid="override-manualCeiling"
              inputMode="decimal"
              placeholder="Ex.: 12.50"
              value={manualCeiling}
              onChange={(event) => setManualCeiling(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldPrefix}-pvp`}>Cap P/VP</Label>
            <Input
              id={`${fieldPrefix}-pvp`}
              data-testid="override-pvpCap"
              inputMode="decimal"
              placeholder="Ex.: 1.00"
              value={pvpCap}
              onChange={(event) => setPvpCap(event.target.value)}
            />
          </div>
        </div>

        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            size="sm"
            data-testid="save-overrides-button"
            disabled={savingOverrides}
            onClick={() => {
              void handleSaveOverrides();
            }}
          >
            {savingOverrides ? 'Salvando…' : 'Salvar overrides'}
          </Button>
        </div>
      </div>
    </section>
  );
}
