'use client';

import { useState } from 'react';
import { usePortalQuestions } from './usePortalQuestions';
import ApplicationFormDialog from './ApplicationFormDialog';
import type { listPreparationOffers } from '@/lib/application-form/store';

export type PreparationOffers = Awaited<ReturnType<typeof listPreparationOffers>>;

// Remount per job so pending drafts, memory revisions and clipboard feedback never cross employers.
function Step({ offer, current, total, advance, onClose }: {
  offer: PreparationOffers[number]; current: number; total: number; advance: () => void; onClose: () => void;
}) {
  const { portalQuestions } = usePortalQuestions(offer);
  return <ApplicationFormDialog offerId={offer.id} title={offer.title} company={offer.company} url={offer.url}
    portalQuestions={portalQuestions} onClose={onClose} sequence={{ current, total, score: offer.score, advance }} />;
}

export default function PreparationQueue({ offers, onClose, onFinish }: {
  offers: PreparationOffers; onClose: () => void; onFinish: () => void;
}) {
  const [index, setIndex] = useState(0);
  return <Step key={offers[index].id} offer={offers[index]} current={index + 1} total={offers.length}
    onClose={onClose} advance={() => index + 1 === offers.length ? onFinish() : setIndex(index + 1)} />;
}
