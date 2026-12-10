#!/usr/bin/env node
/**
 * Fetches all problems from the official Codeforces API
 * (https://codeforces.com/api/problemset.problems) and generates:
 *   1. constants/codeforcesCatalogData.ts (bundled offline catalog)
 *   2. supabase/seed_codeforces_catalog.sql (idempotent SQL seed)
 *
 * Optional: pass --sync with SUPABASE_URL and CATALOG_SYNC_SECRET env vars
 * to push directly to the `sync-problem-catalog` Edge Function.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const CF_API_URL = 'https://codeforces.com/api/problemset.problems';
const TS_OUT = path.join(ROOT, 'constants', 'codeforcesCatalogData.ts');
const SQL_OUT = path.join(ROOT, 'supabase', 'seed_codeforces_catalog.sql');

function mapDifficulty(rating) {
  if (typeof rating !== 'number' || Number.isNaN(rating)) return 'Unknown';
  if (rating <= 1200) return 'Easy';
  if (rating <= 1800) return 'Medium';
  return 'Hard';
}

function slugifyTitle(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function escapeSql(str) {
  return String(str).replace(/'/g, "''");
}

function toSqlTextArray(arr) {
  if (!arr || arr.length === 0) return "'{}'::text[]";
  return `ARRAY[${arr.map((t) => `'${escapeSql(t)}'`).join(',')}]::text[]`;
}

async function fetchCodeforcesProblems() {
  console.log(`Fetching ${CF_API_URL}...`);
  const res = await fetch(CF_API_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Codeforces API HTTP ${res.status}: ${res.statusText}`);
  }
  const json = await res.json();
  if (json.status !== 'OK' || !Array.isArray(json.result?.problems)) {
    throw new Error(`Unexpected Codeforces API response: ${json.comment || json.status}`);
  }

  const seenSlugs = new Set();
  const items = [];

  for (const p of json.result.problems) {
    if (!p.contestId || !p.index || !p.name) continue;
    const contestId = String(p.contestId).trim();
    const index = String(p.index).trim();
    const title = String(p.name).trim();
    if (!title) continue;

    const extId = `${contestId}${index}`;
    const titleSlug = slugifyTitle(title);
    const slug = titleSlug ? `${contestId}-${index.toLowerCase()}-${titleSlug}` : `${contestId}-${index.toLowerCase()}`;
    if (seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const topics = Array.isArray(p.tags)
      ? p.tags.filter((t) => typeof t === 'string' && t.trim()).slice(0, 20)
      : [];

    items.push({
      id: `cf-${contestId}-${index}`,
      platform: 'Codeforces',
      externalId: extId,
      slug,
      title,
      difficulty: mapDifficulty(p.rating),
      topics,
      url: `https://codeforces.com/problemset/problem/${contestId}/${index}`,
    });
  }

  return items;
}

function writeTsCatalog(items) {
  const header =
    '// Auto-generated from https://codeforces.com/api/problemset.problems\n' +
    "import type { ProblemCatalogItem } from '../types/problem';\n\n" +
    `export const CODEFORCES_CATALOG: ProblemCatalogItem[] = JSON.parse(${JSON.stringify(JSON.stringify(items))});\n`;
  fs.writeFileSync(TS_OUT, header, 'utf8');
  const mb = (fs.statSync(TS_OUT).size / (1024 * 1024)).toFixed(2);
  console.log(`Wrote ${items.length} problems to ${path.relative(ROOT, TS_OUT)} (${mb} MB)`);
}

function writeSqlSeed(items) {
  const chunks = [];
  chunks.push('-- Auto-generated Codeforces problem catalog seed');
  chunks.push('-- Source: https://codeforces.com/api/problemset.problems');
  chunks.push(`-- Total problems: ${items.length}\n`);

  const BATCH_SIZE = 500;
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);
    chunks.push(
      'INSERT INTO public.problem_catalog (platform, external_id, slug, title, difficulty, topics, url, is_active)\nVALUES'
    );
    const rows = batch.map(
      (x) =>
        `  ('Codeforces', '${escapeSql(x.externalId)}', '${escapeSql(x.slug)}', '${escapeSql(x.title)}', '${x.difficulty}', ${toSqlTextArray(x.topics)}, '${escapeSql(x.url)}', true)`
    );
    chunks.push(rows.join(',\n'));
    chunks.push(
      'ON CONFLICT (platform, slug) DO UPDATE SET\n' +
        '  title = EXCLUDED.title,\n' +
        '  external_id = EXCLUDED.external_id,\n' +
        '  difficulty = EXCLUDED.difficulty,\n' +
        '  topics = EXCLUDED.topics,\n' +
        '  url = EXCLUDED.url,\n' +
        '  updated_at = now();\n'
    );
  }

  fs.writeFileSync(SQL_OUT, chunks.join('\n'), 'utf8');
  const mb = (fs.statSync(SQL_OUT).size / (1024 * 1024)).toFixed(2);
  console.log(`Wrote SQL seed to ${path.relative(ROOT, SQL_OUT)} (${mb} MB)`);
}

async function syncToSupabaseEdge(items) {
  const baseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const secret = process.env.CATALOG_SYNC_SECRET;
  if (!baseUrl || !secret) {
    throw new Error('Set SUPABASE_URL and CATALOG_SYNC_SECRET to use --sync.');
  }

  const endpoint = `${baseUrl.replace(/\/$/, '')}/functions/v1/sync-problem-catalog`;
  const BATCH_SIZE = 500;
  let total = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sync-secret': secret,
      },
      body: JSON.stringify({ items: batch }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Edge sync failed at batch ${i}: HTTP ${res.status} ${text}`);
    }
    total += batch.length;
    console.log(`Synced ${total}/${items.length} to Supabase...`);
  }
}

async function main() {
  const shouldSync = process.argv.includes('--sync');
  const items = await fetchCodeforcesProblems();
  writeTsCatalog(items);
  writeSqlSeed(items);
  if (shouldSync) {
    await syncToSupabaseEdge(items);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
