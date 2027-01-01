import { pgTable, text, timestamp, boolean, uuid, doublePrecision, numeric, index, uniqueIndex, jsonb, integer, primaryKey, foreignKey } from 'drizzle-orm/pg-core';
import type { NetworkingAdvice, ProposedMessage } from '@/lib/people/types';
import type { FitPreferences } from '@/lib/offer-radar/fit';
import type { PublicRequirements } from '@/lib/offer-radar/requirements';
import type { RadarCard, RadarCriteria, RadarOrigin } from '@/lib/offer-radar/types';
import type { InterviewPractice } from '@/lib/application-prep';
import { relations, sql } from 'drizzle-orm';

// Tabla de Usuarios (Compatible con NextAuth)
export const users = pgTable('user', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name'),
  email: text('email').notNull().unique(),
  passwordHash: text('passwordHash'),
  emailVerified: timestamp('emailVerified', { mode: 'date' }),
  image: text('image'),
  stripeCustomerId: text('stripeCustomerId').unique(),
  stripeSubscriptionId: text('stripeSubscriptionId'),
  subscriptionStatus: text('subscriptionStatus').default('none').notNull(), // Stripe status, or 'none' before subscribing.
  stripePriceId: text('stripePriceId'),
  billingInterval: text('billingInterval'),
  stripeTrialEnd: timestamp('stripeTrialEnd', { mode: 'date' }),
  stripeCurrentPeriodEnd: timestamp('stripeCurrentPeriodEnd', { mode: 'date' }),
  stripeCancelAtPeriodEnd: boolean('stripeCancelAtPeriodEnd').default(false).notNull(),
  stripeTrialUsedAt: timestamp('stripeTrialUsedAt', { mode: 'date' }),
  stripePaidAt: timestamp('stripePaidAt', { mode: 'date' }),
  firstValueAt: timestamp('firstValueAt', { mode: 'date' }),
  role: text('role').default('user').notNull(), // 'user' o 'admin'
  accountStatus: text('accountStatus').default('active').notNull(), // 'active' | 'suspended'
  suspensionReason: text('suspensionReason'),
  suspendedAt: timestamp('suspendedAt', { mode: 'date' }),
  suspendedByUserId: uuid('suspendedByUserId'),
  lastLoginAt: timestamp('lastLoginAt', { mode: 'date' }),
  lastSeenAt: timestamp('lastSeenAt', { mode: 'date' }),
  proGrantedUntil: timestamp('proGrantedUntil', { mode: 'date' }),
  proGrantedReason: text('proGrantedReason'),
  proGrantedByUserId: uuid('proGrantedByUserId'),
  isGuest: boolean('isGuest').default(false).notNull(),
  guestTokenHash: text('guestTokenHash').unique(),
  guestExpiresAt: timestamp('guestExpiresAt', { mode: 'date' }),
  careerProfile: jsonb('careerProfile'),
  // Radar-only exclusions must never invalidate cached CV evaluations.
  radarPreferences: jsonb('radarPreferences').$type<FitPreferences>(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  createdIdIdx: index('user_created_id_idx').on(table.createdAt, table.id),
  lastSeenIdx: index('user_last_seen_idx').on(table.lastSeenAt),
  lastLoginIdx: index('user_last_login_idx').on(table.lastLoginAt),
  accountStatusIdx: index('user_account_status_idx').on(table.accountStatus),
  guestCreatedIdx: index('user_guest_created_idx').on(table.isGuest, table.createdAt),
  roleIdx: index('user_role_idx').on(table.role),
  proGrantedIdx: index('user_pro_granted_idx').on(table.proGrantedUntil),
}));

// Uploaded profile photos stay out of session/dashboard queries. One photo per account.
export const userAvatars = pgTable('user_avatar', {
  userId: uuid('userId').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  bytes: text('bytes').notNull(), // Base64-encoded, optimized JPEG; never sent in list payloads.
  byteSize: integer('byteSize').notNull(),
  hash: text('hash').notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});

// Tabla de Currículums
export const cvs = pgTable('cv', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(), // Contenido en Markdown
  isBase: boolean('isBase').default(false).notNull(), // true = CV Base real del usuario
  isPrincipal: boolean('isPrincipal').default(false).notNull(), // true = CV Principal predeterminado para generación rápida
  pendingUsageOperationId: uuid('pendingUsageOperationId'),
  optimizationId: uuid('optimizationId'),
  activeOptimizeMode: text('activeOptimizeMode'),
  templateName: text('templateName').default('harvard').notNull(), // 'harvard'
  accentColor: text('accentColor').default('#000000'),
  fontFamily: text('fontFamily').default('helvetica'),
  pageMargin: doublePrecision('pageMargin').default(36),
  scale: doublePrecision('scale').default(1.0),
  showPhoto: boolean('showPhoto').default(false).notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull().$onUpdate(() => new Date()),
}, (table) => ({
  userIdIdx: index('cv_user_id_idx').on(table.userId),
  // Dashboard listing: ORDER BY isPrincipal DESC, updatedAt DESC per user.
  userUpdatedIdx: index('cv_user_updated_idx').on(table.userId, table.updatedAt),
  // Base CV lookup for AI: ORDER BY isBase DESC, isPrincipal DESC LIMIT 1 per user.
  userBasePrincipalIdx: index('cv_user_base_principal_idx').on(table.userId, table.isBase, table.isPrincipal),
}));

