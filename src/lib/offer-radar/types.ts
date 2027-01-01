export const RADAR_JOB = 'offer_radar';
export const MAX_BOARDS = 20;
export const MAX_RESULTS = 5000;
export const MAX_SAVE = 10;
export const MAX_CHECK = 100;
export const PAGE_SIZE = 25;
export const MAP_URL = 'https://career-ops.org/map';
export const WORKPLACES = ['remote', 'hybrid', 'onsite'] as const;
export type Workplace = typeof WORKPLACES[number];
export const CONTRACTS = ['full_time', 'part_time', 'internship', 'contract', 'temporary'] as const;
export type Contract = typeof CONTRACTS[number];
export const ORIGINS = ['direct', 'map', 'both', 'file'] as const;
export type RadarOrigin = typeof ORIGINS[number];
export type BoardInput = { name: string; url: string };
export type SourceLabel = { name: string; region?: string };
export function sourcesForCountry<T extends SourceLabel>(sources: T[], country: string) {
  return sources.filter(source => !source.region || source.region === country);
}
export type BoardLookup = {
  page: number; total: number; pages: number; updated: string; credits: string;
  boards: Array<BoardInput & { provider: string }>;
};
export type RadarCriteria = {
  role: string;
  employers: string;
  remoteRegions: boolean;
  mapSuggestions: boolean;
  exclude: string;
  location: string;
  country: string;
  workplace: Workplace | 'any';
  contract: Contract | 'any';
  postedDays: number;
  salaryMin: number;
  perCompany: number;
  defaults: boolean;
  useMap: boolean;
  useInfoJobs: boolean;
  boards: BoardInput[];
};
export const defaultCriteria: RadarCriteria = {
  role: '', employers: '', remoteRegions: false, mapSuggestions: false, exclude: '', location: '', country: '', workplace: 'any', contract: 'any',
  postedDays: 0, salaryMin: 0, perCompany: 0, defaults: true, useMap: false, useInfoJobs: false, boards: [],
};

export type RadarCard = {
  title: string;
  company: string;
  url: string;
  location: string | null;
  countries: string[];
  workplace: Workplace | null;
  contract: Contract | null;
  publishedAt: string | null;
  publishedTime?: string | null;
  closingDate: string | null;
  /** Exclusive UTC cutoff. Older cards may only contain a calendar date. */
  closingAt?: string | null;
  salary: string | null;
  annualMaxEur: number | null;
  provider: string;
  source: 'direct' | 'map' | 'file';
  remoteRegion?: boolean;
};
export type LiveStatus = 'active' | 'expired' | 'unknown';
export type LiveReason = 'api' | 'posting' | 'apply' | 'http404' | 'http410' | 'closed' | 'deadline'
  | 'blocked' | 'timeout' | 'unavailable' | 'redirect' | 'ambiguous' | 'unsafe' | 'no_link';
export type LiveCheck = { status: LiveStatus; reason: LiveReason; checkedAt: string };
export type RadarPreview = {
  check: LiveCheck;
  publishedAt?: string;
  closingDate?: string;
  closingAt?: string;
  description?: string;
  languages?: string[];
  workAuthorization?: string[];
  keywords?: { hasBase: boolean; shared: string[]; other: string[] };
};
export type RadarRow = RadarCard & {
  id: string;
  origin: RadarOrigin;
  sharedSkills?: string[];
  isNew: boolean;
  suggested: boolean;
  dismissed: boolean;
  possibleRepost: boolean;
  offerId: string | null;
  firstSeenAt: string;
  check: LiveCheck | null;
};
export type SourceReport = {
  name: string;
  provider: string;
  count: number;
  state: 'ok' | 'more' | 'partial' | 'failed' | 'blocked' | 'timeout';
  total?: number;
  builtAt?: string;
  repeated?: number;
  omitted?: number;
};
export type RadarTask =
  | { action: 'search'; criteria: RadarCriteria; continueFrom?: string }
  | { action: 'import'; links: string[] }
  | { action: 'verify' | 'checkApplications' | 'save'; ids: string[] };
export type RadarPayload = RadarTask & { requestId: string };
export type RadarProgress = {
  action: RadarTask['action'];
  stage: 'queued' | 'searching' | 'checking' | 'completed';
  done: number;
  total: number;
  sources?: SourceReport[];
  found?: number;
  filtered?: number;
  duplicates?: number;
  held?: number;
  skipped?: number;
  hasMore?: boolean;
  added?: number;
  results?: number;
  fresh?: number;
  reposts?: number;
  active?: number;
  expired?: number;
  unknown?: number;
  saved?: Array<{ itemId: string; offerId: string; created: boolean }>;
  checks?: Array<LiveCheck & { id: string }>;
  quotaReached?: boolean;
};
export type StoredProgress = RadarProgress & {
  importIssues?: Array<{ position: number; check: LiveCheck }>;
  searchDate?: string;
  seriesId?: string;
  continuedBy?: string;
  cursors?: Record<string, string>;
};
export type RadarJobView = {
  id: string;
  status: string;
  criteria?: RadarCriteria;
  progress: RadarProgress;
  createdAt: string;
};
export type RadarHistory = {
  recent: RadarJobView[];
  page: number;
  hasNextPage: boolean;
  searches: Array<{ id: string; name: string; criteria: RadarCriteria }>;
  active: RadarJobView | null;
  allowance: { remaining: number; limit: number; unlimited?: boolean };
};
export const VIEWS = ['available', 'new', 'added', 'closing', 'reposts', 'unchecked', 'active', 'unknown', 'expired', 'saved', 'hidden', 'all'] as const;
export type RadarView = typeof VIEWS[number];
export const SORTS = ['position', 'skills', 'newest', 'closing', 'salary', 'verified'] as const;
export type RadarSort = typeof SORTS[number];
export type RadarPage = {
  items: RadarRow[];
  skillRanking?: { hasBase: boolean; hasSkills: boolean; comparable: number };
  importIssues?: Array<{ position: number; check: LiveCheck; linkedInUrl?: string }>;
  nextChecks?: string[];
  total: number;
  page: number;
  unfiltered: number;
  providers: string[];
  job: RadarJobView;
};
export type RadarErrorCode = 'RADAR_INVALID' | 'RADAR_SOURCE' | 'RADAR_BUSY' | 'RADAR_UNAVAILABLE'
  | 'RADAR_CONFLICT' | 'RADAR_NOT_FOUND' | 'RADAR_LIMIT' | 'RADAR_LEASE_LOST' | 'RADAR_MAP_QUERY'
  | 'RADAR_FILE_LIMIT' | 'RADAR_EMPTY_FILE';
export class RadarError extends Error {
  constructor(readonly code: RadarErrorCode, readonly status = 400) { super(code); this.name = 'RadarError'; }
}
