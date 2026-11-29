import { handleOptions } from '../_shared/cors.ts';
import { requireAuth } from '../_shared/auth.ts';
import { errorResponse, json, HttpError } from '../_shared/errors.ts';

Deno.serve(async req => {
  const pre = handleOptions(req);
  if (pre) return pre;

  try {
    const { userClient } = await requireAuth(req);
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

    const payload = {
      p_name: required(b.name, 'name', 200),
      p_platform: b.platform,
      p_difficulty: b.difficulty,
      p_topic: optionalStr(b.topic, 'Algorithms', 100),
      p_subtopic: optionalStr(b.subtopic, 'General', 100),
      p_pattern: optionalStr(b.pattern, 'Standard Pattern', 150),
      p_url: optionalStr(b.url, null, 500),
      p_solved_date: b.solvedDate,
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