// Optional overrides stay out of CV lists, markdown and AI prompts.
export const cvPhotos = pgTable('cv_photo', {
  cvId: uuid('cvId').primaryKey().references(() => cvs.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  bytes: text('bytes').notNull(),
  byteSize: integer('byteSize').notNull(),
  hash: text('hash').notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});

// Sources and variants are detail-only data. cv.content mirrors the active variant.
export const cvOptimizations = pgTable('cv_optimization', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  cvId: uuid('cvId').references(() => cvs.id, { onDelete: 'cascade' }).notNull(),
  sourceCvId: uuid('sourceCvId'),
  sourceMarkdown: text('sourceMarkdown').notNull(),
  sourceProfile: text('sourceProfile').notNull(),
  offer: jsonb('offer').notNull(),
  analysis: jsonb('analysis'),
  promptVersion: text('promptVersion').notNull(),
  resolvedAiConfig: jsonb('resolvedAiConfig').notNull(),
  subscriptionStatus: text('subscriptionStatus').notNull(),
  operationId: uuid('operationId').notNull().unique(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, table => ({
  userCreatedIdx: index('cv_optimization_user_created_idx').on(table.userId, table.createdAt),
  cvIdx: index('cv_optimization_cv_idx').on(table.cvId),
}));

export const cvVariants = pgTable('cv_variant', {
  optimizationId: uuid('optimizationId').references(() => cvOptimizations.id, { onDelete: 'cascade' }).notNull(),
  modeId: text('modeId').notNull(),
  content: text('content').default('').notNull(),
  status: text('status').default('pending').notNull(),
  error: text('error'),
  revision: integer('revision').default(0).notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, table => ({ pk: primaryKey({ columns: [table.optimizationId, table.modeId] }) }));

// Catálogo compartido de empresas. Nombre, web, ubicación, sector e icono son comunes a todos los usuarios.
// El nombre visible también se denormaliza en job_offer.company. Notas y postulaciones siguen siendo por usuario.
export const companies = pgTable('company', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  nameNormalized: text('nameNormalized').notNull(),
  website: text('website'),
  location: text('location'),
  sector: text('sector'),
  iconHash: text('iconHash'),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull().$onUpdate(() => new Date()),
}, (table) => ({
  nameIdx: uniqueIndex('company_name_normalized_idx').on(table.nameNormalized),
}));

// Relación usuario ↔ empresa (CRM personal). Borrar aquí no borra la ficha compartida.
export const userCompanies = pgTable('user_company', {
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  companyId: uuid('companyId').references(() => companies.id, { onDelete: 'cascade' }).notNull(),
  isFavorite: boolean('isFavorite').default(false).notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.companyId] }),
  companyIdx: index('user_company_company_id_idx').on(table.companyId),
  favoriteIdx: index('user_company_favorite_idx').on(table.userId, table.isFavorite, table.companyId),
}));

// Icono pequeño (PNG/WebP/ICO, ≤ 8 KB). No seleccionar en listados; servir con iconHash.
export const companyIcons = pgTable('company_icon', {
  companyId: uuid('companyId').primaryKey().references(() => companies.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  bytes: text('bytes').notNull(), // base64
  byteSize: integer('byteSize').notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});

// Tabla de Ofertas de Trabajo y Seguimiento (Candidaturas)
export const jobOffers = pgTable('job_offer', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  isFavorite: boolean('isFavorite').default(false).notNull(),
  cvId: uuid('cvId').references(() => cvs.id, { onDelete: 'set null' }), // CV enlazado a esta oferta
  title: text('title').notNull(), // Puesto: ej. Frontend Developer
  company: text('company').notNull(), // Empresa: ej. Stripe (denormalizado desde company.name)
  companyId: uuid('companyId').references(() => companies.id, { onDelete: 'set null' }),
  url: text('url'), // URL de la oferta
  platform: text('platform').default('linkedin').notNull(), // 'linkedin', 'infojobs', 'indeed', 'other'
  description: text('description'), // Descripción completa copiada de la oferta para optimización
  status: text('status').default('interested').notNull(), // 'interested', 'applied', 'interview', 'offer', 'rejected', 'archived'
  
  // Pipeline / Scraping
  source: text('source'), // ej. 'ashby', 'greenhouse', 'linkedin'
  externalSource: text('externalSource'), // Integración estable, ej. 'local_job_archive'
  externalId: text('externalId'), // ID estable dentro de la integración externa
  livenessStatus: text('livenessStatus').default('unknown'),
  livenessCheckedAt: timestamp('livenessCheckedAt', { mode: 'date' }),
  livenessReason: text('livenessReason'),
  sourceMetadata: jsonb('sourceMetadata'), // Payload normalizado y metadatos visibles de la fuente
  
  // Evaluación de IA (match candidato–oferta, 0-100)
  scoreOverall: doublePrecision('scoreOverall'),
  scoreBreakdown: jsonb('scoreBreakdown'), // tech_stack, experience_fit, work_mode, salary_fit, career_alignment
  matchInputHash: text('matchInputHash'),
  matchKind: text('matchKind'), // 'triage' | 'deep'
  matchEvidence: jsonb('matchEvidence'), // Versioned scoring snapshot; detail queries only
  matchDetails: jsonb('matchDetails'), // Explanation bound to the scoring input hash
  matchEvaluatedAt: timestamp('matchEvaluatedAt', { mode: 'date' }), // Request generation
  tldr: text('tldr'), // Resumen ejecutivo
  redFlags: jsonb('redFlags'), // Array de alertas/riesgos
  legitimacyTier: text('legitimacyTier'), // Ghost job detection tier
  rawReport: text('rawReport'), // Reporte completo markdown
  
  // CV y Adaptación
  targetProofPoints: jsonb('targetProofPoints'), // Logros sugeridos a enfatizar
  
  // Outreach y Estrategia
  coverLetter: text('coverLetter'), // Carta de presentación
  outreachMessage: text('outreachMessage'), // Mensaje de contacto
  interviewQuestions: jsonb('interviewQuestions'), // Preguntas probables de entrevista
  interviewPractice: jsonb('interviewPractice').$type<InterviewPractice>(), // Private answers, independent of regenerated AI suggestions.
  
  // Seguimiento y Analíticas
  nextFollowupDate: timestamp('nextFollowupDate', { mode: 'date' }), // Cuándo contactar
  nextAction: text('nextAction'),
  followupVersion: integer('followupVersion').default(0).notNull(),
  rejectionPatternTags: jsonb('rejectionPatternTags'), // Etiquetas de rechazo
  
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  externalIdentityIdx: uniqueIndex('job_offer_external_identity_idx')
    .on(table.userId, table.externalSource, table.externalId),
  userUpdatedIdx: index('job_offer_user_updated_idx').on(table.userId, table.updatedAt),
  favoriteIdx: index('job_offer_user_favorite_idx').on(table.userId, table.isFavorite, table.updatedAt),
  ownerIdentityIdx: uniqueIndex('job_offer_owner_identity_idx').on(table.id, table.userId),
  userStatusIdx: index('job_offer_user_status_idx').on(table.userId, table.status),
  userFollowupIdx: index('job_offer_user_followup_idx').on(table.userId, table.nextFollowupDate),
  userCompanyIdx: index('job_offer_user_company_id_idx').on(table.userId, table.companyId),
  // Dedupe on upsert from the extension / import (findExisting by URL).
  userUrlIdx: index('job_offer_user_url_idx').on(table.userId, table.url),
  // Dedupe fallback by title + company, and dashboard "latest offer per CV".
  userTitleCompanyIdx: index('job_offer_user_title_company_idx').on(table.userId, table.title, table.company),
  cvIdx: index('job_offer_cv_id_idx').on(table.cvId),
}));

