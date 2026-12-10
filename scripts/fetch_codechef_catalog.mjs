#!/usr/bin/env node
/**
 * Fetches all rated problems from CodeChef's official problem list API
 * (https://www.codechef.com/api/list/problems) and generates:
 *   1. constants/codechefCatalogData.ts (bundled offline catalog)
 *   2. supabase/seed_codechef_catalog.sql (idempotent SQL seed)
 *
 * Optional: pass --sync with SUPABASE_URL and CATALOG_SYNC_SECRET env vars
 * to push directly to the `sync-problem-catalog` Edge Function.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TS_OUT = path.join(ROOT, 'constants', 'codechefCatalogData.ts');
const SQL_OUT = path.join(ROOT, 'supabase', 'seed_codechef_catalog.sql');

const PAGE_LIMIT = 100;

function mapDifficulty(rawRating) {
  const rating = Number(rawRating);
  if (!Number.isFinite(rating) || rating <= 0) return 'Unknown';
  if (rating <= 1200) return 'Easy';
  if (rating <= 1800) return 'Medium';
  return 'Hard';
}

function escapeSql(str) {
  return String(str).replace(/'/g, "''");
}

function toSqlTextArray(arr) {
  if (!arr || arr.length === 0) return "'{}'::text[]";
  return `ARRAY[${arr.map((t) => `'${escapeSql(t)}'`).join(',')}]::text[]`;
}

async function fetchPage(page) {
  const url =
    `https://www.codechef.com/api/list/problems?page=${page}&limit=${PAGE_LIMIT}` +
    `&sort_by=difficulty_rating&sort_order=asc&search=&category=rated` +
    `&start_rating=0&end_rating=5000&topic=&tags=&group=all`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'MemoryStack-CatalogSync/1.0',
    },
  });
  if (!res.ok) {
    throw new Error(`CodeChef API page ${page} HTTP ${res.status}: ${res.statusText}`);
  }
  return res.json();
}

async function fetchAllCodeChefProblems() {
  const first = await fetchPage(0);
  const totalCount = Number(first.count || 0);
  const totalPages = Math.ceil(totalCount / PAGE_LIMIT);
  console.log(`CodeChef API reports ${totalCount} problems across ${totalPages} pages.`);

  const allRows = [...(first.data || [])];
  const CONCURRENCY = 6;

  for (let start = 1; start < totalPages; start += CONCURRENCY) {
    const batch = [];
    for (let p = start; p < Math.min(start + CONCURRENCY, totalPages); p++) {
      batch.push(fetchPage(p));
    }
    const results = await Promise.all(batch);
    for (const r of results) {
      if (Array.isArray(r.data)) allRows.push(...r.data);
    }
    if (start % 18 === 1 || start + CONCURRENCY >= totalPages) {
      console.log(`Fetched ${allRows.length}/${totalCount} CodeChef problems...`);
    }
  }

  const seenSlugs = new Set();
  const items = [];

  for (const p of allRows) {
    const code = String(p.code || '').trim();
    const name = String(p.name || '').trim();
    if (!code || !name) continue;

    const slug = code.toLowerCase();
    if (seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const topics = [];
    if (p.contest_code) topics.push(String(p.contest_code).trim());

    items.push({
      id: `cc-${slug}`,
      platform: 'CodeChef',
      externalId: code,
      slug,
      title: name,
      difficulty: mapDifficulty(p.difficulty_rating),
      topics,
      url: `https://www.codechef.com/problems/${code}`,
    });
  }

  return items;
}

function writeTsCatalog(items) {
  const header =
    '// Auto-generated from https://www.codechef.com/api/list/problems\n' +
    "import type { ProblemCatalogItem } from '../types/problem';\n\n" +
    `export const CODECHEF_CATALOG: ProblemCatalogItem[] = JSON.parse(${JSON.stringify(JSON.stringify(items))});\n`;
  fs.writeFileSync(TS_OUT, header, 'utf8');
  const mb = (fs.statSync(TS_OUT).size / (1024 * 1024)).toFixed(2);
  console.log(`Wrote ${items.length} problems to ${path.relative(ROOT, TS_OUT)} (${mb} MB)`);
}

function writeSqlSeed(items) {
  const chunks = [];
  chunks.push('-- Auto-generated CodeChef problem catalog seed');
  chunks.push('-- Source: https://www.codechef.com/api/list/problems');
  chunks.push(`-- Total problems: ${items.length}\n`);

  const BATCH_SIZE = 500;
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);
    chunks.push(
      'INSERT INTO public.problem_catalog (platform, external_id, slug, title, difficulty, topics, url, is_active)\nVALUES'
    );
    const rows = batch.map(
      (x) =>
        `  ('CodeChef', '${escapeSql(x.externalId)}', '${escapeSql(x.slug)}', '${escapeSql(x.title)}', '${x.difficulty}', ${toSqlTextArray(x.topics)}, '${escapeSql(x.url)}', true)`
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
  const items = await fetchAllCodeChefProblems();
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
