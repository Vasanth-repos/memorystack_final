import { handleOptions } from '../_shared/cors.ts';
import { requireAuth, ownedRevision } from '../_shared/auth.ts';
import { errorResponse, json, HttpError } from '../_shared/errors.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import { generateJson } from '../_shared/aiProvider.ts';
import { parseGeneratedProblem } from '../_shared/schemas.ts';
import { judge } from '../_shared/judgeProvider.ts';

const publicShape = (p: any) => ({
  id: p.id,
  revisionId: p.revision_id,
  title: p.title,
  statement: p.statement,
  difficulty: p.difficulty,
  topic: p.topic,
  subtopic: p.subtopic,
  pattern: p.pattern,
  inputFormat: p.input_format,
  outputFormat: p.output_format,
  constraints: p.constraints,
  examples: p.examples,
  starterCode: p.starter_code,
  allowedLanguages: p.allowed_languages,
});

Deno.serve(async req => {
  const pre = handleOptions(req);
  if (pre) return pre;

  try {
    const { userId, userClient, serviceClient } = await requireAuth(req);
    const { revisionId } = await req.json();
    if (typeof revisionId !== 'string' || !revisionId.trim()) {
      throw new HttpError(400, 'Invalid revision.');
    }
    const r = await ownedRevision(userClient, userId, revisionId);
    if (!r.reviewed_at) {
      throw new HttpError(403, 'Review the previous solution before continuing.');
    }

    const { data: existing } = await userClient
      .from('practice_problems')
      .select('*')
      .eq('revision_id', revisionId)
      .eq('generation_status', 'ready')
      .maybeSingle();
    if (existing) return json(publicShape(existing));

    const problem = r.problems;

    // 1. Pick a similar, unsolved problem from problem_catalog in the same topic
    let catalogItem: any = null;
    const { data: userSolvedRows } = await userClient
      .from('problems')
      .select('name, catalog_problem_id')
      .eq('user_id', userId)
      .limit(500);
    const solvedTitles = new Set(
      (userSolvedRows ?? []).map((x: any) => String(x.name ?? '').trim().toLowerCase()).filter(Boolean)
    );
    if (problem.name) solvedTitles.add(String(problem.name).trim().toLowerCase());
    const solvedCatalogIds = new Set(
      (userSolvedRows ?? []).map((x: any) => x.catalog_problem_id).filter(Boolean)
    );
    if (problem.catalog_problem_id) solvedCatalogIds.add(problem.catalog_problem_id);

    const searchTopics = [problem.topic, problem.subtopic]
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map(t => t.trim());

    if (searchTopics.length > 0) {
      const { data: topicCandidates } = await serviceClient
        .from('problem_catalog')
        .select('*')
        .eq('is_active', true)
        .not('statement', 'is', null)
        .overlaps('topics', searchTopics)
        .limit(50);

      const unsolved = (topicCandidates ?? []).filter(
        (c: any) =>
          c.statement &&
          Array.isArray(c.visible_tests) &&
          c.visible_tests.length > 0 &&
          !solvedCatalogIds.has(c.id) &&
          !solvedTitles.has(String(c.title ?? '').trim().toLowerCase())
      );

      if (unsolved.length > 0) {
        const diffMatches = unsolved.filter(
          (c: any) => String(c.difficulty ?? '').toLowerCase() === String(problem.difficulty ?? '').toLowerCase()
        );
        const pool = diffMatches.length > 0 ? diffMatches : unsolved;
        const pickIdx = Math.max(0, (Number(r.revision_number ?? 1) - 1)) % pool.length;
        catalogItem = pool[pickIdx];
      }
    }

    // 2. Fallback to exact catalog entry if no other similar problem exists
    if (!catalogItem) {
      if (problem.catalog_problem_id) {
        const { data } = await serviceClient
          .from('problem_catalog')
          .select('*')
          .eq('id', problem.catalog_problem_id)
          .maybeSingle();
        catalogItem = data;
      } else if (problem.platform && problem.name) {
        const safeTitle = String(problem.name).replace(/[%_\\]/g, '').trim();
        const { data } = await serviceClient
          .from('problem_catalog')
          .select('*')
          .eq('platform', problem.platform)
          .ilike('title', safeTitle)
          .limit(1)
          .maybeSingle();
        catalogItem = data;
      }
    }

    if (catalogItem?.statement && Array.isArray(catalogItem.visible_tests) && catalogItem.visible_tests.length > 0) {
      const { data: created, error } = await serviceClient
        .from('practice_problems')
        .upsert(
          {
            user_id: userId,
            source_problem_id: r.problem_id,
            revision_id: revisionId,
            title: catalogItem.title || problem.name,
            statement: catalogItem.statement,
            difficulty: catalogItem.difficulty || problem.difficulty || 'Medium',
            topic: problem.topic || (catalogItem.topics?.[0] ?? 'Algorithms'),
            subtopic: problem.subtopic || (catalogItem.topics?.[1] ?? 'General'),
            pattern: problem.pattern || 'Standard Pattern',
            input_format: catalogItem.visible_tests[0]?.input ?? null,
            output_format: catalogItem.visible_tests[0]?.expectedOutput ?? null,
            constraints: catalogItem.constraints ?? [],
            examples: catalogItem.examples ?? [],
            starter_code: catalogItem.starter_code ?? {},
            allowed_languages: ['python', 'cpp', 'java'],
            ai_provider: 'preprocessed_catalog',
            ai_model: 'hf-leetcode-dataset',
            generation_status: 'ready',
          },
          { onConflict: 'revision_id' }
        )
        .select()
        .single();

      if (!error && created) {
        await serviceClient.from('practice_problem_judge_data').upsert({
          practice_problem_id: created.id,
          reference_solutions: {
            python: catalogItem.reference_solution || '',
            cpp: '',
            java: '',
          },
          visible_tests: catalogItem.visible_tests,
          hidden_tests:
            Array.isArray(catalogItem.hidden_tests) && catalogItem.hidden_tests.length > 0
              ? catalogItem.hidden_tests
              : catalogItem.visible_tests,
          checker_type: 'trimmed',
        });
        await serviceClient
          .from('revisions')
          .update({
            practice_problem_id: created.id,
            verification_status: 'in_progress',
            started_at: r.started_at ?? new Date().toISOString(),
          })
          .eq('id', revisionId)
          .eq('user_id', userId);
        return json(publicShape(created), 201);
      }
    }

    // 2. Fallback to AI generation when catalog entry lacks preprocessed content
    await enforceRateLimit(serviceClient, userId, 'generation', 25, 86400);
    const prompt = `Create one deterministic stdin/stdout coding problem related to ${problem.name}. Topic: ${problem.topic}; subtopic: ${problem.subtopic}; pattern: ${problem.pattern}; difficulty: ${problem.difficulty}; revision: ${r.revision_number}. Return JSON only with title, statement, difficulty, topic, subtopic, pattern, inputFormat, outputFormat, constraints (strings), examples, starterCode (empty function signature/boilerplate only for user to type code) and referenceSolutions (complete working code) for python/cpp/java, at least 2 visibleTests and 5 hiddenTests with input and expectedOutput, checkerType. No interactive input, files, network, randomness, or packages.`;
    let raw = await generateJson([
      { role: 'system', content: 'You create original coding exercises with deterministic tests. JSON only.' },
      { role: 'user', content: prompt },
    ]);
    let generated;
    try {
      generated = parseGeneratedProblem(raw);
    } catch {
      raw = await generateJson([
        { role: 'system', content: 'Repair the supplied object to exactly match the requested coding-problem JSON schema.' },
        { role: 'user', content: JSON.stringify(raw) },
      ]);
      generated = parseGeneratedProblem(raw);
    }

    for (const language of ['python', 'cpp', 'java'] as const) {
      for (const test of generated.visibleTests) {
        const verdict = await judge(language, generated.referenceSolutions[language], test.input, test.expectedOutput);
        if (verdict.status !== 'accepted') {
          throw new HttpError(502, 'Generated reference solution failed validation.');
        }
      }
    }

    const provider = Deno.env.get('AI_PROVIDER')!;
    const model = Deno.env.get('AI_MODEL_GENERATOR')!;
    const { data: created, error } = await serviceClient
      .from('practice_problems')
      .upsert(
        {
          user_id: userId,
          source_problem_id: r.problem_id,
          revision_id: revisionId,
          title: generated.title,
          statement: generated.statement,
          difficulty: generated.difficulty,
          topic: generated.topic,
          subtopic: generated.subtopic,
          pattern: generated.pattern,
          input_format: generated.inputFormat,
          output_format: generated.outputFormat,
          constraints: generated.constraints,
          examples: generated.examples,
          starter_code: generated.starterCode,
          allowed_languages: ['python', 'cpp', 'java'],
          ai_provider: provider,
          ai_model: model,
          generation_status: 'ready',
        },
        { onConflict: 'revision_id' }
      )
      .select()
      .single();

    if (error || !created) throw new HttpError(500, 'Could not save the practice problem.');
    await serviceClient.from('practice_problem_judge_data').upsert({
      practice_problem_id: created.id,
      reference_solutions: generated.referenceSolutions,
      visible_tests: generated.visibleTests,
      hidden_tests: generated.hiddenTests,
      checker_type: generated.checkerType,
      float_tolerance: generated.floatTolerance,
    });
    await serviceClient
      .from('revisions')
      .update({
        practice_problem_id: created.id,
        verification_status: 'in_progress',
        started_at: r.started_at ?? new Date().toISOString(),
      })
      .eq('id', revisionId)
      .eq('user_id', userId);
    return json(publicShape(created), 201);
  } catch (e) {
    return errorResponse(e);
  }
});
