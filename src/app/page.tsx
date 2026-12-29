import type { Metadata } from 'next';
import { cookies, type UnsafeUnwrappedCookies } from 'next/headers';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import '@/styles/landing.css';
import LandingHeader from '@/components/landing/LandingHeader';
import LandingFilm from '@/components/landing/LandingFilm';
import LandingMarquee from '@/components/landing/LandingMarquee';
import LandingPillars from '@/components/landing/LandingPillars';
import LandingPricing from '@/components/landing/LandingPricing';
import LandingFaq from '@/components/landing/LandingFaq';
import LandingSkyFooter from '@/components/landing/LandingSkyFooter';
import LandingCtaLink from '@/components/landing/LandingCtaLink';
import LandingExperimentBeacon from '@/components/landing/LandingExperimentBeacon';
import { OrigamiCloudSvg, PaperPlaneSvg } from '@/components/landing/LandingArtwork';
import { getRequestContext } from '@/lib/request-context';
import { GUEST_MAX_CVS, GUEST_MAX_PDF_DOWNLOADS, hasProAccess } from '@/lib/subscription';
import { landingContent, landingLimitText } from '@/lib/landing-content';
import { readLandingExperiment } from '@/lib/landing-experiment-server';
import { getPlanConfig } from '@/lib/plan-store';
import { PRO_TRIAL_DAYS } from '@/lib/billing-policy';
import { BILLING_OFFERS } from '@/lib/stripe';
import type { Language } from '@/lib/i18n/types';

function landingLanguage(): Language {
  return (cookies() as unknown as UnsafeUnwrappedCookies).get('lang')?.value === 'en' ? 'en' : 'es';
}

export function generateMetadata(): Metadata {
  const copy = landingContent[landingLanguage()].metadata;
  return {
    ...copy,
    metadataBase: new URL(process.env.NEXTAUTH_URL || 'https://matchply.com'),
    alternates: { canonical: '/' },
    openGraph: { ...copy, type: 'website', siteName: 'Matchply' },
  };
}

export const dynamic = 'force-dynamic';

