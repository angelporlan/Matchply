import type { CSSProperties } from 'react';

export function OrigamiCloudSvg({
  className = '',
  style,
  variant = 'sky',
}: {
  className?: string;
  style?: CSSProperties;
  variant?: 'sky' | 'paper';
}) {
  const light = variant === 'paper' ? '#dbe4ff' : '#ffffff';
  const mid = variant === 'paper' ? '#c3d0fb' : '#e2e8ff';
  const base = variant === 'paper' ? '#b3c2f7' : '#c9d3fb';

  return (
    <svg
      viewBox="0 0 222 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={style}
      aria-hidden="true"
    >
      <path d="M0 70 L28 42 L111 72 Z" fill={light} />
      <path d="M28 42 L58 18 L111 72 Z" fill={mid} />
      <path d="M58 18 L86 8 L111 72 Z" fill={light} />
      <path d="M86 8 L111 24 L111 72 Z" fill={mid} />
      <path d="M111 24 L138 6 L111 72 Z" fill={light} />
      <path d="M138 6 L166 24 L111 72 Z" fill={mid} />
      <path d="M166 24 L194 40 L111 72 Z" fill={light} />
      <path d="M194 40 L222 70 L111 72 Z" fill={mid} />
      <path d="M0 70 L222 70 L222 72 L0 72 Z" fill={base} />
    </svg>
  );
}

export function PaperPlaneSvg({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 120 60"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`fl-plane ${className}`.trim()}
      style={style}
      aria-hidden="true"
    >
      <path d="M2 28 L118 6 L40 36 Z" fill="#ffffff" />
      <path d="M40 36 L118 6 L58 56 Z" fill="#d6defb" />
      <path d="M40 36 L58 56 L46 40 Z" fill="#a9b7f0" />
      <path d="M2 28 L40 36 L30 40 Z" fill="#c3cdf7" />
    </svg>
  );
}

export function OrbitLoopSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1260 768"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        className="fl-loop-path"
        d="M 40 384 V 180 A 150 150 0 0 1 190 30 H 1070 A 150 150 0 0 1 1220 180 V 588 A 150 150 0 0 1 1070 738 H 190 A 150 150 0 0 1 40 588 Z"
      />
    </svg>
  );
}

export function TrailArcSvg({ flip = false }: { flip?: boolean }) {
  return (
    <>
      <svg
        className="fl-trail"
        viewBox="0 0 300 160"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path d={flip ? 'M 290 150 C 240 20 120 10 10 70' : 'M 10 150 C 60 20 180 10 290 70'} />
      </svg>
      <div className="fl-trail-plane" aria-hidden="true">
        <PaperPlaneSvg />
      </div>
    </>
  );
}

export function FlightArcDecoration({ side }: { side: 'left' | 'right' }) {
  const isRight = side === 'right';
  return (
    <div className={`fl-flight ${isRight ? 'fl-flight-right' : 'fl-flight-left'}`} aria-hidden="true">
      <svg viewBox="0 0 300 160" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d={isRight ? 'M 290 150 C 240 20 120 10 10 70' : 'M 10 150 C 60 20 180 10 290 70'} />
      </svg>
      <div className="fl-flight-plane">
        <PaperPlaneSvg />
      </div>
    </div>
  );
}
