import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { planConfigs, users } from '@/db/schema';
import { getAccessTier } from '@/lib/subscription';
import { parsePlanConfig } from '@/lib/plan-config';
export type PlanDb = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;
export type UserPlanContext = Awaited<ReturnType<typeof getUserPlan>>;
export async function getPlanConfig(tx: PlanDb = db) {
  const [row] = await tx.select().from(planConfigs).where(eq(planConfigs.id, 1)).limit(1);
  if (!row) throw new Error('PLAN_CONFIG_UNAVAILABLE');
  return parsePlanConfig({ ...(row.config as object), version: row.version });
}
export function isUnlimitedAdmin(user: { role?: string | null; isGuest?: boolean | null }) {
  return user.role === 'admin' && !user.isGuest;
}
export async function getUserPlan(userId: string, tx: PlanDb = db) {
  const [user] = await tx.select({ id: users.id, role: users.role, isGuest: users.isGuest, subscriptionStatus: users.subscriptionStatus, proGrantedUntil: users.proGrantedUntil, accountStatus: users.accountStatus, createdAt: users.createdAt, stripePriceId: users.stripePriceId, stripePaidAt: users.stripePaidAt, stripeCurrentPeriodEnd: users.stripeCurrentPeriodEnd, stripeTrialEnd: users.stripeTrialEnd, stripeTrialUsedAt: users.stripeTrialUsedAt, firstValueAt: users.firstValueAt }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.accountStatus !== 'active') throw new Error('Unauthorized');
  const config = await getPlanConfig(tx);
  const plan = getAccessTier(user.subscriptionStatus, user);
  const unlimitedUsage = isUnlimitedAdmin(user);
  const planLimits = config[plan];
  const limits = unlimitedUsage
    ? {
        ...planLimits,
        maxCvs: null,
        maxBaseCvs: null,
        maxAdaptedCvs: null,
        matchBatchSize: Math.max(planLimits.matchBatchSize, config.pro.matchBatchSize),
        apiKeys: Math.max(planLimits.apiKeys, config.pro.apiKeys),
        apiRequestsPerMinute: Math.max(planLimits.apiRequestsPerMinute, config.pro.apiRequestsPerMinute),
      }
    : planLimits;
  return { user, config, plan, limits, unlimitedUsage };
}
export async function userPlanFeature(userId: string, feature: import('@/lib/subscription').SubscriptionFeature, tx: PlanDb = db) {
  const { limits, plan, unlimitedUsage } = await getUserPlan(userId, tx);
  if (unlimitedUsage) return true;
  if (feature === 'advancedAi') return limits.matchBatchSize > 1;
  if (feature === 'deepResearch') return plan !== 'guest' && limits.generalAiMonthly > 0;
  if (feature === 'agentApi') return limits.apiKeys > 0 && limits.apiRequestsPerMinute > 0 && plan !== 'guest';
  if (feature === 'linkedinExtension') return plan !== 'guest';
  return true;
}
