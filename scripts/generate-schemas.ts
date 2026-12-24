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

const SCHEMAS: SchemaEntry[] = [
  {
    filename: 'aportelab-v1.schema.json',
    id: 'https://aportelab.vercel.app/schemas/aportelab-v1.schema.json',
    title: 'AporteLab Portfolio Backup Envelope v1',
    description:
      'Versioned Local-First JSON backup envelope schema for AporteLab (schemaVersion: 1).',
    schema: BackupEnvelopeSchema,
  },
  {
    filename: 'aportelab-patch-v1.schema.json',
    id: 'https://aportelab.vercel.app/schemas/aportelab-patch-v1.schema.json',
    title: 'AporteLab AI Action Patch Protocol v1',
    description:
      'Strict Action Patch envelope schema (13 closed operations, max 100 ops) for Human-in-the-Loop AI agent interoperability.',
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
