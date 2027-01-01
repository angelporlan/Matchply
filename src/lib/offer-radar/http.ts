import { clientIpKey } from '@/lib/client-ip';
import { readSafeJson } from '@/lib/input-safety';
import { consumeProductIp, consumeProductSession } from '@/lib/product-rate-limit';
import { consumeRateLimit } from '@/lib/rate-limit';
import type { previewResult } from './preview';
import { saveFitPreferences } from './for-you';
import { setSchedule } from './schedule';
import { RadarError } from './types';
import { writeRadar } from './store';

export async function requestRadar(req: Request, userId: string, initiatedByUserId = userId, guest = false, preview?: typeof previewResult) {
  const body: unknown = await readSafeJson(req);
  const action = (body as { action?: string } | null)?.action;
  // Only a browser session supplies this handler. Applications-only API keys cannot compare a CV.
  if (action === 'schedule' || action === 'fitPreferences') {
    if (!preview || guest || initiatedByUserId !== userId) throw new RadarError('RADAR_INVALID', 403);
    consumeProductSession(userId, 'radarEdit');
    return action === 'schedule' ? setSchedule(userId, body) : saveFitPreferences(userId, body);
  }
  if (action === 'preview' && preview) {
    consumeProductIp(req, 'radarPreview');
    consumeProductSession(userId, 'radarPreview');
    if (guest) consumeRateLimit(`radar:guest:${clientIpKey(req)}`, 12, 600_000);
    return preview(userId, body, req.signal);
  }
  if (!['pin', 'unpin', 'hide', 'restore'].includes(action || '')) {
    consumeProductIp(req, 'radar');
    consumeProductSession(userId, 'radar');
    if (guest) consumeRateLimit(`radar:guest:${clientIpKey(req)}`, 12, 600_000);
  } else consumeProductSession(userId, 'radarEdit');
  return writeRadar(userId, body, initiatedByUserId);
}