// One private, compact pointer per posting. No CV, page HTML or full job description.
export const radarItems = pgTable('radar_item', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  identity: text('identity').notNull(),
  signature: text('signature').notNull(),
  card: jsonb('card').$type<RadarCard>().notNull(),
  // Canonical terms observed in an active public posting, never terms from a user's CV.
  publicSkills: text('publicSkills').array(),
  requirements: jsonb('requirements').$type<PublicRequirements>(),
  firstActiveAt: timestamp('firstActiveAt', { mode: 'date' }),
  firstSeenAt: timestamp('firstSeenAt', { mode: 'date' }).notNull().defaultNow(),
  lastSeenAt: timestamp('lastSeenAt', { mode: 'date' }).notNull().defaultNow(),
  checkedAt: timestamp('checkedAt', { mode: 'date' }),
  checkStatus: text('checkStatus').notNull().default('unknown'),
  checkReason: text('checkReason'),
  dismissedAt: timestamp('dismissedAt', { mode: 'date' }),
  offerId: uuid('offerId').references(() => jobOffers.id, { onDelete: 'set null' }),
}, t => ({
  identityIdx: uniqueIndex('radar_item_user_identity_idx').on(t.userId, t.identity),
  repeatIdx: index('radar_item_user_signature_idx').on(t.userId, t.signature, t.firstSeenAt),
  verifiedIdx: index('radar_item_user_verified_idx').on(t.userId, t.checkedAt, t.id)
    .where(sql`"checkStatus" = 'active' AND "dismissedAt" IS NULL`),
  recentIdx: index('radar_item_user_recent_idx').on(t.userId, t.lastSeenAt),
  offerIdx: index('radar_item_offer_idx').on(t.offerId),
}));

export const radarSearches = pgTable('radar_search', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  criteria: jsonb('criteria').$type<RadarCriteria>().notNull(),
  // Opt in explicitly. The cursor moves only when results and checks commit together.
  enabledAt: timestamp('enabledAt', { mode: 'date' }),
  nextRunAt: timestamp('nextRunAt', { mode: 'date' }),
  pendingJobId: uuid('pendingJobId'),
  lastJobId: uuid('lastJobId'),
  lastCompletedAt: timestamp('lastCompletedAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  recentIdx: index('radar_search_user_recent_idx').on(t.userId, t.createdAt),
  dueIdx: index('radar_search_due_idx').on(t.nextRunAt).where(sql`"nextRunAt" IS NOT NULL`),
  pendingIdx: uniqueIndex('radar_search_pending_idx').on(t.pendingJobId).where(sql`"pendingJobId" IS NOT NULL`),
}));

// Exact exports are independent of editable CV limits; bytes never appear in lists.
export const cvExports = pgTable('cv_export', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  cvId: uuid('cvId').references(() => cvs.id, { onDelete: 'set null' }),
  provenance: jsonb('provenance').$type<Record<string, string>>(),
  hash: text('hash').notNull(), filename: text('filename').notNull(),
  byteSize: integer('byteSize').notNull(), pages: integer('pages').notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  expiresAt: timestamp('expiresAt', { mode: 'date' }),
}, t => ({ ownerHash: index('cv_export_owner_hash_idx').on(t.userId, t.hash), expiry: index('cv_export_expiry_idx').on(t.expiresAt), ownerId: uniqueIndex('cv_export_owner_id_idx').on(t.id, t.userId) }));
export const cvExportData = pgTable('cv_export_data', {
  exportId: uuid('exportId').primaryKey().references(() => cvExports.id, { onDelete: 'cascade' }),
  bytes: text('bytes').notNull(),
});
export const applicationEvents = pgTable('application_event', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  offerId: uuid('offerId').notNull(),
  commandId: uuid('commandId').notNull(), inputHash: text('inputHash').notNull(),
  kind: text('kind').notNull(),
  exportId: uuid('exportId').references(() => cvExports.id, { onDelete: 'set null' }),
  payload: jsonb('payload').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({ owner: foreignKey({ columns: [t.offerId, t.userId], foreignColumns: [jobOffers.id, jobOffers.userId] }).onDelete('cascade'), command: uniqueIndex('application_event_command_idx').on(t.userId, t.offerId, t.commandId), timeline: index('application_event_timeline_idx').on(t.userId, t.offerId, t.createdAt, t.id), cohort: index('application_event_cohort_idx').on(t.userId, t.createdAt) }));

