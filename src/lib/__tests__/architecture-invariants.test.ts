// @vitest-environment node
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { GLOSSARY_TERMS } from '@/lib/domain/glossary';

const ROOT = process.cwd();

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

describe('Architecture & Harness Invariants (Deterministic Guardrails)', () => {
  it('keeps frozen JSON schemas v1..v3 and active v4 present and valid JSON', () => {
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
  });

  it('zero-gap: every ActionPatch op in patch-schema.ts has a handler case in patch-engine.ts', () => {
    const schemaSrc = readFileSync(path.join(ROOT, 'src/lib/ai/patch-schema.ts'), 'utf-8');
    const engineSrc = readFileSync(path.join(ROOT, 'src/lib/ai/patch-engine.ts'), 'utf-8');

    const schemaOps = Array.from(schemaSrc.matchAll(/op:\s*z\.literal\('([A-Z0-9_]+)'\)/g)).map(
      (m) => m[1]!,
    );
    expect(schemaOps.length).toBeGreaterThanOrEqual(24);

    const missingInEngine = schemaOps.filter((op) => !engineSrc.includes(`case '${op}':`));
    expect(missingInEngine, `Ops missing in patch-engine.ts: ${missingInEngine.join(', ')}`).toEqual(
      [],
    );
  });

  it('zero-gap: every literal <GlossaryHelp termKey="..." /> in src/components exists in GLOSSARY_TERMS', () => {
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

  it('forbids console.log in packages/aportelab-mcp/src (protects stdio JSON-RPC)', () => {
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

  it('prevents accidental local machine paths in src/ and packages/aportelab-mcp/src/', () => {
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
});
