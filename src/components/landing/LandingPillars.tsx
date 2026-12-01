import Link from 'next/link';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  Columns3,
  Download,
  FileCheck2,
  FileDiff,
  FileSearch,
  FileText,
  GitCompare,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Pencil,
  Puzzle,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import {
  FlightArcDecoration,
  OrigamiCloudSvg,
  PaperPlaneSvg,
  TrailArcSvg,
} from '@/components/landing/LandingArtwork';
import PrivacyOrbitPlane from '@/components/landing/PrivacyOrbitPlane';
import LandingReveal from '@/components/landing/LandingReveal';
import LandingCtaLink from '@/components/landing/LandingCtaLink';
import { landingLimitText, type LandingContent } from '@/lib/landing-content';

function MiniFeaturePreview({
  id,
  previews,
}: {
  id: string;
  previews: LandingContent['explore']['previews'];
}) {
  switch (id) {
    case 'diff':
      return (
        <div className="space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between font-bold text-[#1f3fd6]">
            <span>{previews.diffHeader}</span>
            <span className="rounded bg-[#eef2ff] px-1.5 py-0.5">+2</span>
          </div>
          <div className="rounded bg-rose-50 px-2 py-1 text-rose-700 line-through">
            {previews.diffOld}
          </div>
          <div className="rounded bg-emerald-50 px-2 py-1 font-semibold text-emerald-800">
            {previews.diffNew}
          </div>
          <div className="rounded bg-slate-50 px-2 py-1 text-slate-500">
            {previews.diffKeep}
          </div>
        </div>
      );
    case 'matching':
      return (
        <div className="space-y-2 text-[10px]">
          <div className="flex items-center justify-between font-bold">
            <span>{previews.batchTitle}</span>
            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-emerald-800">88%</span>
          </div>
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-[88%] rounded-full bg-[#1f3fd6]" />
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-[76%] rounded-full bg-emerald-500" />
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-[64%] rounded-full bg-amber-400" />
            </div>
          </div>
          <div className="text-[9px] text-slate-500">PostgreSQL · Go · Distributed</div>
        </div>
      );
    case 'extension':
      return (
        <div className="space-y-2 text-[10px]">
          <div className="flex items-center gap-1.5 font-bold text-[#0a66c2]">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-[#0a66c2] text-[9px] text-white">
              in
            </span>
            <span>{previews.linkedinTitle}</span>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-1.5">
            <div className="font-semibold">{previews.linkedinRole}</div>
            <div className="text-[9px] text-slate-500">{previews.linkedinMeta}</div>
          </div>
          <div className="inline-flex rounded-full bg-[#1f3fd6] px-2.5 py-1 text-[9px] font-bold text-white">
            {previews.linkedinSaved}
          </div>
        </div>
      );
    case 'discovery':
      return (
        <div className="space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between font-bold text-[#1f3fd6]">
            <span>{previews.discoveryTitle}</span>
            <span>≥ 65%</span>
          </div>
          <div className="flex items-center justify-between rounded bg-[#f4f6fd] px-2 py-1">
            <span className="font-semibold">Stripe · Platform</span>
            <span className="font-bold text-emerald-700">91%</span>
          </div>
          <div className="flex items-center justify-between rounded bg-[#f4f6fd] px-2 py-1">
            <span className="font-semibold">Vercel · DX Eng</span>
            <span className="font-bold text-emerald-700">84%</span>
          </div>
        </div>
      );
    case 'research':
      return (
        <div className="space-y-1.5 text-[10px]">
          <div className="font-bold text-[#1f3fd6]">{previews.researchTitle}</div>
          <div className="rounded bg-slate-50 p-1.5 text-[9px] leading-relaxed text-slate-600">
            {previews.researchBody}
          </div>
          <div className="flex gap-1">
            <span className="rounded bg-[#eef2ff] px-1.5 py-0.5 text-[9px] font-semibold text-[#1f3fd6]">
              {previews.researchTag1}
            </span>
            <span className="rounded bg-[#eef2ff] px-1.5 py-0.5 text-[9px] font-semibold text-[#1f3fd6]">
              {previews.researchTag2}
            </span>
          </div>
        </div>
      );
    case 'letters':
      return (
        <div className="space-y-1.5 text-[10px]">
          <div className="font-bold text-[#1f3fd6]">{previews.lettersTitle}</div>
          <div className="space-y-1 rounded bg-slate-50 p-1.5 text-[9px] text-slate-600">
            <div className="h-1.5 w-4/5 rounded bg-slate-300" />
            <div className="h-1.5 w-full rounded bg-slate-200" />
            <div className="h-1.5 w-2/3 rounded bg-slate-200" />
          </div>
          <div className="text-[9px] font-semibold text-emerald-700">{previews.lettersReady}</div>
        </div>
      );
    case 'crm':
      return (
        <div className="space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between font-bold">
            <span>{previews.crmTitle}</span>
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-800">
              {previews.crmStatus}
            </span>
          </div>
          <div className="rounded bg-[#f4f6fd] p-1.5 text-[9px]">
            <div className="font-semibold">{previews.crmContact}</div>
            <div className="text-slate-500">{previews.crmFollowup}</div>
          </div>
          <div className="text-[9px] text-[#1f3fd6]">{previews.crmNotes}</div>
        </div>
      );
    default:
      return (
        <div className="space-y-2 text-[10px]">
          <div className="flex items-center justify-between font-bold text-[#1f3fd6]">
            <span>{previews.apiTitle}</span>
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] text-emerald-800">
              {previews.apiStatus}
            </span>
          </div>
          <div className="rounded border border-slate-200 bg-slate-900 px-2 py-1.5 font-mono text-[9px] text-emerald-300">
            mp_live_••••••••4f8a
          </div>
          <div className="text-[9px] text-slate-500">{previews.apiFooter}</div>
        </div>
      );
  }
}

const featureIcons = {
  diff: FileDiff,
  matching: Target,
  extension: Puzzle,
  discovery: Sparkles,
  research: FileSearch,
  letters: MessageSquare,
  crm: Building2,
  api: KeyRound,
} as const;

export default function LandingPillars({
  copy,
  limits,
  ctaHref,
}: {
  copy: LandingContent;
  limits: Record<string, string | number>;
  ctaHref: string;
}) {
  const { pillarTailor, pillarPipeline, pillarEditor, privacy, explore } = copy;
  const dockIcons = [Check, Pencil, GitCompare, FileText, Save];
  const privacyIcons = [FileText, FileSearch, FileDiff, FileCheck2];
  const inspectorIcons = [Sparkles, FileSearch, Mail, MessageSquare];

  return (
    <>
      {/* ============================================================
          Pillar 1 — Tailoring (#how-it-works)
          ============================================================ */}
      <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-20">
        <div className="fl-container">
          <div className="fl-ch4">
            <LandingReveal>
              <p className="fl-eyebrow">{pillarTailor.eyebrow}</p>
              <h2 id="how-title">
                {pillarTailor.titleLead} <em className="fl-accent">{pillarTailor.titleAccent}</em>
              </h2>
              <p className="fl-lede">{pillarTailor.description}</p>
            </LandingReveal>

            <LandingReveal className="fl-ch4-art">
              <TrailArcSvg />
              <div className="fl-paper">
                <div className="fl-card-float">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--fl-border)] pb-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1f3fd6]">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {pillarTailor.badge}
                    </span>
                    <span className="rounded-md bg-[#f4f6fd] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0f1d6e] dark:bg-white/10 dark:text-white">
                      {pillarTailor.fileName}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {pillarTailor.modes.map((mode, idx) => (
                      <span
                        key={mode}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          idx === 1
                            ? 'bg-[#1f3fd6] text-white'
                            : 'bg-[#f4f6fd] text-[var(--fl-muted)] dark:bg-white/10'
                        }`}
                      >
                        {mode}
                      </span>
                    ))}
                  </div>

                  <div className="mt-3.5 space-y-2 text-xs leading-relaxed">
                    <div className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800 line-through dark:bg-rose-950/50 dark:text-rose-200">
                      − {pillarTailor.removedLine}
                    </div>
                    <div className="rounded-xl bg-emerald-50 px-3 py-2 font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                      + {pillarTailor.addedLine}
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-5 gap-2 border-t border-[var(--fl-border)] pt-3.5">
                    {pillarTailor.actions.map((label, idx) => {
                      const Icon = dockIcons[idx] ?? Check;
                      return (
                        <div
                          key={label}
                          className={`flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold ${
                            idx === 0
                              ? 'bg-[#1f3fd6] text-white'
                              : 'bg-[#f4f6fd] text-[var(--fl-ink)] dark:bg-white/10'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="fl-renames">
                  {pillarTailor.renames.map((row) => (
                    <div key={row.next} className="fl-rename-row">
                      <span className="fl-rename-old">{row.old}</span>
                      <span className="fl-rename-new">→ {row.next}</span>
                    </div>
                  ))}
                </div>
              </div>
            </LandingReveal>
          </div>
        </div>
      </section>

      {/* ============================================================
          Pillar 2 — Pipeline & Fit Workspace (Royal Blue Band)
          ============================================================ */}
      <section aria-labelledby="pipeline-title" className="fl-band">
        <OrigamiCloudSvg className="fl-band-cloud-l" />
        <OrigamiCloudSvg className="fl-band-cloud-r" />

        <div className="fl-container">
          <div className="fl-ch4 is-flip">
            <LandingReveal>
              <p className="fl-eyebrow">{pillarPipeline.eyebrow}</p>
              <h2 id="pipeline-title">
                {pillarPipeline.titleLead} <em className="fl-accent">{pillarPipeline.titleAccent}</em>
              </h2>
              <p className="fl-lede">{pillarPipeline.description}</p>
            </LandingReveal>

            <LandingReveal className="fl-ch4-art">
              <TrailArcSvg flip />
              <div className="fl-paper !p-4 sm:!p-7">
                <div className="fl-window">
                  <div className="fl-window-bar">
                    <span className="fl-dot bg-[#ff5f57]" aria-hidden="true" />
                    <span className="fl-dot bg-[#febc2e]" aria-hidden="true" />
                    <span className="fl-dot bg-[#28c840]" aria-hidden="true" />
                    <span className="ml-2">{pillarPipeline.windowTitle}</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-[190px_1fr_235px]">
                    {/* Sidebar */}
                    <div className="hidden border-r border-[var(--fl-border)] bg-[#f8faff] p-3.5 text-xs md:flex md:flex-col md:justify-between dark:bg-[#0f1733]">
                      <div className="space-y-4">
                        <ul className="space-y-1">
                          {pillarPipeline.sidebarItems.map((item, idx) => (
                            <li
                              key={item.label}
                              className={`flex items-center justify-between rounded-lg px-2.5 py-2 font-semibold ${
                                item.active
                                  ? 'bg-[#1f3fd6] text-white'
                                  : 'text-[var(--fl-ink)] opacity-80'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                {idx === 0 && <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />}
                                {idx === 1 && <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
                                {idx === 2 && <Building2 className="h-3.5 w-3.5" aria-hidden="true" />}
                                {idx === 3 && <Users className="h-3.5 w-3.5" aria-hidden="true" />}
                                {item.label}
                              </span>
                              <span className="text-[11px] opacity-80">{item.count}</span>
                            </li>
                          ))}
                        </ul>

                        <div>
                          <div className="px-2 text-[10px] font-bold tracking-wider text-[var(--fl-faint)]">
                            {pillarPipeline.dateFilterLabel}
                          </div>
                          <ul className="mt-1.5 space-y-1">
                            {pillarPipeline.dateFilters.map((filter) => (
                              <li
                                key={filter}
                                className="flex items-center gap-2 rounded-md px-2 py-1 text-[11.5px] font-medium text-[var(--fl-muted)]"
                              >
                                <Columns3 className="h-3 w-3 text-[#1f3fd6]" aria-hidden="true" />
                                <span>{filter}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="mt-6 rounded-xl border border-[var(--fl-border)] bg-white p-2.5 text-[11px] dark:bg-white/5">
                        <div className="flex items-center gap-1.5 font-bold text-[#1f3fd6]">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          <span>{pillarPipeline.sidebarFooterTitle}</span>
                        </div>
                        <p className="mt-0.5 text-[10.5px] text-[var(--fl-muted)]">
                          {pillarPipeline.sidebarFooterBody}
                        </p>
                      </div>
                    </div>

                    {/* Main panel */}
                    <div className="min-w-0">
                      <div className="relative overflow-hidden bg-gradient-to-b from-[#1f3fd6] to-[#3c6dff] p-4 text-white">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-lg font-extrabold tracking-tight">
                            {pillarPipeline.headerTitleLead}{' '}
                            <em className="fl-accent font-normal">{pillarPipeline.headerTitleAccent}</em>
                          </div>
                          <span className="text-[11px] font-medium text-white/80">
                            {pillarPipeline.searchCount}
                          </span>
                        </div>
                        <div className="mt-3 flex items-center justify-between rounded-lg bg-white px-3 py-1.5 text-xs text-[#0f1d6e] shadow-sm">
                          <span className="flex items-center gap-2 font-semibold">
                            <Search className="h-3.5 w-3.5 text-[#1f3fd6]" aria-hidden="true" />
                            <span>{pillarPipeline.searchQuery}</span>
                          </span>
                          <span className="text-[11px] text-[#0f1d6e]/60">
                            {pillarPipeline.searchCount}
                          </span>
                        </div>
                      </div>

                      <div className="p-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                          <span className="font-bold tracking-wider text-[var(--fl-faint)]">
                            {pillarPipeline.bestMatches}
                          </span>
                          <span className="text-[var(--fl-muted)]">{pillarPipeline.dragHint}</span>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          {pillarPipeline.offers.map((offer) => (
                            <div
                              key={offer.title}
                              className={`rounded-xl bg-[#f8faff] p-3 text-left transition-colors dark:bg-white/5 ${
                                offer.active
                                  ? 'ring-2 ring-[#1f3fd6]'
                                  : 'border border-[var(--fl-border)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-extrabold text-[var(--fl-ink)]">
                                  {offer.company}
                                </span>
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                                  {offer.fit}
                                </span>
                              </div>
                              <div className="mt-1 text-xs font-bold text-[var(--fl-ink)]">
                                {offer.title}
                              </div>
                              <div className="mt-2 flex items-center justify-between gap-2">
                                <span
                                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                    offer.active
                                      ? 'bg-[#1f3fd6] text-white'
                                      : 'bg-white text-[var(--fl-ink)] shadow-sm dark:bg-white/10'
                                  }`}
                                >
                                  {offer.file}
                                </span>
                                <span className="text-[10px] font-semibold text-[var(--fl-muted)]">
                                  {offer.status}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Right inspector */}
                    <div className="border-t border-[var(--fl-border)] bg-[#fafbff] p-4 text-xs md:border-l md:border-t-0 dark:bg-[#0f1733]">
                      <div className="rounded-lg bg-[#1f3fd6] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-white">
                        {pillarPipeline.inspectorFile}
                      </div>
                      <p className="mt-2 text-[11px] leading-snug text-[var(--fl-muted)]">
                        {pillarPipeline.inspectorHint}
                      </p>

                      <dl className="mt-3 space-y-1 border-y border-[var(--fl-border)] py-2.5 text-[11px]">
                        {pillarPipeline.inspectorMeta.map((row) => (
                          <div key={row.k} className="flex justify-between gap-2">
                            <dt className="text-[var(--fl-faint)]">{row.k}</dt>
                            <dd className="font-semibold text-[var(--fl-ink)]">{row.v}</dd>
                          </div>
                        ))}
                      </dl>

                      <div className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-[#1f3fd6] px-3 py-2 text-center font-semibold text-white">
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{pillarPipeline.inspectorPrimary}</span>
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                        {pillarPipeline.inspectorActions.map((act, idx) => {
                          const Icon = inspectorIcons[idx] ?? Sparkles;
                          return (
                            <div
                              key={act}
                              className="flex items-center gap-1 rounded-lg border border-[var(--fl-border)] bg-white px-2 py-1.5 text-[10.5px] font-semibold text-[var(--fl-ink)] dark:bg-white/5"
                            >
                              <Icon className="h-3 w-3 text-[#1f3fd6]" aria-hidden="true" />
                              <span>{act}</span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="mt-3.5">
                        <div className="text-[10px] font-bold tracking-wider text-[var(--fl-faint)]">
                          {pillarPipeline.inspectorTextTitle}
                        </div>
                        <ul className="mt-1.5 space-y-1 text-[10.5px] leading-snug text-[var(--fl-muted)]">
                          {pillarPipeline.inspectorTextLines.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </LandingReveal>
          </div>
        </div>
      </section>

      {/* ============================================================
          Pillar 3 — Editor & Harvard PDF (Light)
          ============================================================ */}
      <section aria-labelledby="editor-pillar-title">
        <div className="fl-container">
          <div className="fl-ch4 fl-ch4--last">
            <LandingReveal>
              <p className="fl-eyebrow">{pillarEditor.eyebrow}</p>
              <h2 id="editor-pillar-title">
                {pillarEditor.titleLead} <em className="fl-accent">{pillarEditor.titleAccent}</em>
              </h2>
              <p className="fl-lede">{pillarEditor.description}</p>
            </LandingReveal>

            <LandingReveal className="fl-ch4-art">
              <TrailArcSvg />
              <div className="fl-paper">
                <ul className="fl-keys">
                  {pillarEditor.tiles.map((tile) => (
                    <li key={tile.badge}>
                      <span className="fl-key-badge">{tile.badge}</span>
                      <div>
                        <div className="text-base font-extrabold text-[var(--fl-ink)]">
                          {tile.title}
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-[var(--fl-muted)]">
                          {tile.description}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </LandingReveal>
          </div>
        </div>
      </section>

      {/* ============================================================
          Privacy & Truthfulness Control Split (#privacy)
          ============================================================ */}
      <section id="privacy" aria-labelledby="privacy-title" className="fl-privacy scroll-mt-20">
        <OrigamiCloudSvg
          className="fl-band-cloud-l"
          style={{ top: 'auto', bottom: '40px', left: '-40px' }}
        />
        <OrigamiCloudSvg
          className="fl-band-cloud-r"
          style={{ top: '48px', bottom: 'auto', right: '-30px' }}
        />
        <div className="fl-glide fl-glide0" aria-hidden="true">
          <PaperPlaneSvg />
        </div>

        <div className="fl-privacy-in">
          <LandingReveal>
            <p className="fl-eyebrow">{privacy.eyebrow}</p>
            <h2 id="privacy-title">
              {privacy.titleLead} <em className="fl-accent">{privacy.titleAccent}</em>
            </h2>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-white/90 sm:text-lg">
              {privacy.description}
            </p>
          </LandingReveal>

          <LandingReveal>
            <div className="fl-mac">
              <PrivacyOrbitPlane />

              <div className="fl-mac-pill">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{privacy.pill}</span>
              </div>

              <div className="fl-mac-steps">
                {privacy.steps.map((step, idx) => {
                  const Icon = privacyIcons[idx] ?? ShieldCheck;
                  return (
                    <div key={step.title} className="fl-mac-step">
                      <div className="fl-mac-step-icon">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[var(--fl-ink)]">{step.title}</div>
                        <div className="text-xs text-[var(--fl-muted)]">{step.subtitle}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="fl-mac-boundary">
                <span>{privacy.boundary}</span>
              </div>

              <div className="fl-mac-checks">
                {privacy.checks.map((check) => (
                  <span key={check} className="inline-flex items-center gap-1">
                    <Check className="h-3.5 w-3.5 text-[#1f3fd6]" aria-hidden="true" />
                    <span>{check}</span>
                  </span>
                ))}
              </div>
            </div>
          </LandingReveal>
        </div>
      </section>

      {/* ============================================================
          "And everything else." 8-Card Grid (#features)
          ============================================================ */}
      <section id="features" aria-labelledby="features-title" className="fl-explore scroll-mt-20">
        <FlightArcDecoration side="left" />
        <div className="fl-explore-head">

          <LandingReveal>
            <p className="fl-eyebrow">{explore.eyebrow}</p>
            <h2 id="features-title">
              {explore.titleLead} <em className="fl-accent">{explore.titleAccent}</em>
            </h2>
            <p className="fl-lede">{explore.description}</p>
          </LandingReveal>
        </div>

        <div className="fl-container">
          <div className="sk-grid">
            {explore.cards.map((card) => {
              const Icon = featureIcons[card.id as keyof typeof featureIcons] ?? Sparkles;
              const description = landingLimitText(card.description, limits);
              const isHash = card.href.startsWith('#');
              const CardWrapper = isHash ? 'a' : Link;

              return (
                <CardWrapper key={card.id} href={card.href} className="sk-card">
                  <div className="sk-card-art">
                    <OrigamiCloudSvg className="sk-card-cloud" />
                    <div className="sk-card-shot">
                      <MiniFeaturePreview id={card.id} previews={explore.previews} />
                    </div>
                  </div>
                  <div className="sk-card-body">
                    <div className="sk-card-icon">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <h3>{card.title}</h3>
                    <p>{description}</p>
                    <span className="sk-card-more">
                      <span>{card.action}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </CardWrapper>
              );
            })}
          </div>

          <div className="fl-explore-foot">
            <LandingCtaLink href={ctaHref} className="fl-btn fl-btn-dark">
              <span>{explore.cta}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LandingCtaLink>
            <p className="fl-explore-note">{explore.note}</p>
          </div>
        </div>
      </section>
    </>
  );
}