// Private, explicit confirmations. A form references reusable answers without duplicating their contents.
export const applicationAnswers = pgTable('application_answer', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  questionKey: text('questionKey').notNull(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({
  question: uniqueIndex('application_answer_question_idx').on(t.userId, t.questionKey),
  recent: index('application_answer_recent_idx').on(t.userId, t.updatedAt, t.id),
}));

export const applicationForms = pgTable('application_form', {
  offerId: uuid('offerId').primaryKey(),
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  questions: jsonb('questions').$type<import('@/lib/application-form/questions').StoredQuestion[]>().notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({
  owner: foreignKey({ columns: [t.offerId, t.userId], foreignColumns: [jobOffers.id, jobOffers.userId] }).onDelete('cascade'),
  byOwner: index('application_form_owner_idx').on(t.userId, t.updatedAt),
}));

export const profileEvidence = pgTable('profile_evidence', {
  id: uuid('id').defaultRandom().primaryKey(), userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  commandId: uuid('commandId').notNull(), inputHash: text('inputHash').notNull(),
  requirement: text('requirement').notNull(), example: text('example').notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({ command: uniqueIndex('profile_evidence_command_idx').on(t.userId, t.commandId), owner: index('profile_evidence_owner_idx').on(t.userId, t.createdAt) }));

export const people = pgTable('person', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  isFavorite: boolean('isFavorite').default(false).notNull(),
  name: text('name').notNull(), linkedinUrl: text('linkedinUrl'), email: text('email'),
  role: text('role'), headline: text('headline'), location: text('location'),
  kind: text('kind').notNull().default('other'), status: text('status').notNull().default('pending'),
  origin: text('origin'), objective: text('objective'), topics: text('topics'), notes: text('notes'),
  nextAction: text('nextAction'), nextFollowupAt: timestamp('nextFollowupAt', { mode: 'date' }),
  language: text('language').notNull().default('es'), tone: text('tone').notNull().default('professional'),
  connectionDegree: text('connectionDegree'), avatarHash: text('avatarHash'),
  createdAt: timestamp('createdAt', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  ownerIdentity: uniqueIndex('person_owner_identity_idx').on(t.id, t.userId),
  profileIdentity: uniqueIndex('person_user_linkedin_idx').on(t.userId, t.linkedinUrl),
  updated: index('person_user_updated_idx').on(t.userId, t.updatedAt),
  favorite: index('person_user_favorite_idx').on(t.userId, t.isFavorite, t.updatedAt),
  status: index('person_user_status_idx').on(t.userId, t.status),
  followup: index('person_user_followup_idx').on(t.userId, t.nextFollowupAt),
}));

// Private thumbnail bytes stay outside CRM list projections.
export const personAvatars = pgTable('person_avatar', {
  personId: uuid('personId').primaryKey(), userId: uuid('userId').notNull(),
  source: text('source').notNull().default('linkedin'),
  mime: text('mime').notNull(), bytes: text('bytes').notNull(), byteSize: integer('byteSize').notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  owner: foreignKey({ columns: [t.personId, t.userId], foreignColumns: [people.id, people.userId] }).onDelete('cascade'),
  user: index('person_avatar_user_idx').on(t.userId),
}));

export const personCompanies = pgTable('person_company', {
  personId: uuid('personId').notNull(), userId: uuid('userId').notNull(), companyId: uuid('companyId').notNull(),
  relation: text('relation').notNull().default('unconfirmed'),
}, t => ({
  pk: primaryKey({ columns: [t.personId, t.companyId, t.relation] }),
  owner: foreignKey({ columns: [t.personId, t.userId], foreignColumns: [people.id, people.userId] }).onDelete('cascade'),
  company: foreignKey({ columns: [t.userId, t.companyId], foreignColumns: [userCompanies.userId, userCompanies.companyId] }).onDelete('cascade'),
  user: index('person_company_user_idx').on(t.userId, t.companyId),
}));
export const personOffers = pgTable('person_offer', {
  personId: uuid('personId').notNull(), userId: uuid('userId').notNull(), offerId: uuid('offerId').notNull(),
}, t => ({
  pk: primaryKey({ columns: [t.personId, t.offerId] }),
  owner: foreignKey({ columns: [t.personId, t.userId], foreignColumns: [people.id, people.userId] }).onDelete('cascade'),
  offer: foreignKey({ columns: [t.offerId, t.userId], foreignColumns: [jobOffers.id, jobOffers.userId] }).onDelete('cascade'),
  user: index('person_offer_user_idx').on(t.userId, t.offerId),
}));
export const personThreads = pgTable('person_thread', {
  id: uuid('id').defaultRandom().primaryKey(), personId: uuid('personId').notNull(), userId: uuid('userId').notNull(),
  title: text('title').notNull(), channel: text('channel').notNull().default('linkedin'),
  createdAt: timestamp('createdAt', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  identity: uniqueIndex('person_thread_owner_idx').on(t.id, t.personId, t.userId),
  owner: foreignKey({ columns: [t.personId, t.userId], foreignColumns: [people.id, people.userId] }).onDelete('cascade'),
  user: index('person_thread_user_idx').on(t.userId, t.personId),
}));
export const personImports = pgTable('person_import', {
  id: uuid('id').defaultRandom().primaryKey(), personId: uuid('personId').notNull(), userId: uuid('userId').notNull(), threadId: uuid('threadId').notNull(),
  rawText: text('rawText').notNull(), rawHash: text('rawHash').notNull(),
  proposed: jsonb('proposed').$type<ProposedMessage[]>(), status: text('status').notNull().default('pending'),
  createdAt: timestamp('createdAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  thread: foreignKey({ columns: [t.threadId, t.personId, t.userId], foreignColumns: [personThreads.id, personThreads.personId, personThreads.userId] }).onDelete('cascade'),
  dedupe: uniqueIndex('person_import_hash_idx').on(t.threadId, t.rawHash),
  user: index('person_import_user_idx').on(t.userId, t.personId),
}));
export const personMessages = pgTable('person_message', {
  id: uuid('id').defaultRandom().primaryKey(), personId: uuid('personId').notNull(), userId: uuid('userId').notNull(), threadId: uuid('threadId').notNull(),
  importId: uuid('importId').references(() => personImports.id, { onDelete: 'set null' }),
  author: text('author').notNull(), content: text('content').notNull(), position: integer('position').notNull(),
  sentAt: timestamp('sentAt', { mode: 'date' }), createdAt: timestamp('createdAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  thread: foreignKey({ columns: [t.threadId, t.personId, t.userId], foreignColumns: [personThreads.id, personThreads.personId, personThreads.userId] }).onDelete('cascade'),
  position: uniqueIndex('person_message_position_idx').on(t.threadId, t.position),
  user: index('person_message_user_idx').on(t.userId, t.personId, t.sentAt),
}));
export const personAiResults = pgTable('person_ai_result', {
  id: uuid('id').defaultRandom().primaryKey(), jobId: uuid('jobId').notNull().unique(),
  personId: uuid('personId').notNull(), userId: uuid('userId').notNull(),
  action: text('action').notNull(), inputHash: text('inputHash').notNull(),
  context: jsonb('context').$type<{ threadId?: string; offerId?: string; includeCandidate?: boolean }>().notNull(),
  advice: jsonb('advice').$type<NetworkingAdvice>().notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).notNull().defaultNow(),
}, t => ({
  owner: foreignKey({ columns: [t.personId, t.userId], foreignColumns: [people.id, people.userId] }).onDelete('cascade'),
  user: index('person_ai_result_user_idx').on(t.userId, t.personId, t.createdAt),
}));

export const companyNotes = pgTable('company_note', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyId: uuid('companyId').references(() => companies.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull().$onUpdate(() => new Date()),
}, (table) => ({
  companyCreatedIdx: index('company_note_company_created_idx').on(table.companyId, table.createdAt),
  userIdx: index('company_note_user_id_idx').on(table.userId),
}));

// Códigos de un solo uso para vincular la extensión de Chrome.
export const extensionPairingCodes = pgTable('extension_pairing_code', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  codeHash: text('codeHash').notNull().unique(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  expiresAt: timestamp('expiresAt', { mode: 'date' }).notNull(),
  consumedAt: timestamp('consumedAt', { mode: 'date' }),
}, (table) => ({
  userStatusIdx: index('extension_pairing_code_user_status_idx').on(table.userId, table.expiresAt, table.consumedAt),
}));

// Claves de agente. La autenticación usa el hash. tokenCipher es el secreto
// cifrado para que el dueño pueda copiarlo; no se selecciona en listados.
export const userApiTokens = pgTable('user_api_token', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  tokenHash: text('tokenHash').notNull().unique(),
  tokenCipher: text('tokenCipher'),
  lastChars: text('lastChars').notNull(),
  scopes: jsonb('scopes').$type<string[]>().notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  lastUsedAt: timestamp('lastUsedAt', { mode: 'date' }),
  revokedAt: timestamp('revokedAt', { mode: 'date' }),
  expiresAt: timestamp('expiresAt', { mode: 'date' }),
}, (table) => ({
  userIdx: index('user_api_token_user_idx').on(table.userId, table.createdAt),
}));

