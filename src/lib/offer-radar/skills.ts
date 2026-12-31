import { jobTermLabels } from '@/lib/cv-optimization/facts';
import { extractRequirementsSection } from '@/lib/matching/offer-card';
import type { Inspection } from './liveness';

/** The worker only sees a public job, never the candidate's resume. */
export function publicSkills({ check, detail }: Inspection) {
  if (check.status !== 'active' || !detail?.description) return null;
  return jobTermLabels(detail.title + '\n' + extractRequirementsSection(detail.description).text);
}
