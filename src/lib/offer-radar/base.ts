import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { cvs } from '@/db/schema';
import { getCvAccess } from '@/lib/cv-access';
import { jobTermLabels } from '@/lib/cv-optimization/facts';
import { baseCvForAiColumns } from '@/lib/job-offer-queries';

/** Request path only. Honor the user's selection and never substitute a tailored CV. */
export async function radarBaseText(userId: string) {
  const { baseCvId } = await getCvAccess(userId);
  if (!baseCvId) return '';
  const [base] = await db.select(baseCvForAiColumns).from(cvs)
    .where(and(eq(cvs.userId, userId), eq(cvs.id, baseCvId), eq(cvs.isBase, true)))
    .orderBy(desc(cvs.isBase), desc(cvs.isPrincipal)).limit(1);
  return base?.content ?? '';
}

export async function radarBaseSkills(userId: string) {
  const text = await radarBaseText(userId);
  return { hasBase: !!text.trim(), labels: new Set(jobTermLabels(text)) };
}
