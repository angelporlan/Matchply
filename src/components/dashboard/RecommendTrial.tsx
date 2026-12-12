'use client';

import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';
import { trialLink } from '@/lib/acquisition';

export default function RecommendTrial() {
  const { language } = useLanguage();
  const es = language === 'es';
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(trialLink('referral'));
      setStatus(es ? 'Enlace copiado' : 'Link copied');
      trackUmamiConversion('referral_copied');
    } catch { setStatus(trialLink('referral')); }
  }
  return <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-subtle pt-4 text-sm">
    <p className="text-text-muted">{es ? 'Recomienda Matchply sin compartir tu CV.' : 'Recommend Matchply without sharing your resume.'}</p>
    <Button type="button" variant="secondary" onClick={copy}><Link2 size={16} aria-hidden />{es ? 'Copiar enlace de prueba' : 'Copy trial link'}</Button>
    <span role="status" className="break-all select-all">{status}</span>
  </div>;
}
