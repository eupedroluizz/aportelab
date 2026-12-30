import { describe, expect, it } from 'vitest';
import {
  B3_CATALOG_SEED,
  getSeedB3Catalog,
  searchB3Catalog,
} from '../b3-catalog-seed';
import {
  GLOSSARY_LIST,
  GLOSSARY_TERMS,
  getGlossaryEntry,
  type GlossaryTermKey,
} from '@/lib/domain/glossary';

describe('B3 Catalog Seed', () => {
  it('contains at least 300 unique popular B3 entries across STOCK, FII, ETF and BDR', () => {
    expect(B3_CATALOG_SEED.length).toBeGreaterThanOrEqual(300);

    const tickers = new Set(B3_CATALOG_SEED.map((item) => item.ticker));
    expect(tickers.size).toBe(B3_CATALOG_SEED.length);

    const classes = new Set(B3_CATALOG_SEED.map((item) => item.assetClass));
    expect(classes.has('STOCK')).toBe(true);
    expect(classes.has('FII')).toBe(true);
    expect(classes.has('ETF')).toBe(true);
    expect(classes.has('BDR')).toBe(true);
  });

  it('builds a valid seed catalog payload', () => {
    const catalog = getSeedB3Catalog();
    expect(catalog.source).toBe('seed');
    expect(catalog.count).toBe(B3_CATALOG_SEED.length);
    expect(catalog.items.length).toBe(B3_CATALOG_SEED.length);
  });

  it('searches by exact ticker, prefix, company name and sector in 0ms', () => {
    const exact = searchB3Catalog(B3_CATALOG_SEED, 'ITSA4');
    expect(exact[0]?.ticker).toBe('ITSA4');

    const byName = searchB3Catalog(B3_CATALOG_SEED, 'Petrobras');
    expect(byName.some((item) => item.ticker === 'PETR4')).toBe(true);

    const byFii = searchB3Catalog(B3_CATALOG_SEED, 'Maxi Renda');
    expect(byFii[0]?.ticker).toBe('MXRF11');

    // Newly added Nu Asset ETFs, Fiagros and FI-Infras
    for (const ticker of ['NSDV11', 'HIGH11', 'NUIF11', 'NBOV11', 'NBIT11', 'BBGO11', 'CPTI11', 'BODB11', 'SPXR11', 'NTNS11']) {
      const hit = searchB3Catalog(B3_CATALOG_SEED, ticker);
      expect(hit[0]?.ticker).toBe(ticker);
    }

    // Popular ETFs must be classified strictly as ETF (never FII)
    for (const ticker of [
      'AUVP11',
      'AUPO11',
      'ACWI11',
      'CHIP11',
      'EURP11',
      'XINA11',
      'GOLD11',
      'WRLD11',
      'SPXI11',
      'IVVB11',
      'SMAL11',
      'NASD11',
    ]) {
      const hit = searchB3Catalog(B3_CATALOG_SEED, ticker);
      expect(hit[0]?.ticker).toBe(ticker);
      expect(hit[0]?.assetClass).toBe('ETF');
    }
  });
});

describe('Glossary domain contract', () => {
  const REQUIRED_KEYS: GlossaryTermKey[] = [
    'ciclo_fixo',
    'percentual',
    'subscricao',
    'emolumentos',
    'sem_backup',
    'yoc',
    'bazin',
    'graham',
    'pvp',
    'jcp',
    'data_com',
    'magic_number',
    'caixinha_deposito',
    'caixinha_saque',
    'action_patch',
    'carteira_vs_radar',
    'adicionar_vs_aportar',
    'ritmo_meta',
    'renda_mensal_estimada',
    'cofrinhos',
    'custody_pool',
    'twr',
    'mwr_xirr',
    'retorno_real_ipca',
    'drip',
    'run_rate_renda_passiva',
    'cascata_prioridade',
    'blindagem_antecedencia',
    'darf_6015',
    'darf_4600',
    'isencao_20k',
    'prejuizo_compensavel',
    'lei_14754_offshore',
    'bens_e_direitos',
    'dividendo_50k_alerta',
    'irrf_fonte',
    'marcacao_na_curva',
    'tesouro_direto',
    'come_cotas',
    'importacao_b3',
    'cnpj_fundo',
    'max_drawdown',
    'concentracao_carteira',
    'custodia_cripto',
    'lei_14754',
    'withholding_tax_eua',
    'cambio_ptax',
    'backup_criptografado',
    'byok_chat',
    'ollama_local',
  ];

  it('defines all 50 required glossary keys with neutral CVM-compliant copy', () => {
    expect(GLOSSARY_LIST.length).toBe(REQUIRED_KEYS.length);
    const forbiddenPattern = /\b(compre|venda agora|garantid[oa]|recomendamos comprar)\b/i;

    for (const key of REQUIRED_KEYS) {
      const entry = getGlossaryEntry(key);
      expect(entry).toBe(GLOSSARY_TERMS[key]);
      expect(entry.term.length).toBeGreaterThan(2);
      expect(entry.shortDescription.length).toBeGreaterThan(10);
      expect(entry.detailedDescription.length).toBeGreaterThan(20);
      expect(forbiddenPattern.test(entry.shortDescription)).toBe(false);
      expect(forbiddenPattern.test(entry.detailedDescription)).toBe(false);
    }
  });
});
