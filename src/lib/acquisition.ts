/** Public, shared links only. Never accept a lead ID, an email or a free-form campaign. */
export const CHANNELS = ['capter', 'linkedin', 'community', 'workshop', 'referral'] as const;
export type Channel = typeof CHANNELS[number];

export function readChannel(value: unknown): Channel | null {
  return CHANNELS.find(channel => channel === value) ?? null;
}

export function trialLink(channel: Channel) {
  return `https://matchply.com/try?via=${channel}`;
}

export const CHANNEL_STAGES = ['trial_started', 'cv_imported', 'cv_optimized', 'cv_downloaded', 'signup_completed', 'checkout_opened'] as const;
export function channelEvent(channel: Channel, stage: string) {
  return `via_${channel}_${stage}`;
}
export const CHANNEL_EVENTS = new Set(CHANNELS.flatMap(channel => CHANNEL_STAGES.map(stage => channelEvent(channel, stage))));