// Sesiones de la extensión. La autenticación usa el hash. tokenCipher permite
// copiar el secreto; no se selecciona en el listado.
export const extensionInstallations = pgTable('extension_installation', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  tokenHash: text('tokenHash').notNull().unique(),
  tokenCipher: text('tokenCipher'),
  tokenPrefix: text('tokenPrefix').notNull(),
  extensionVersion: text('extensionVersion'),
  status: text('status').default('active').notNull(), // active | revoked | expired
  lastSeenAt: timestamp('lastSeenAt', { mode: 'date' }),
  lastCaptureAt: timestamp('lastCaptureAt', { mode: 'date' }),
  expiresAt: timestamp('expiresAt', { mode: 'date' }).notNull(),
  revokedAt: timestamp('revokedAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  userIdx: index('extension_installation_user_idx').on(table.userId),
  statusIdx: index('extension_installation_status_idx').on(table.status, table.expiresAt),
}));

// Vistas guardadas de la tabla de postulaciones (columnas, filtros y orden).
export const applicationViews = pgTable('application_view', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  entity: text('entity').$type<'applications' | 'companies' | 'people'>().default('applications').notNull(),
  name: text('name').notNull(),
  isDefault: boolean('isDefault').default(false).notNull(),
  config: jsonb('config').notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  userIdx: index('application_view_user_idx').on(table.userId, table.entity),
  userNameIdx: uniqueIndex('application_view_user_name_idx').on(table.userId, table.entity, table.name),
}));

// Fuente de verdad de la cola de investigación PostgreSQL.
export const jobResearchRuns = pgTable('job_research_run', {
  usageOperationId: uuid('usageOperationId'),
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  jobOfferId: uuid('jobOfferId').references(() => jobOffers.id, { onDelete: 'cascade' }).notNull(),
  status: text('status').default('queued').notNull(),
  trigger: text('trigger').default('extension_capture').notNull(),
  attempt: integer('attempt').default(0).notNull(),
  leaseUntil: timestamp('leaseUntil', { mode: 'date' }),
  nextAttemptAt: timestamp('nextAttemptAt', { mode: 'date' }),
  quotaPeriodStart: timestamp('quotaPeriodStart', { mode: 'date' }).notNull(),
  engineVersion: text('engineVersion').default('linkedin-research-v1').notNull(),
  lastError: text('lastError'),
  scoreOverall: doublePrecision('scoreOverall'),
  confidence: doublePrecision('confidence'),
  report: jsonb('report'),
  startedAt: timestamp('startedAt', { mode: 'date' }),
  completedAt: timestamp('completedAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  queueIdx: index('job_research_run_queue_idx').on(table.status, table.nextAttemptAt, table.leaseUntil),
  offerIdx: index('job_research_run_offer_idx').on(table.jobOfferId, table.createdAt),
  userIdx: index('job_research_run_user_idx').on(table.userId, table.createdAt),
  quotaOfferIdx: uniqueIndex('job_research_run_quota_offer_idx').on(table.userId, table.quotaPeriodStart, table.jobOfferId),
}));

export const jobResearchAgentRuns = pgTable('job_research_agent_run', {
  id: uuid('id').defaultRandom().primaryKey(),
  researchRunId: uuid('researchRunId').references(() => jobResearchRuns.id, { onDelete: 'cascade' }).notNull(),
  role: text('role').notNull(),
  provider: text('provider'),
  model: text('model'),
  status: text('status').default('queued').notNull(),
  result: jsonb('result'),
  error: text('error'),
  startedAt: timestamp('startedAt', { mode: 'date' }),
  completedAt: timestamp('completedAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  runRoleIdx: uniqueIndex('job_research_agent_run_role_idx').on(table.researchRunId, table.role),
}));

export const jobResearchSources = pgTable('job_research_source', {
  id: uuid('id').defaultRandom().primaryKey(),
  researchRunId: uuid('researchRunId').references(() => jobResearchRuns.id, { onDelete: 'cascade' }).notNull(),
  agentRunId: uuid('agentRunId').references(() => jobResearchAgentRuns.id, { onDelete: 'set null' }),
  url: text('url').notNull(),
  canonicalUrl: text('canonicalUrl').notNull(),
  title: text('title'),
  domain: text('domain'),
  sourceType: text('sourceType').default('web').notNull(),
  publishedAt: timestamp('publishedAt', { mode: 'date' }),
  retrievedAt: timestamp('retrievedAt', { mode: 'date' }).defaultNow().notNull(),
  excerpt: text('excerpt'),
  contentHash: text('contentHash').notNull(),
  confidence: doublePrecision('confidence'),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  runCanonicalIdx: uniqueIndex('job_research_source_run_canonical_idx').on(table.researchRunId, table.canonicalUrl),
  runIdx: index('job_research_source_run_idx').on(table.researchRunId),
}));

export const researchQuotaPeriods = pgTable('research_quota_period', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  periodStart: timestamp('periodStart', { mode: 'date' }).notNull(),
  usedOffers: integer('usedOffers').default(0).notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  userPeriodIdx: uniqueIndex('research_quota_period_user_period_idx').on(table.userId, table.periodStart),
}));

// Tabla de Configuración de la Aplicación (Configuración de IA)
export const settings = pgTable('setting', {
  key: text('key').primaryKey(), // 'free_provider', 'free_model', 'pro_provider', 'pro_model'
  value: text('value').notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});

// Tabla de Prompts Dinámicos
export const prompts = pgTable('prompt', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(), // Ej: "Optimización Estilo Harvard"
  nameEn: text('nameEn'), // Nombre descriptivo en inglés (opcional)
  key: text('key').default('optimize_cv').notNull(), // Clave de la función asociada (ej. 'optimize_cv')
  description: text('description'), // Descripción del modo para mostrarle al usuario
  descriptionEn: text('descriptionEn'), // Descripción en inglés (opcional)
  color: text('color'), // Color hexadecimal asociado al modo (ej. '#8b5cf6')
  systemPrompt: text('systemPrompt').notNull(),
  userPrompt: text('userPrompt').notNull(), // Template con variables {{cv}} y {{job}}
  isActive: boolean('isActive').default(false).notNull(),
  isArchived: boolean('isArchived').default(false).notNull(), // Para archivar prompts
  isStrict: boolean('isStrict').default(false).notNull(), // Regra superestricta para formato .MD
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  keyArchivedIdx: index('prompt_key_archived_idx').on(table.key, table.isArchived),
}));

