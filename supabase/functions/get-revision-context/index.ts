import { handleOptions } from '../_shared/cors.ts';
import { requireAuth, ownedRevision } from '../_shared/auth.ts';
import { errorResponse, json, HttpError } from '../_shared/errors.ts';

Deno.serve(async req => {
  const pre = handleOptions(req);
  if (pre) return pre;

  try {
    const { userId, userClient, serviceClient } = await requireAuth(req);
    const { revisionId } = await req.json();
    if (typeof revisionId !== 'string') throw new HttpError(400, 'Invalid revision.');

    const r = await ownedRevision(userClient, userId, revisionId);
    const p = r.problems;

    const { data: s } = await userClient
      .from('solution_snapshots')
      .select('*')
      .eq('problem_id', r.problem_id)
      .eq('is_successful', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let catalogRow: any = null;
    if (p.catalog_problem_id) {
      const { data } = await serviceClient
        .from('problem_catalog')
        .select('statement, reference_solution, solution_explanation')
        .eq('id', p.catalog_problem_id)
        .maybeSingle();
      catalogRow = data;
    } else if (p.platform && p.name) {
      const safeTitle = String(p.name).replace(/[%_\\]/g, '').trim();
      const { data } = await serviceClient
        .from('problem_catalog')
        .select('statement, reference_solution, solution_explanation')
        .eq('platform', p.platform)
        .ilike('title', safeTitle)
        .limit(1)
        .maybeSingle();
      catalogRow = data;
    }

    return json({
      revision: {
        id: r.id,
        revisionNumber: r.revision_number,
        dueDate: r.due_date,
        status: r.status,
        verificationStatus: r.verification_status,
        reviewedAt: r.reviewed_at,
        score: r.score,
      },
      originalProblem: {
        id: p.id,
        name: p.name,
        platform: p.platform,
        difficulty: p.difficulty,
        topic: p.topic,
        subtopic: p.subtopic,
        pattern: p.pattern,
        url: p.url,
        userNotes: p.user_notes,
        statement: catalogRow?.statement ?? null,
        referenceSolution: catalogRow?.reference_solution ?? null,
        referenceExplanation: catalogRow?.solution_explanation ?? null,
      },
      previousSolution: s
        ? {
            id: s.id,
            language: s.language,
            sourceCode: s.source_code,
            explanation: s.explanation,
            timeComplexity: s.time_complexity,
            spaceComplexity: s.space_complexity,
            score: s.score,
            attempts: s.attempts,
            createdAt: s.created_at,
          }
        : null,
      practiceProblemId: r.practice_problem_id,
    });
  } catch (e) {
    return errorResponse(e);
  }
});
