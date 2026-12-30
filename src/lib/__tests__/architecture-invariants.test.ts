// @vitest-environment node
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { GLOSSARY_TERMS } from '@/lib/domain/glossary';

const ROOT = process.cwd();

const MAX_MODULE_LINES = 600;
const MAX_MODULARIZED_LINE_LENGTH = 260;

/**
 * Frozen line budgets for legacy files above 600 lines.
 * No new file may be added here, and no listed file may grow past its cap.
 */
const LEGACY_LINE_BUDGETS: Record<string, number> = {
  // Frozen legacy ceilings:
  'src/components/piggybanks/CofrinhosModals.tsx': 1780,
  'src/lib/ai/context-pack.ts': 1440,
  'src/components/piggybanks/CofrinhosPage.tsx': 1320,
  'src/lib/finance/tax.ts': 1300,
  'src/components/market/AddAssetDialog.tsx': 1275,
  'src/components/goals/GoalsManager.tsx': 1255,
  'src/lib/finance/piggybanks.ts': 1160,
  'src/lib/finance/returns.ts': 1030,
  'src/lib/import/b3-xlsx-parser.ts': 1020,
  'src/components/transactions/SettingsPanel.tsx': 945,
  'src/components/market/ValuationCriteriaTable.tsx': 870,
  'src/lib/finance/daily-curve.ts': 865,
  'src/lib/market/service.ts': 835,
  'src/lib/finance/evaluator.ts': 800,
  'src/components/transactions/TransactionList.tsx': 790,
  'src/components/goals/ChallengeGrid.tsx': 775,
  'src/components/tax/TaxesPage.tsx': 730,
  'src/lib/finance/valuation.ts': 705,
  'src/lib/domain/schemas.ts': 705,
  'src/components/ai/LocalFileSyncPanel.tsx': 695,
  'src/components/onboarding/QuickStartWizard.tsx': 680,
  'src/components/goals/CustomGoalsSection.tsx': 675,
  'src/components/portfolio/PositionsTable.tsx': 665,
  'src/lib/domain/glossary.ts': 660,
  'src/lib/market/b3-catalog-seed.ts': 635,
  'src/components/layout/TickerBar.tsx': 635,
  'src/lib/finance/monthly-planner.ts': 615,
  'src/components/help/HelpTutorialPage.tsx': 605,
};

/**
 * Explicit allowlist of strictly public/structural component files (relative paths)
 * permitted to pass `sensitive={false}` to `<MoneyValue />` or `<ZenInput />`.
 */
const SENSITIVE_FALSE_ALLOWLIST = new Set([
  'src/components/charts/AllocationComparisonChartImpl.tsx',
  'src/components/charts/AssetHistoryChartImpl.tsx',
  'src/components/charts/GoalDeficitBarChartImpl.tsx',
  'src/components/goals/GoalsManager.tsx',
  'src/components/layout/TickerBar.tsx',
  'src/components/market/MacroPanel.tsx',
  'src/components/market/RebalanceSimulator.tsx',
  'src/components/market/ValuationCriteriaTable.tsx',
  'src/components/shared/MoneyValue.tsx',
  'src/components/transactions/CorporateActionForm.tsx',
]);

function isExemptLongLine(line: string): boolean {
  const trimmed = line.trim();
  if (
    trimmed.startsWith("'") ||
    trimmed.startsWith('"') ||
    trimmed.startsWith('`') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('/*')
  ) {
    return true;
  }
  if (trimmed.includes('className=')) {
    return !trimmed.includes(';') && !trimmed.includes('=>');
  }
  return (
    trimmed.includes('d="') ||
    trimmed.includes('viewBox=') ||
    /^export\s+const\s+PROMPT_|^const\s+PROMPT_/.test(trimmed)
  );
}

function walkFiles(dir: string, exts: string[]): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') {
        continue;
      }
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function isTestPath(filePath: string): boolean {
  const rel = path.relative(ROOT, filePath).split(path.sep).join('/');
  return rel.includes('/__tests__/') || /\.(test|spec)\.(ts|tsx)$/.test(rel);
}

