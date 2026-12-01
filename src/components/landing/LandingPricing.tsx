import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { OrigamiCloudSvg, PaperPlaneSvg } from '@/components/landing/LandingArtwork';
import LandingReveal from '@/components/landing/LandingReveal';
import LandingCtaLink from '@/components/landing/LandingCtaLink';
import { landingLimitText, type LandingContent } from '@/lib/landing-content';

export default function LandingPricing({
  copy,
  limits,
  freeHref,
  proHref,
  isPro,
}: {
  copy: LandingContent['pricing'];
  limits: Record<string, string | number>;
  freeHref: string;
  proHref: string;
  isPro: boolean;
}) {
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="fl-price-sky scroll-mt-20">
      <OrigamiCloudSvg
        className="fl-band-cloud-l"
        style={{ top: '96px', bottom: 'auto', left: '-30px' }}
      />
      <OrigamiCloudSvg
        className="fl-band-cloud-r"
        style={{ top: '260px', bottom: 'auto', right: '-24px' }}
      />
      <div className="fl-glide fl-glide0" aria-hidden="true">
        <PaperPlaneSvg />
      </div>
      <div className="fl-glide fl-glide1" aria-hidden="true">
        <PaperPlaneSvg />
      </div>

      <div className="px-wrap">
        <LandingReveal>
          <p className="fl-eyebrow">{copy.eyebrow}</p>
          <h2 id="pricing-title">
            {copy.titleLead} <em className="fl-accent">{copy.titleAccent}</em>
          </h2>
          <p className="fl-lede">{copy.description}</p>
        </LandingReveal>

        <div className="px-cards">
          {/* Plan 1: Free Account */}
          <div className="px-card">
            <h3>{copy.free.name}</h3>
            <p className="px-sub">{copy.free.subtitle}</p>

            <div className="px-price-row">
              <strong>{copy.free.price}</strong>
              <span className="px-price-period">{copy.free.period}</span>
            </div>
            <p className="px-annual-hint">{landingLimitText(copy.free.hint, limits)}</p>

            <ul className="px-list">
              {copy.free.features.map((feature) => (
                <li key={feature}>
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1f3fd6]" aria-hidden="true" />
                  <span>{landingLimitText(feature, limits)}</span>
                </li>
              ))}
            </ul>

            <LandingCtaLink href={freeHref} className="px-buy">
              <span>{copy.free.cta}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LandingCtaLink>
          </div>

          {/* Plan 2: PRO with white outer double-border halo */}
          <div className="px-card is-best">
            <span className="px-badge">{copy.pro.badge}</span>
            <h3>{copy.pro.name}</h3>
            <p className="px-sub">{copy.pro.subtitle}</p>

            <div className="px-price-row">
              <strong>{copy.pro.price}</strong>
              <span className="px-price-period">{copy.pro.period}</span>
            </div>
            <p className="px-annual-hint">{landingLimitText(copy.pro.annualHint, limits)}</p>

            <ul className="px-list">
              {copy.pro.features.map((feature) => (
                <li key={feature}>
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1f3fd6]" aria-hidden="true" />
                  <span>{landingLimitText(feature, limits)}</span>
                </li>
              ))}
            </ul>

            <Link href={proHref} prefetch={false} className="px-buy px-buy-solid">
              <span>{isPro ? copy.pro.manageCta : copy.pro.cta}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Trial callout bar */}
        <div className="px-trial">
          <div className="max-w-lg">
            <div className="text-sm font-bold text-white">{copy.trialBanner.title}</div>
            <p className="mt-1 text-xs leading-relaxed text-white/85">
              {landingLimitText(copy.trialBanner.subtitle, limits)}
            </p>
          </div>
          <LandingCtaLink href={freeHref} className="fl-btn fl-btn-white !min-h-[44px] !px-5 !text-sm">
            <span>{copy.trialBanner.cta}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </LandingCtaLink>
        </div>

        {/* 4 trust points */}
        <div className="px-trust">
          {copy.trust.map((item) => (
            <span key={item} className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{item}</span>
            </span>
          ))}
        </div>

        <p className="px-footnote">
          {copy.footnote.split('matchplyapp@gmail.com')[0]}
          <a href="mailto:matchplyapp@gmail.com">matchplyapp@gmail.com</a>
        </p>
      </div>
    </section>
  );
}
