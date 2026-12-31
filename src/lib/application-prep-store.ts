import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { jobOffers } from '@/db/schema';
import { parsePractice, parsePreparation, validOfferId, type PreparationEdit, type StoryPage } from './application-prep';

/** Requested only in the private interview editor. Include archived jobs, but
 * never return a letter, CV, report, or other answers for the same job. */
export async function listInterviewStories(userId: string, offerId: string, page: number, query = ''): Promise<StoryPage> {
  if (!validOfferId(offerId) || !Number.isSafeInteger(page) || page < 1 || page > 10000 ||
    typeof query !== 'string' || query.length > 100 || query.includes('\0')) throw new Error('INVALID_PREPARATION');
  const limit = 5;
  const search = query.trim();
  const result = await db.execute(sql`
    select left(j.company, 180) as company, left(j.title, 180) as title, s.story
    from ${jobOffers} j
    cross join lateral jsonb_array_elements(case when jsonb_typeof(j."interviewPractice"->'stories') = 'array'
      then j."interviewPractice"->'stories' else '[]'::jsonb end) with ordinality as s(story, position)
    where j."userId" = ${userId}::uuid and j.id <> ${offerId}::uuid and j."interviewPractice" is not null
      and exists (select 1 from ${jobOffers} dest where dest.id = ${offerId}::uuid and dest."userId" = ${userId}::uuid)
      and length(trim(concat(s.story->>'situation', s.story->>'task', s.story->>'action', s.story->>'result', s.story->>'reflection'))) > 0
      ${search ? sql`and strpos(lower(concat_ws(' ', j.company, j.title, s.story->>'question')), lower(${search})) > 0` : sql``}
    order by j."updatedAt" desc, j.id, s.position
    limit ${limit + 1} offset ${limit * (page - 1)}
  `);
  const rows = (result.rows as StoryPage['rows']).slice(0, limit).map(({ company, title, story }) => ({
    company, title, story: parsePractice({ revision: 0, stories: [story] }).stories[0],
  }));
  return { page, hasMore: result.rows.length > limit, rows };
}

/** Compare both the last reviewed letter (also edited by MCP/outreach) and the private notes revision.
 * A lost race never erases a more recent draft. No other application fields are overwritten. */
export async function savePreparation(userId: string, input: PreparationEdit) {
  const { offerId, letter, expectedLetter, practice } = parsePreparation(input);
  const [saved] = await db.update(jobOffers).set({
    coverLetter: letter,
    interviewPractice: { ...practice, revision: practice.revision + 1 },
    updatedAt: new Date(),
  }).where(and(
    eq(jobOffers.userId, userId), eq(jobOffers.id, offerId),
    sql`${jobOffers.coverLetter} is not distinct from ${expectedLetter}`,
    sql`coalesce((${jobOffers.interviewPractice}->>'revision')::int, 0) = ${practice.revision}`,
  )).returning({ coverLetter: jobOffers.coverLetter, interviewPractice: jobOffers.interviewPractice });
  if (!saved) throw new Error('FORM_CHANGED');
  return saved;
}
