export const DISCOVERY_MODEL = 'gpt-6-luna';
export const DISCOVERY_MAX_OFFERS = 5;
export const DISCOVERY_MAX_CANDIDATES = 8;
export const DISCOVERY_MIN_SCORE = 65;

export type DiscoveryCriteria = { role: string; location: string; workplace: 'any' | 'remote' | 'hybrid' | 'onsite' };
export type DiscoverOffersPayload = { requestId: string; criteria?: DiscoveryCriteria };
export type DiscoveryStage = 'queued' | 'searching' | 'checking' | 'scoring' | 'saving' | 'completed';
export type DiscoveryItem = { id: string; title: string; company: string; url: string; score: number;
  location?: string | null; workplace?: string | null; matched?: string[] };
export type DiscoveryProgress = {
  stage: DiscoveryStage;
  criteria?: DiscoveryCriteria;
  outsideWorkplace?: number;
  closed?: number;
  unsafe?: number;
  found: number;
  added: DiscoveryItem[];
  duplicates: number;
  belowThreshold: number;
  evaluationErrors: number;
  published?: boolean;
};

export function initialDiscoveryProgress(criteria?: DiscoveryCriteria): DiscoveryProgress {
  return { ...(criteria && { criteria }), stage: 'queued', found: 0, added: [], duplicates: 0, belowThreshold: 0, evaluationErrors: 0 };
}

export class DiscoveryError extends Error {
  constructor(code: string, readonly retryable = false) { super(code); this.name = 'DiscoveryError'; }
}
