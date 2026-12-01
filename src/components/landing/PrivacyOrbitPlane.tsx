'use client';

import { useEffect, useRef, useState } from 'react';
import { PaperPlaneSvg } from '@/components/landing/LandingArtwork';

export default function PrivacyOrbitPlane() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [orbitPath, setOrbitPath] = useState<string>(
    "path('M 18 0 H 512 A 18 18 0 0 1 530 18 V 412 A 18 18 0 0 1 512 430 H 18 A 18 18 0 0 1 0 412 V 18 A 18 18 0 0 1 18 0 Z')"
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const w = Math.max(80, Math.round(el.clientWidth));
      const h = Math.max(80, Math.round(el.clientHeight));
      const r = 18;
      setOrbitPath(
        `path('M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z')`
      );
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="fl-mac-orbit" aria-hidden="true">
      <PaperPlaneSvg style={{ offsetPath: orbitPath }} />
    </div>
  );
}
