import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ActionPatchSchema } from '../src/lib/ai/patch-schema';
import { BackupEnvelopeSchema } from '../src/lib/domain/schemas';

const OUTPUT_DIR = path.resolve(process.cwd(), 'public', 'schemas');

interface SchemaEntry {
  filename: string;
  id: string;
  title: string;
  description: string;
  schema: z.ZodType;
}

// v1, v2 and v3 JSON schemas in public/schemas/ are frozen for backward
// compatibility; this generator only emits v4 schemas.
const SCHEMAS: SchemaEntry[] = [
  {
    filename: 'aportelab-v4.schema.json',
    id: 'https://aportelab.vercel.app/schemas/aportelab-v4.schema.json',
    title: 'AporteLab Portfolio Backup Envelope v4',
    description:
      'Versioned Local-First JSON backup envelope schema for AporteLab (schemaVersion: 4, with v1/v2/v3 backward-compatible import, Monthly Planning & Waterfall, and multi-class asset specs).',
    schema: BackupEnvelopeSchema,
  },
  {
    filename: 'aportelab-patch-v4.schema.json',
    id: 'https://aportelab.vercel.app/schemas/aportelab-patch-v4.schema.json',
    title: 'AporteLab AI Action Patch Protocol v4',
    description:
      'Strict Action Patch envelope schema (24 closed operations, max 100 ops, schemaVersion 1, 2, 3 or 4) for Human-in-the-Loop AI agent interoperability.',
    schema: ActionPatchSchema,
  },
];

function generateSchemas(): void {
  mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const entry of SCHEMAS) {
    const rawJsonSchema = z.toJSONSchema(entry.schema, {
      target: 'draft-2020-12',
    });

    const enrichedSchema = {
      $id: entry.id,
      title: entry.title,
      description: entry.description,
      ...rawJsonSchema,
    };

    const outputPath = path.join(OUTPUT_DIR, entry.filename);
    writeFileSync(outputPath, `${JSON.stringify(enrichedSchema, null, 2)}\n`, 'utf8');
    console.log(`Generated ${path.relative(process.cwd(), outputPath)}`);
  }
}

generateSchemas();