// Tabla de Auditoría (Logs de Actividad)
export const auditLogs = pgTable('audit_log', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'set null' }),
  userEmail: text('userEmail'),
  action: text('action').notNull(), // e.g. 'user_register', 'user_login', 'cv_create_manual', 'cv_optimize_ai', 'cv_delete', etc.
  details: text('details'), // JSON string con detalles descriptivos del evento
  ipAddress: text('ipAddress'),
  userAgent: text('userAgent'),
  actorUserId: uuid('actorUserId').references(() => users.id, { onDelete: 'set null' }),
  affectedUserId: uuid('affectedUserId').references(() => users.id, { onDelete: 'set null' }),
  supportSessionId: uuid('supportSessionId'),
  requestId: text('requestId'),
  category: text('category').default('ordinary').notNull(), // 'ordinary' | 'admin'
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  userIdIdx: index('audit_log_user_id_idx').on(table.userId),
  actionIdx: index('audit_log_action_idx').on(table.action),
  createdAtIdx: index('audit_log_created_at_idx').on(table.createdAt),
  // Admin "today" counters: WHERE action = ? AND createdAt >= ?
  actionCreatedIdx: index('audit_log_action_created_idx').on(table.action, table.createdAt),
  actorCreatedIdx: index('audit_log_actor_created_idx').on(table.actorUserId, table.createdAt),
  affectedCreatedIdx: index('audit_log_affected_created_idx').on(table.affectedUserId, table.createdAt),
  categoryCreatedIdx: index('audit_log_category_created_idx').on(table.category, table.createdAt),
}));

// Operational error index. Technical exception details remain in server logs.
export const operationalErrors = pgTable('operational_error', {
  id: uuid('id').defaultRandom().primaryKey(),
  requestId: text('requestId').notNull(),
  traceId: text('traceId'),
  event: text('event').notNull(),
  code: text('code').notNull(),
  route: text('route').notNull(),
  source: text('source').notNull(),
  digest: text('digest'),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, table => ({
  requestIdx: index('operational_error_request_idx').on(table.requestId),
  traceIdx: index('operational_error_trace_idx').on(table.traceId),
  digestIdx: index('operational_error_digest_idx').on(table.digest),
  createdIdx: index('operational_error_created_idx').on(table.createdAt),
}));

// Explicit user reports. Free text is private support data, never telemetry or logs.
export const problemReports = pgTable('problem_report', {
  id: uuid('id').primaryKey(),
  requestId: text('requestId'),
  step: text('step').notNull(),
  route: text('route').notNull(),
  comment: text('comment').notNull().default(''),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, table => ({
  requestIdx: index('problem_report_request_idx').on(table.requestId),
  createdIdx: index('problem_report_created_idx').on(table.createdAt),
}));

export const supportSessions = pgTable('support_session', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actorUserId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  targetUserId: uuid('targetUserId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  tokenHash: text('tokenHash').notNull().unique(),
  reason: text('reason').notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  expiresAt: timestamp('expiresAt', { mode: 'date' }).notNull(),
  revokedAt: timestamp('revokedAt', { mode: 'date' }),
  endedAt: timestamp('endedAt', { mode: 'date' }),
}, (table) => ({
  actorIdx: index('support_session_actor_idx').on(table.actorUserId, table.createdAt),
  targetIdx: index('support_session_target_idx').on(table.targetUserId, table.createdAt),
  expiresIdx: index('support_session_expires_idx').on(table.expiresAt, table.revokedAt),
}));

export const aiRuntimeConfigs = pgTable('ai_runtime_config', {
  id: integer('id').primaryKey().default(1),
  version: integer('version').notNull().default(1),
  config: jsonb('config').notNull(),
  updatedByUserId: uuid('updatedByUserId').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});

export const aiRuntimeConfigHistory = pgTable('ai_runtime_config_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  version: integer('version').notNull(),
  config: jsonb('config').notNull(),
  updatedByUserId: uuid('updatedByUserId').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  versionIdx: uniqueIndex('ai_runtime_config_history_version_idx').on(table.version),
  createdIdx: index('ai_runtime_config_history_created_idx').on(table.createdAt),
}));

export const aiRunStats = pgTable('ai_run_stat', {
  id: uuid('id').defaultRandom().primaryKey(),
  functionKey: text('functionKey').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  plan: text('plan').notNull(),
  success: boolean('success').notNull(),
  latencyMs: integer('latencyMs'),
  inputTokens: integer('inputTokens'),
  outputTokens: integer('outputTokens'),
  estimatedCostUsd: doublePrecision('estimatedCostUsd'),
  errorCode: text('errorCode'),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  createdIdx: index('ai_run_stat_created_idx').on(table.createdAt),
  functionCreatedIdx: index('ai_run_stat_function_created_idx').on(table.functionKey, table.createdAt),
  providerCreatedIdx: index('ai_run_stat_provider_created_idx').on(table.provider, table.createdAt),
}));

// One row per provider request, independent of logical jobs and product quotas.
// Deliberately excludes prompts, completions, CVs, URLs and API credentials.
export const aiRequestUsage = pgTable('ai_request_usage', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'set null' }),
  jobId: uuid('jobId'),
  functionKey: text('functionKey').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  endpoint: text('endpoint').notNull(),
  providerRequestId: text('providerRequestId'),
  success: boolean('success').notNull(),
  latencyMs: integer('latencyMs').notNull(),
  inputTokens: integer('inputTokens'),
  outputTokens: integer('outputTokens'),
  cachedInputTokens: integer('cachedInputTokens'),
  cacheWriteTokens: integer('cacheWriteTokens'),
  reasoningTokens: integer('reasoningTokens'),
  webSearchCalls: integer('webSearchCalls').notNull().default(0),
  costUsd: numeric('costUsd', { precision: 20, scale: 10 }),
  costSource: text('costSource').notNull(),
  pricing: jsonb('pricing'),
  errorCode: text('errorCode'),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, table => ({
  createdIdx: index('ai_request_usage_created_idx').on(table.createdAt),
  userCreatedIdx: index('ai_request_usage_user_created_idx').on(table.userId, table.createdAt),
  functionCreatedIdx: index('ai_request_usage_function_created_idx').on(table.functionKey, table.createdAt),
}));