describe('Architecture & Harness Invariants (Deterministic Guardrails)', () => {
  it('1. keeps frozen JSON schemas v1..v3 and active v4 present and valid JSON', () => {
    const requiredSchemas = [
      'public/schemas/aportelab-v1.schema.json',
      'public/schemas/aportelab-patch-v1.schema.json',
      'public/schemas/aportelab-v2.schema.json',
      'public/schemas/aportelab-patch-v2.schema.json',
      'public/schemas/aportelab-v3.schema.json',
      'public/schemas/aportelab-patch-v3.schema.json',
      'public/schemas/aportelab-v4.schema.json',
      'public/schemas/aportelab-patch-v4.schema.json',
    ];
    for (const rel of requiredSchemas) {
      const abs = path.join(ROOT, rel);
      expect(existsSync(abs), `Missing schema: ${rel}`).toBe(true);
      const parsed = JSON.parse(readFileSync(abs, 'utf-8')) as Record<string, unknown>;
      expect(typeof parsed).toBe('object');
      expect(parsed).not.toBeNull();
    }

    // Byte-level freeze: legacy schemas v1..v3 (and their patches) are immutable.
    // Migration code validates backups against the ORIGINAL payload SHA-256, so
    // any byte change here would silently break v1/v2/v3 -> v4 migrations.
    const frozenSchemaSha256: Record<string, string> = {
      'public/schemas/aportelab-v1.schema.json':
        'd86de4fb9f921272183d4fac9151524aa10d35c5ae5e86edf2692d1c101dfea3',
      'public/schemas/aportelab-patch-v1.schema.json':
        'e73ef36a93de9880253e7479e06a6509b8e3be17deb04071f9dfdcab8912b85d',
      'public/schemas/aportelab-v2.schema.json':
        '73f351a2f2e197bc1f7a4f467d2cd192e7b8d65a3b8700eb08547b4277634ff4',
      'public/schemas/aportelab-patch-v2.schema.json':
        'efceee41cf8449193b8db2bf8738386a09aa0f5b810a7bfae375a61c6227f7ae',
      'public/schemas/aportelab-v3.schema.json':
        'cd6de056f55d0b6df394a06a641d4ad2e5519dd620a21df4aadc72cb02889412',
      'public/schemas/aportelab-patch-v3.schema.json':
        '3caaa2470d6951ff9a4368cf902ed786f04c5e1c59d4f8d018580d1a2a2b3113',
    };
    for (const [rel, digest] of Object.entries(frozenSchemaSha256)) {
      const actual = createHash('sha256').update(readFileSync(path.join(ROOT, rel))).digest('hex');
      expect(actual, `Frozen schema bytes changed: ${rel}`).toBe(digest);
    }
  });

  it('2. zero-gap: every ActionPatch op in patch-schema.ts has a handler case in patch-engine/patch-ops', () => {
    const schemaSrc = readFileSync(path.join(ROOT, 'src/lib/ai/patch-schema.ts'), 'utf-8');
    const aiDir = path.join(ROOT, 'src/lib/ai');
    const patchFiles = readdirSync(aiDir)
      .filter((name) => name === 'patch-engine.ts' || /^patch-ops-.*\.ts$/.test(name))
      .map((name) => readFileSync(path.join(aiDir, name), 'utf-8'))
      .join('\n');

    const schemaOps = Array.from(schemaSrc.matchAll(/op:\s*z\.literal\('([A-Z0-9_]+)'\)/g)).map(
      (m) => m[1]!,
    );
    expect(schemaOps.length).toBeGreaterThanOrEqual(24);

    const missingInEngine = schemaOps.filter((op) => !patchFiles.includes(`case '${op}':`));
    expect(missingInEngine, `Ops missing in patch-engine/patch-ops: ${missingInEngine.join(', ')}`).toEqual(
      [],
    );
  });

  it('3. zero-gap: every literal <GlossaryHelp termKey="..." /> in src/components exists in GLOSSARY_TERMS', () => {
    const componentFiles = walkFiles(path.join(ROOT, 'src/components'), ['.ts', '.tsx']);
    const validKeys = new Set(Object.keys(GLOSSARY_TERMS));
    const missing: string[] = [];

    for (const file of componentFiles) {
      const content = readFileSync(file, 'utf-8');
      for (const match of content.matchAll(/termKey=["']([a-z0-9_]+)["']/g)) {
        const key = match[1]!;
        if (!validKeys.has(key)) {
          missing.push(`${path.relative(ROOT, file)} -> ${key}`);
        }
      }
    }

    expect(missing, `Unknown GlossaryHelp termKeys: ${missing.join('; ')}`).toEqual([]);
  });

  it('4. forbids console.log in packages/aportelab-mcp/src (protects stdio JSON-RPC)', () => {
    const mcpFiles = walkFiles(path.join(ROOT, 'packages/aportelab-mcp/src'), ['.ts']);
    const offenders: string[] = [];
    for (const file of mcpFiles) {
      const content = readFileSync(file, 'utf-8');
      if (/\bconsole\.log\s*\(/.test(content)) {
        offenders.push(path.relative(ROOT, file));
      }
    }
    expect(offenders, `console.log found in MCP server: ${offenders.join(', ')}`).toEqual([]);
  });

  it('5. prevents accidental local machine paths in src/ and packages/aportelab-mcp/src/', () => {
    const files = [
      ...walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']),
      ...walkFiles(path.join(ROOT, 'packages/aportelab-mcp/src'), ['.ts']),
    ].filter((f) => !f.endsWith('architecture-invariants.test.ts'));

    const offenders: string[] = [];
    const localPathRegex = /\/home\/[a-zA-Z0-9._-]+\/|C:\\Users\\/i;

    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      if (localPathRegex.test(content)) {
        offenders.push(path.relative(ROOT, file));
      }
    }
    expect(offenders, `Local filesystem paths found: ${offenders.join(', ')}`).toEqual([]);
  });

  it('6. zero orphan exported functions in shared/MoneyValue.tsx and shared/ZenInput.tsx', () => {
    const sharedTargets = [
      path.join(ROOT, 'src/components/shared/MoneyValue.tsx'),
      path.join(ROOT, 'src/components/shared/ZenInput.tsx'),
    ];
    const prodSrcFiles = walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']).filter(
      (f) => !isTestPath(f),
    );
    const fileContents = new Map(prodSrcFiles.map((f) => [f, readFileSync(f, 'utf-8')]));

    const orphans: string[] = [];
    for (const target of sharedTargets) {
      expect(existsSync(target), `Missing shared primitive: ${path.relative(ROOT, target)}`).toBe(
        true,
      );
      const src = readFileSync(target, 'utf-8');
      const exportedFns = Array.from(src.matchAll(/export\s+function\s+([A-Za-z0-9_]+)/g)).map(
        (m) => m[1]!,
      );
      expect(exportedFns.length).toBeGreaterThan(0);

      for (const fnName of exportedFns) {
        const usageRegex = new RegExp(`\\b${fnName}\\b`);
        let usedExternally = false;
        for (const [otherFile, otherContent] of fileContents) {
          if (otherFile === target) continue;
          if (usageRegex.test(otherContent)) {
            usedExternally = true;
            break;
          }
        }
        if (!usedExternally) {
          orphans.push(`${path.relative(ROOT, target)}::${fnName}`);
        }
      }
    }

    expect(orphans, `Orphan exported functions in shared/: ${orphans.join(', ')}`).toEqual([]);
  });

  it('7. forbids internal jargon and mulberry32 in src/components outside demo-history.ts and tests', () => {
    const componentFiles = walkFiles(path.join(ROOT, 'src/components'), ['.ts', '.tsx']).filter(
      (f) => !isTestPath(f) && path.basename(f) !== 'demo-history.ts',
    );
    const forbiddenRegex =
      /TELA \d|Tela \d · O que|alvos táteis|\bLOCF\b|mulberry32|pools de custódia/;

    const offenders: string[] = [];
    for (const file of componentFiles) {
      const content = readFileSync(file, 'utf-8');
      const match = content.match(forbiddenRegex);
      if (match) {
        offenders.push(`${path.relative(ROOT, file)} -> "${match[0]}"`);
      }
    }

    expect(offenders, `Forbidden jargon/PRNG found: ${offenders.join('; ')}`).toEqual([]);
  });

  it('8. restricts sensitive={false} strictly to the explicit public/structural allowlist', () => {
    const componentFiles = walkFiles(path.join(ROOT, 'src/components'), ['.ts', '.tsx']).filter(
      (f) => !isTestPath(f),
    );
    const offenders: string[] = [];

    for (const file of componentFiles) {
      const content = readFileSync(file, 'utf-8');
      if (/\bsensitive\s*=\s*\{\s*false\s*\}/.test(content)) {
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        if (!SENSITIVE_FALSE_ALLOWLIST.has(rel)) {
          offenders.push(rel);
        }
      }
    }

    expect(
      offenders,
      `Unauthorized sensitive={false} usage (Zen Mode leak risk): ${offenders.join(', ')}`,
    ).toEqual([]);
  });

  it('9. anti-monolith line budget: no file in src/components or src/lib exceeds 600 lines (except frozen legacy caps)', () => {
    const files = [
      ...walkFiles(path.join(ROOT, 'src/components'), ['.ts', '.tsx']),
      ...walkFiles(path.join(ROOT, 'src/lib'), ['.ts', '.tsx']),
    ].filter((f) => !isTestPath(f) && path.basename(f) !== 'demo-fixtures.ts');

    const offenders: string[] = [];
    const compactedLines: string[] = [];
    for (const file of files) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const lines = readFileSync(file, 'utf-8').split('\n');
      const lineCount = lines.length;
      const isLegacy = rel in LEGACY_LINE_BUDGETS;
      const budget = LEGACY_LINE_BUDGETS[rel] ?? MAX_MODULE_LINES;
      if (lineCount > budget) {
        offenders.push(`${rel}: ${lineCount} lines (max ${budget})`);
      }
      if (!isLegacy) {
        lines.forEach((line, idx) => {
          if (line.length > MAX_MODULARIZED_LINE_LENGTH && !isExemptLongLine(line)) {
            compactedLines.push(`${rel}:${idx + 1} (${line.length} chars)`);
          }
        });
      }
    }

    expect(
      offenders,
      `Files exceeding line budget: ${offenders.join('; ')}`,
    ).toEqual([]);
    expect(
      compactedLines,
      `Artificially compacted lines (> ${MAX_MODULARIZED_LINE_LENGTH} chars) in modularized files: ${compactedLines.join('; ')}`,
    ).toEqual([]);
  });

  it('10. documentation relative links resolve to existing files in the repository', () => {
    const docFiles = [
      path.join(ROOT, 'README.md'),
      path.join(ROOT, 'CONTRIBUTING.md'),
      path.join(ROOT, 'packages/aportelab-mcp/README.md'),
      ...walkFiles(path.join(ROOT, 'docs/adr'), ['.md']),
    ].filter((file) => existsSync(file));

    const linkRegex = /\[[^\]]+\]\(([^)]+)\)/g;
    const broken: string[] = [];

    for (const file of docFiles) {
      const content = readFileSync(file, 'utf-8');
      const dir = path.dirname(file);
      const relDoc = path.relative(ROOT, file).split(path.sep).join('/');
      for (const match of content.matchAll(linkRegex)) {
        const rawTarget = (match[1] ?? '').trim();
        if (
          !rawTarget ||
          rawTarget.startsWith('http://') ||
          rawTarget.startsWith('https://') ||
          rawTarget.startsWith('mailto:') ||
          rawTarget.startsWith('#')
        ) {
          continue;
        }
        const targetPath = rawTarget.split('#')[0]?.split('?')[0] ?? '';
        if (!targetPath) continue;
        const resolved = path.resolve(dir, targetPath);
        if (!existsSync(resolved)) {
          broken.push(`${relDoc} -> ${rawTarget}`);
        }
      }
    }

    expect(broken, `Broken relative Markdown links: ${broken.join('; ')}`).toEqual([]);
  });
});
