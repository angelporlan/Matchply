'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Menu, X } from 'lucide-react';
import Logo from '@/components/ui/Logo';
import ThemeToggle from '@/components/ui/ThemeToggle';
import LanguageToggle from '@/components/ui/LanguageToggle';
import LandingCtaLink from '@/components/landing/LandingCtaLink';
import type { LandingContent } from '@/lib/landing-content';

export default function LandingHeader({
  isLoggedIn,
  copy,
  ctaHref,
  ctaLabel,
}: {
  isLoggedIn: boolean;
  copy: LandingContent['nav'];
  ctaHref: string;
  ctaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);

  const accountHref = isLoggedIn ? '/dashboard' : '/login';
  const accountLabel = isLoggedIn ? copy.workspace : copy.login;

  useEffect(() => {
    const syncScroll = () => {
      setSolid(window.scrollY > 36);
    };
    syncScroll();
    window.addEventListener('scroll', syncScroll, { passive: true });
    return () => window.removeEventListener('scroll', syncScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    firstLinkRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const closeOutside = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const wideViewport = window.matchMedia('(min-width: 861px)');
    const closeWhenWide = () => {
      if (wideViewport.matches) setOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOutside);
    wideViewport.addEventListener('change', closeWhenWide);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOutside);
      wideViewport.removeEventListener('change', closeWhenWide);
    };
  }, [open]);

  const links = [
    { href: '#features', text: copy.features },
    { href: '#how-it-works', text: copy.how },
    { href: '#pricing', text: copy.pricing },
    { href: '#faq', text: copy.faq },
    { href: '/blog', text: copy.blog },
  ];

  const useLightLogo = !solid && !open;

  return (
    <>
      {open && (
        <div
          className="sk-mobile-scrim"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      )}

      <header ref={headerRef} className={`sk-nav ${solid || open ? 'is-solid' : ''}`}>
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-white px-4 py-3 text-[#0f1d6e] focus:not-sr-only focus:absolute focus:left-4 focus:top-2"
      >
        {copy.skip}
      </a>

      <div className="sk-nav-in">
        <Link href="/" aria-label={copy.home} className="sk-brand">
          <Logo iconSize="sm" textSize="md" tone={useLightLogo ? 'light' : 'default'} />
        </Link>

        <nav aria-label={copy.label} className="sk-links">
          {links.map((link) => (
            <a key={link.href} href={link.href}>
              {link.text}
            </a>
          ))}
        </nav>

        <div className="sk-nav-actions">
          <div className="sk-utility-bar sk-utility-desktop">
            <LanguageToggle compact />
            <ThemeToggle />
          </div>

          <Link href={accountHref} className="sk-account-link">
            {accountLabel}
          </Link>

          <LandingCtaLink href={ctaHref} className="sk-cta">
            <span>{ctaLabel}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </LandingCtaLink>

          <button
            ref={toggleRef}
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-label={open ? copy.close : copy.menu}
            aria-expanded={open}
            aria-controls="landing-mobile-navigation"
            className="sk-mobile-toggle"
          >
            {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div id="landing-mobile-navigation" hidden={!open} className="sk-mobile-drawer">
        <nav aria-label={copy.label} className="flex flex-col gap-1">
          {links.map((link, index) => (
            <a
              ref={index === 0 ? firstLinkRef : undefined}
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center rounded-lg px-3 text-base font-semibold hover:bg-[#eef2ff] dark:hover:bg-white/10"
            >
              {link.text}
            </a>
          ))}
          <Link
            href={accountHref}
            onClick={() => setOpen(false)}
            className="mt-2 flex min-h-11 items-center border-t border-[var(--fl-border)] px-3 pt-3 font-semibold"
          >
            {accountLabel}
          </Link>
        </nav>
        <div className="mt-4 flex items-center gap-3 px-3">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
    </>
  );
}