export const aiJobs = pgTable('ai_job', {
  usageOperationId: uuid('usageOperationId'),
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('userId').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  initiatedByUserId: uuid('initiatedByUserId').references(() => users.id, { onDelete: 'set null' }),
  kind: text('kind').notNull(),
  status: text('status').default('queued').notNull(),
  attempt: integer('attempt').default(0).notNull(),
  leaseUntil: timestamp('leaseUntil', { mode: 'date' }),
  nextAttemptAt: timestamp('nextAttemptAt', { mode: 'date' }),
  payload: jsonb('payload').notNull(),
  result: jsonb('result'),
  resolvedAiConfig: jsonb('resolvedAiConfig'),
  lastError: text('lastError'),
  startedAt: timestamp('startedAt', { mode: 'date' }),
  completedAt: timestamp('completedAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, (table) => ({
  queueIdx: index('ai_job_queue_idx').on(table.status, table.nextAttemptAt, table.leaseUntil),
  userIdx: index('ai_job_user_idx').on(table.userId, table.createdAt),
  initiatedByIdx: index('ai_job_initiated_by_idx').on(table.initiatedByUserId, table.createdAt),
}));

// One ordered row per unique result in a search, including later pages. Ownership
// follows the job and the radar item. Both owners are checked before reading.
export const radarResults = pgTable('radar_result', {
  seriesId: uuid('seriesId').notNull().references(() => aiJobs.id, { onDelete: 'cascade' }),
  itemId: uuid('itemId').notNull().references(() => radarItems.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  fresh: boolean('fresh').notNull(),
  repost: boolean('repost').notNull(),
  // Items already belong to a user. One announcement even across overlapping searches.
  announced: boolean('announced').notNull().default(false),
  origin: text('origin').$type<RadarOrigin>(),
  provider: text('provider'),
}, table => ({
  pk: primaryKey({ columns: [table.seriesId, table.itemId] }),
  orderIdx: uniqueIndex('radar_result_position_idx').on(table.seriesId, table.position),
  itemIdx: index('radar_result_item_idx').on(table.itemId),
  announcementIdx: uniqueIndex('radar_result_announcement_idx').on(table.itemId).where(sql`announced`),
}));

// Definición de Relaciones para Drizzle
export const usersRelations = relations(users, ({ many }) => ({
  cvs: many(cvs),
  userCompanies: many(userCompanies),
  companyNotes: many(companyNotes),
  jobOffers: many(jobOffers),
  auditLogs: many(auditLogs),
  extensionPairingCodes: many(extensionPairingCodes),
  extensionInstallations: many(extensionInstallations),
  apiTokens: many(userApiTokens),
  applicationViews: many(applicationViews),
  jobResearchRuns: many(jobResearchRuns),
  researchQuotaPeriods: many(researchQuotaPeriods),
  aiJobs: many(aiJobs),
  supportSessionsAsActor: many(supportSessions, { relationName: 'supportSessionActor' }),
  supportSessionsAsTarget: many(supportSessions, { relationName: 'supportSessionTarget' }),
}));

export const cvsRelations = relations(cvs, ({ one, many }) => ({
  user: one(users, { fields: [cvs.userId], references: [users.id] }),
  jobOffers: many(jobOffers),
}));

export const companiesRelations = relations(companies, ({ one, many }) => ({
  jobOffers: many(jobOffers),
  notes: many(companyNotes),
  memberships: many(userCompanies),
  icon: one(companyIcons, { fields: [companies.id], references: [companyIcons.companyId] }),
}));

export const userCompaniesRelations = relations(userCompanies, ({ one }) => ({
  user: one(users, { fields: [userCompanies.userId], references: [users.id] }),
  company: one(companies, { fields: [userCompanies.companyId], references: [companies.id] }),
}));

export const companyIconsRelations = relations(companyIcons, ({ one }) => ({
  company: one(companies, { fields: [companyIcons.companyId], references: [companies.id] }),
}));

export const companyNotesRelations = relations(companyNotes, ({ one }) => ({
  company: one(companies, { fields: [companyNotes.companyId], references: [companies.id] }),
  user: one(users, { fields: [companyNotes.userId], references: [users.id] }),
}));

export const jobOffersRelations = relations(jobOffers, ({ one }) => ({
  user: one(users, { fields: [jobOffers.userId], references: [users.id] }),
  cv: one(cvs, { fields: [jobOffers.cvId], references: [cvs.id] }),
  companyRecord: one(companies, { fields: [jobOffers.companyId], references: [companies.id] }),
}));

export const extensionPairingCodesRelations = relations(extensionPairingCodes, ({ one }) => ({
  user: one(users, { fields: [extensionPairingCodes.userId], references: [users.id] }),
}));

export const extensionInstallationsRelations = relations(extensionInstallations, ({ one }) => ({
  user: one(users, { fields: [extensionInstallations.userId], references: [users.id] }),
}));

export const userApiTokensRelations = relations(userApiTokens, ({ one }) => ({
  user: one(users, { fields: [userApiTokens.userId], references: [users.id] }),
}));

export const applicationViewsRelations = relations(applicationViews, ({ one }) => ({
  user: one(users, { fields: [applicationViews.userId], references: [users.id] }),
}));

export const jobResearchRunsRelations = relations(jobResearchRuns, ({ one, many }) => ({
  user: one(users, { fields: [jobResearchRuns.userId], references: [users.id] }),
  jobOffer: one(jobOffers, { fields: [jobResearchRuns.jobOfferId], references: [jobOffers.id] }),
  agentRuns: many(jobResearchAgentRuns),
  sources: many(jobResearchSources),
}));

export const jobResearchAgentRunsRelations = relations(jobResearchAgentRuns, ({ one, many }) => ({
  researchRun: one(jobResearchRuns, { fields: [jobResearchAgentRuns.researchRunId], references: [jobResearchRuns.id] }),
  sources: many(jobResearchSources),
}));

export const jobResearchSourcesRelations = relations(jobResearchSources, ({ one }) => ({
  researchRun: one(jobResearchRuns, { fields: [jobResearchSources.researchRunId], references: [jobResearchRuns.id] }),
  agentRun: one(jobResearchAgentRuns, { fields: [jobResearchSources.agentRunId], references: [jobResearchAgentRuns.id] }),
}));

export const researchQuotaPeriodsRelations = relations(researchQuotaPeriods, ({ one }) => ({
  user: one(users, { fields: [researchQuotaPeriods.userId], references: [users.id] }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  user: one(users, { fields: [auditLogs.userId], references: [users.id] }),
  actor: one(users, { fields: [auditLogs.actorUserId], references: [users.id], relationName: 'auditActor' }),
  affected: one(users, { fields: [auditLogs.affectedUserId], references: [users.id], relationName: 'auditAffected' }),
}));

export const supportSessionsRelations = relations(supportSessions, ({ one }) => ({
  actor: one(users, { fields: [supportSessions.actorUserId], references: [users.id], relationName: 'supportSessionActor' }),
  target: one(users, { fields: [supportSessions.targetUserId], references: [users.id], relationName: 'supportSessionTarget' }),
}));

export const aiJobsRelations = relations(aiJobs, ({ one }) => ({
  user: one(users, { fields: [aiJobs.userId], references: [users.id] }),
  initiatedBy: one(users, { fields: [aiJobs.initiatedByUserId], references: [users.id], relationName: 'aiJobInitiator' }),
}));

export const planConfigs = pgTable('plan_config', {
  id: integer('id').primaryKey(), version: integer('version').notNull(), config: jsonb('config').notNull(),
  updatedByUserId: uuid('updatedByUserId').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});
export const planConfigHistory = pgTable('plan_config_history', {
  id: uuid('id').defaultRandom().primaryKey(), version: integer('version').notNull().unique(), config: jsonb('config').notNull(),
  updatedByUserId: uuid('updatedByUserId').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
});
export const usagePeriods = pgTable('usage_period', {
  id: uuid('id').defaultRandom().primaryKey(), userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  bucket: text('bucket').notNull(), periodStart: timestamp('periodStart', { mode: 'date' }).notNull(),
  used: integer('used').default(0).notNull(), reserved: integer('reserved').default(0).notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({ identity: uniqueIndex('usage_period_identity_idx').on(t.userId, t.bucket, t.periodStart) }));
export const usageOperations = pgTable('usage_operation', {
  id: uuid('id').defaultRandom().primaryKey(), userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  periodId: uuid('periodId').notNull().references(() => usagePeriods.id, { onDelete: 'cascade' }),
  bucket: text('bucket').notNull(), requestId: text('requestId').notNull(), action: text('action').notNull(), inputHash: text('inputHash').notNull(),
  units: integer('units').notNull(), consumedUnits: integer('consumedUnits').default(0).notNull(),
  status: text('status').default('reserved').notNull(), result: jsonb('result'),
  configVersion: integer('configVersion').notNull(), plan: text('plan').notNull(), jobId: uuid('jobId'),
  expiresAt: timestamp('expiresAt', { mode: 'date' }).notNull(),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(), updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({ identity: uniqueIndex('usage_operation_identity_idx').on(t.userId, t.action, t.requestId), expiry: index('usage_operation_expiry_idx').on(t.status, t.expiresAt), job: index('usage_operation_job_idx').on(t.jobId) }));
export const usageItems = pgTable('usage_item', {
  operationId: uuid('operationId').notNull().references(() => usageOperations.id, { onDelete: 'cascade' }), itemKey: text('itemKey').notNull(),
}, t => ({ pk: primaryKey({ columns: [t.operationId, t.itemKey] }) }));
export const cvPlanSelections = pgTable('cv_plan_selection', {
  userId: uuid('userId').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  baseCvId: uuid('baseCvId'), adaptedCvIds: jsonb('adaptedCvIds').$type<string[]>().default([]).notNull(),
  updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});
export const apiUsageWindows = pgTable('api_usage_window', {
  userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }), windowStart: timestamp('windowStart', { mode: 'date' }).notNull(), count: integer('count').default(0).notNull(),
}, t => ({ pk: primaryKey({ columns: [t.userId, t.windowStart] }) }));
export const monetizationAssignments = pgTable('monetization_assignment', {
  id: uuid('id').defaultRandom().primaryKey(), userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  experimentVersion: integer('experimentVersion').notNull(), variant: text('variant').notNull(), firstExposedAt: timestamp('firstExposedAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({ identity: uniqueIndex('monetization_assignment_identity_idx').on(t.userId, t.experimentVersion) }));
export const monetizationEvents = pgTable('monetization_event', {
  id: uuid('id').defaultRandom().primaryKey(), userId: uuid('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  experimentVersion: integer('experimentVersion').notNull(), variant: text('variant').notNull(), event: text('event').notNull(), source: text('source').notNull(),
  externalId: text('externalId').unique(), metadata: jsonb('metadata'), createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(),
}, t => ({ user: index('monetization_event_user_idx').on(t.userId, t.createdAt), experiment: index('monetization_event_experiment_idx').on(t.experimentVersion, t.event, t.createdAt) }));
export const stripeWebhookEvents = pgTable('stripe_webhook_event', {
  id: text('id').primaryKey(), eventType: text('eventType').notNull(), processedAt: timestamp('processedAt', { mode: 'date' }).defaultNow().notNull(),
});
export const billingCheckoutAttempts = pgTable('billing_checkout_attempt', {
  userId: uuid('userId').primaryKey().references(() => users.id, { onDelete: 'cascade' }), requestId: uuid('requestId').notNull(), interval: text('interval').notNull(),
  sessionId: text('sessionId'), url: text('url'), expiresAt: timestamp('expiresAt', { mode: 'date' }),
  createdAt: timestamp('createdAt', { mode: 'date' }).defaultNow().notNull(), updatedAt: timestamp('updatedAt', { mode: 'date' }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type CV = typeof cvs.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type UserCompany = typeof userCompanies.$inferSelect;
export type CompanyIcon = typeof companyIcons.$inferSelect;
export type CompanyNote = typeof companyNotes.$inferSelect;
export type JobOffer = typeof jobOffers.$inferSelect;
export type ExtensionPairingCode = typeof extensionPairingCodes.$inferSelect;
export type ExtensionInstallation = typeof extensionInstallations.$inferSelect;
export type UserApiToken = typeof userApiTokens.$inferSelect;
export type ApplicationView = typeof applicationViews.$inferSelect;
export type JobResearchRun = typeof jobResearchRuns.$inferSelect;
export type JobResearchAgentRun = typeof jobResearchAgentRuns.$inferSelect;
export type JobResearchSource = typeof jobResearchSources.$inferSelect;
export type ResearchQuotaPeriod = typeof researchQuotaPeriods.$inferSelect;
export type Setting = typeof settings.$inferSelect;
export type Prompt = typeof prompts.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type SupportSession = typeof supportSessions.$inferSelect;
export type AiRuntimeConfigRow = typeof aiRuntimeConfigs.$inferSelect;
export type AiRuntimeConfigHistoryRow = typeof aiRuntimeConfigHistory.$inferSelect;
export type AiRunStat = typeof aiRunStats.$inferSelect;
export type AiJob = typeof aiJobs.$inferSelect;