export default async function LandingPage() {
  const language = landingLanguage();
  const copy = landingContent[language];
  const [ctx, planConfig, experiment] = await Promise.all([
    getRequestContext(),
    getPlanConfig(),
    readLandingExperiment(),
  ]);

  const user = ctx.effectiveUser;
  const isLoggedIn = Boolean(user && !user.isGuest);
  const isPro = Boolean(user && hasProAccess(user));

  const headline = copy.hero.headlines[experiment.variant || 'A'];
  const freeHref = isLoggedIn ? '/dashboard' : '/try';
  const freeLabel = isLoggedIn ? copy.hero.workspaceCta : copy.hero.cta;
  const checkoutHref = '/dashboard/subscription?interval=monthly&source=landing-pricing';
  const proHref = isPro
    ? '/dashboard/subscription'
    : isLoggedIn
      ? checkoutHref
      : `/register?plan=pro&source=landing-pricing&next=${encodeURIComponent(checkoutHref)}`;

  const unlimited = language === 'es' ? 'Sin límite' : 'Unlimited';
  const annualEur = Math.round(BILLING_OFFERS.annual.amount / 100);
  const annualMonthlyEur = Math.round(annualEur / 12);

  const limits = {
    cvs: GUEST_MAX_CVS,
    pdfs: GUEST_MAX_PDF_DOWNLOADS,
    freeCvs: planConfig.free.maxCvs ?? unlimited,
    proCvs: planConfig.pro.maxCvs ?? unlimited,
    freeBaseCvs: planConfig.free.maxBaseCvs ?? unlimited,
    freeAdaptedCvs: planConfig.free.maxAdaptedCvs ?? unlimited,
    freeAi: planConfig.free.generalAiMonthly,
    proAi: planConfig.pro.generalAiMonthly,
    freeMatching: planConfig.free.matchingMonthly,
    proMatching: planConfig.pro.matchingMonthly,
    freeDiscovery: planConfig.free.discoveryMonthly,
    proDiscovery: planConfig.pro.discoveryMonthly,
    proBatch: planConfig.pro.matchBatchSize,
    proApiKeys: planConfig.pro.apiKeys,
    trialDays: PRO_TRIAL_DAYS,
    annualPrice: language === 'es' ? `${annualEur} €` : `€${annualEur}`,
    annualMonthly: language === 'es' ? `${annualMonthlyEur} €` : `€${annualMonthlyEur}`,
    discount: 20,
  };

  return (
    <div className="fl">
      <LandingHeader
        isLoggedIn={isLoggedIn}
        copy={copy.nav}
        ctaHref={freeHref}
        ctaLabel={isLoggedIn ? copy.nav.workspace : copy.nav.ctaFree}
      />

      <main id="main-content" tabIndex={-1}>
        <LandingExperimentBeacon experiment={experiment} />

        {/* ============================================================
            Hero & Launch Video (.fl-hero)
            ============================================================ */}
        <section aria-labelledby="landing-title" className="fl-hero">
          <div className="fl-clouds" aria-hidden="true">
            <OrigamiCloudSvg className="fl-cloud fl-cloud-1 fl-cloud-drift-a" />
            <OrigamiCloudSvg className="fl-cloud fl-cloud-2 fl-cloud-drift-b" />
            <OrigamiCloudSvg className="fl-cloud fl-cloud-3 fl-cloud-drift-a" />
            <OrigamiCloudSvg className="fl-cloud fl-cloud-4 fl-cloud-drift-b" />
            <div className="fl-glide fl-glide0">
              <PaperPlaneSvg />
            </div>
            <div className="fl-glide fl-glide1">
              <PaperPlaneSvg />
            </div>
          </div>

          <div className="fl-copy">
            <p className="fl-kicker">{copy.hero.eyebrow}</p>
            <h1 id="landing-title">
              {headline.lead} <em className="fl-accent">{headline.accent}</em>
            </h1>
            <p>{copy.hero.description}</p>

            <div className="fl-hero-actions">
              <LandingCtaLink href={freeHref} className="fl-btn fl-btn-white">
                <span>{freeLabel}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </LandingCtaLink>
              <Link href={isPro ? '/dashboard/subscription' : '#pricing'} className="fl-btn fl-btn-glass">
                {isPro ? copy.hero.secondaryWorkspaceCta : copy.hero.secondaryCta}
              </Link>
            </div>

            <p className="fl-trust">
              {isLoggedIn
                ? copy.hero.accountReassurance
                : landingLimitText(copy.hero.reassurance, limits)}
            </p>
          </div>

          <LandingFilm
            label={copy.hero.filmLabel}
            playLabel={copy.hero.playFilm}
            pauseLabel={copy.hero.pauseFilm}
            muteLabel={copy.hero.muteFilm}
            unmuteLabel={copy.hero.unmuteFilm}
            fallbackLabel={copy.hero.fallbackFilm}
          />
        </section>

        {/* ============================================================
            Capability Marquee Strip (.fl-strip)
            ============================================================ */}
        <LandingMarquee copy={copy.marquee} />

        {/* ============================================================
            3 Pillars + Privacy/Control + 8-Card Features Grid
            ============================================================ */}
        <LandingPillars copy={copy} limits={limits} ctaHref={freeHref} />

        {/* ============================================================
            Pricing Section (#pricing)
            ============================================================ */}
        <LandingPricing
          copy={copy.pricing}
          limits={limits}
          freeHref={freeHref}
          proHref={proHref}
          isPro={isPro}
        />

        {/* ============================================================
            FAQ Accordion (#faq)
            ============================================================ */}
        <LandingFaq copy={copy.faq} limits={limits} />
      </main>

      {/* ============================================================
          Interactive Sky Mini-Game & Closing Footer
          ============================================================ */}
      <LandingSkyFooter
        copy={copy.footerGame}
        navCopy={copy.nav}
        footerLinksCopy={{
          privacy: language === 'es' ? 'Privacidad' : 'Privacy',
          terms: language === 'es' ? 'Términos' : 'Terms',
          cookies: 'Cookies',
          support: language === 'es' ? 'Información y soporte' : 'Information and support',
        }}
        ctaHref={freeHref}
        ctaLabel={isLoggedIn ? copy.footerGame.workspaceCta : copy.footerGame.primaryCta}
      />
    </div>
  );
}
