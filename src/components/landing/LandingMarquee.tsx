'use client';

import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { PaperPlaneSvg } from '@/components/landing/LandingArtwork';
import type { LandingContent } from '@/lib/landing-content';

export default function LandingMarquee({ copy }: { copy: LandingContent['marquee'] }) {
  const [paused, setPaused] = useState(false);

  return (
    <div className="fl-strip" data-paused={paused ? 'true' : 'false'}>
      <ul className="fl-strip-track" aria-label="Matchply">
        {copy.items.map((item) => (
          <li key={`a-${item}`}>
            <PaperPlaneSvg className="fl-strip-plane" />
            <span>{item}</span>
          </li>
        ))}
        {copy.items.map((item) => (
          <li key={`b-${item}`} aria-hidden="true">
            <PaperPlaneSvg className="fl-strip-plane" />
            <span>{item}</span>
          </li>
        ))}
      </ul>

      <div className="fl-strip-pause-wrap">
        <button
          type="button"
          onClick={() => setPaused((prev) => !prev)}
          aria-label={paused ? copy.play : copy.pause}
          className="fl-strip-pause"
        >
          {paused ? (
            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
          ) : (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}
