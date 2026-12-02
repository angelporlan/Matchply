import type { ReactNode } from 'react';
import { OrigamiCloudSvg, PaperPlaneSvg } from '@/components/landing/LandingArtwork';

/**
 * Shared atmospheric wrapper connecting /try, /login and /register with the
 * landing sky/paper visual layer while keeping form surfaces legible and calm.
 */
export default function OnboardingStage({
  children,
  maxWidth = 'md',
}: {
  children: ReactNode;
  maxWidth?: 'md' | 'xl';
}) {
  const widthClass = maxWidth === 'xl' ? 'max-w-xl' : 'max-w-md';

  return (
    <div className="fl-onboarding flex items-center justify-center px-4 pt-8 pb-20 sm:py-12">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <OrigamiCloudSvg
          variant="paper"
          className="absolute -bottom-3 -left-10 w-56 opacity-75 dark:opacity-15 sm:w-72"
        />
        <OrigamiCloudSvg
          variant="paper"
          className="absolute -bottom-2 -right-8 w-52 opacity-70 dark:opacity-15 sm:w-64"
        />
        <OrigamiCloudSvg
          variant="paper"
          className="hidden sm:block absolute left-6 top-10 w-36 opacity-55 dark:opacity-10"
        />
        <svg
          className="hidden sm:block absolute right-10 top-8 h-32 w-56"
          viewBox="0 0 220 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            className="fl-onboarding-arc"
            d="M 10 108 C 58 26, 132 16, 196 34"
          />
        </svg>
        <div className="fl-onboarding-plane hidden sm:block absolute right-12 top-11">
          <PaperPlaneSvg className="w-11 h-auto" />
        </div>
      </div>

      <main id="main-content" className={`relative z-10 w-full min-w-0 mx-auto ${widthClass}`}>
        {children}
      </main>
    </div>
  );
}
