import Link from 'next/link';
import { FlightArcDecoration, OrigamiCloudSvg } from '@/components/landing/LandingArtwork';
import { landingLimitText, type LandingContent } from '@/lib/landing-content';

export default function LandingFaq({
  copy,
  limits,
}: {
  copy: LandingContent['faq'];
  limits: Record<string, string | number>;
}) {
  return (
    <section id="faq" aria-labelledby="faq-title" className="fl-faq-section scroll-mt-20">
      <FlightArcDecoration side="right" />
      <div className="fl-faq">
        <div className="fl-faq-head">
          <div className="relative mx-auto mb-3 h-12 w-32" aria-hidden="true">
            <OrigamiCloudSvg
              variant="paper"
              className="mx-auto w-28"
            />
          </div>
          <p className="fl-eyebrow">{copy.eyebrow}</p>
          <h2 id="faq-title">
            {copy.titleLead} <em className="fl-accent">{copy.titleAccent}</em>
          </h2>
        </div>

        {copy.items.map((item, idx) => (
          <details key={item.question} open={idx === 0}>
            <summary>
              <span>{item.question}</span>
              <i className="fl-faq-plus" aria-hidden="true" />
            </summary>
            <div className="fl-faq-body">
              <p>{landingLimitText(item.answer, limits)}</p>
              {item.linkLabel && (
                <Link
                  href="/privacy"
                  className="mt-2 inline-flex min-h-11 items-center font-semibold text-[#1f3fd6] underline underline-offset-4 dark:text-[#93c5fd]"
                >
                  {item.linkLabel}
                </Link>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
