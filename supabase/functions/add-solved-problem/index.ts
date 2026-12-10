import { handleOptions } from '../_shared/cors.ts';
import { requireAuth } from '../_shared/auth.ts';
import { errorResponse, json, HttpError } from '../_shared/errors.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';

const ALLOWED_PLATFORMS = new Set(['LeetCode', 'Codeforces', 'CodeChef']);
const ALLOWED_DIFFICULTIES = new Set(['Easy', 'Medium', 'Hard']);
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

Deno.serve(async req => {
  const pre = handleOptions(req);
  if (pre) return pre;

  try {
    const { userId, userClient, serviceClient } = await requireAuth(req);
    await enforceRateLimit(serviceClient, userId, 'add_problem', 30, 60);
    const b = await req.json();

    const required = (v: unknown, n: string, max: number) => {
      if (typeof v !== 'string' || !v.trim() || v.length > max) {
        throw new HttpError(400, `Invalid ${n}.`);
      }
      return v.trim();
    };

    const optionalStr = (v: unknown, fallback: string | null, max: number): string | null => {
      if (v === undefined || v === null) return fallback;
      if (typeof v !== 'string') return fallback;
      const trimmed = v.trim();
      if (!trimmed) return fallback;
      if (trimmed.length > max) {
        throw new HttpError(400, 'Input exceeds allowed character length.');
      }
      return trimmed;
    };

    const language = typeof b.language === 'string' && b.language.trim() ? b.language.trim() : 'python';
    if (!['python', 'cpp', 'java'].includes(language)) {
      throw new HttpError(400, 'Unsupported language.');
    }

    const platform = typeof b.platform === 'string' ? b.platform.trim() : '';
    if (!ALLOWED_PLATFORMS.has(platform)) {
      throw new HttpError(400, 'Unsupported platform.');
    }

    const difficulty = typeof b.difficulty === 'string' ? b.difficulty.trim() : '';
    if (!ALLOWED_DIFFICULTIES.has(difficulty)) {
      throw new HttpError(400, 'Unsupported difficulty.');
    }

    const solvedDate = typeof b.solvedDate === 'string' ? b.solvedDate.trim() : '';
    if (!DATE_ONLY_RE.test(solvedDate)) {
      throw new HttpError(400, 'Invalid solvedDate format (expected YYYY-MM-DD).');
    }

    const cleanUrl = optionalStr(b.url, null, 500);
    if (cleanUrl && !/^https:\/\//i.test(cleanUrl)) {
      throw new HttpError(400, 'Problem URL must use https://.');
    }

    const payload = {
      p_name: required(b.name, 'name', 200),
      p_platform: platform,
      p_difficulty: difficulty,
      p_topic: optionalStr(b.topic, 'Algorithms', 100),
      p_subtopic: optionalStr(b.subtopic, 'General', 100),
      p_pattern: optionalStr(b.pattern, 'Standard Pattern', 150),
      p_url: cleanUrl,
      p_solved_date: solvedDate,
      p_catalog_problem_id: b.catalogProblemId || null,
      p_language: language,
      p_source_code: optionalStr(b.sourceCode, null, 50000),
      p_explanation: optionalStr(b.explanation, null, 5000),
      p_time_complexity: optionalStr(b.timeComplexity, null, 50),
      p_space_complexity: optionalStr(b.spaceComplexity, null, 50),
    };

    const { data, error } = await userClient.rpc('add_solved_problem_atomic', payload);
    if (error) {
      throw new HttpError(400, 'Could not add the solved problem.');
    }
    return json(data, 201);
  } catch (e) {
    return errorResponse(e);
  }
});
