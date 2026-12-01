'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Plane } from 'lucide-react';
import Logo from '@/components/ui/Logo';
import LandingCtaLink from '@/components/landing/LandingCtaLink';
import type { LandingContent } from '@/lib/landing-content';

type SkyOffer = {
  x: number;
  y: number;
  vx: number;
  label: string;
  caught: boolean;
};

type SkyCloud = {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
};

const BEST_STORAGE_KEY = 'matchply-sky-best';

function drawPaperPlane(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(0.36, 0.36);

  ctx.beginPath();
  ctx.moveTo(-58, 0);
  ctx.lineTo(58, -22);
  ctx.lineTo(-20, 8);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-20, 8);
  ctx.lineTo(58, -22);
  ctx.lineTo(-2, 28);
  ctx.closePath();
  ctx.fillStyle = '#d6defb';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-20, 8);
  ctx.lineTo(-2, 28);
  ctx.lineTo(-14, 12);
  ctx.closePath();
  ctx.fillStyle = '#a9b7f0';
  ctx.fill();

  ctx.restore();
}

function drawOrigamiCloud(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(w * 0.25, h * 0.35);
  ctx.lineTo(w * 0.52, 0);
  ctx.lineTo(w * 0.78, h * 0.3);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function LandingSkyFooter({
  copy,
  navCopy,
  footerLinksCopy,
  ctaHref,
  ctaLabel,
}: {
  copy: LandingContent['footerGame'];
  navCopy: LandingContent['nav'];
  footerLinksCopy: { privacy: string; terms: string; cookies: string; support: string };
  ctaHref: string;
  ctaLabel: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [caughtNames, setCaughtNames] = useState<string[]>([]);

  const stateRef = useRef({
    playing: false,
    score: 0,
    best: 0,
    planeY: 280,
    vy: 0,
    frame: 0,
    offers: [] as SkyOffer[],
    clouds: [] as SkyCloud[],
  });

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(BEST_STORAGE_KEY) || '0');
      if (Number.isFinite(saved) && saved > 0) {
        stateRef.current.best = saved;
        setBest(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const flap = useCallback(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      const next = stateRef.current.score + 1;
      stateRef.current.score = next;
      const nextBest = Math.max(stateRef.current.best, next);
      stateRef.current.best = nextBest;
      setScore(next);
      setBest(nextBest);
      const label = copy.offersPool[(next - 1) % copy.offersPool.length];
      setCaughtNames((prev) => [label, ...prev].slice(0, 6));
      try {
        window.localStorage.setItem(BEST_STORAGE_KEY, String(nextBest));
      } catch {}
      return;
    }

    if (!stateRef.current.playing) {
      stateRef.current.playing = true;
      stateRef.current.score = 0;
      stateRef.current.planeY = 260;
      stateRef.current.vy = -5.4;
      stateRef.current.offers = [];
      stateRef.current.clouds = [];
      setScore(0);
      setCaughtNames([]);
      setPlaying(true);
    } else {
      stateRef.current.vy = -5.6;
    }
  }, [copy.offersPool]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    if (prefersReduced) {
      drawPaperPlane(ctx, 110, 320, -0.1);
      drawOrigamiCloud(ctx, stage.clientWidth * 0.16, 220, 120, 40);
      drawOrigamiCloud(ctx, stage.clientWidth * 0.78, 340, 140, 44);
      return () => window.removeEventListener('resize', resize);
    }

    let rafId = 0;
    const tick = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const s = stateRef.current;

      ctx.clearRect(0, 0, w, h);

      const planeX = Math.min(160, Math.max(76, w * 0.14));

      if (!s.playing) {
        s.frame += 1;
        const idleY = h * 0.62 + Math.sin(s.frame * 0.03) * 10;
        drawOrigamiCloud(ctx, w * 0.14, h * 0.42, 130, 42);
        drawOrigamiCloud(ctx, w * 0.82, h * 0.72, 140, 46);
        drawPaperPlane(ctx, planeX, idleY, -0.12 + Math.sin(s.frame * 0.03) * 0.04);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      s.frame += 1;
      s.vy += 0.23;
      s.planeY += s.vy;

      if (s.planeY < 52) {
        s.planeY = 52;
        s.vy = 0;
      }
      if (s.planeY > h - 42) {
        s.playing = false;
        setPlaying(false);
      }

      if (s.frame % 95 === 0) {
        const label = copy.offersPool[Math.floor(s.frame / 95) % copy.offersPool.length];
        s.offers.push({
          x: w + 80,
          y: 95 + Math.random() * Math.max(120, h - 220),
          vx: 2.8 + Math.min(1.6, s.score * 0.12),
          label,
          caught: false,
        });
      }

      if (s.frame % 135 === 30) {
        s.clouds.push({
          x: w + 100,
          y: 80 + Math.random() * Math.max(120, h - 190),
          w: 96 + Math.random() * 44,
          h: 34,
          vx: 3.1 + Math.min(1.8, s.score * 0.12),
        });
      }

      for (const cloud of s.clouds) {
        cloud.x -= cloud.vx;
        drawOrigamiCloud(ctx, cloud.x, cloud.y, cloud.w, cloud.h);
        const hitX = planeX + 16 > cloud.x + 12 && planeX - 16 < cloud.x + cloud.w - 12;
        const hitY = s.planeY + 10 > cloud.y + 8 && s.planeY - 10 < cloud.y + cloud.h - 4;
        if (hitX && hitY) {
          s.playing = false;
          setPlaying(false);
        }
      }

      for (const offer of s.offers) {
        if (offer.caught) continue;
        offer.x -= offer.vx;

        ctx.save();
        ctx.font = '600 12px var(--font-mono), ui-monospace, monospace';
        const pillW = Math.max(96, ctx.measureText(offer.label).width + 22);
        const pillH = 28;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(offer.x - pillW / 2, offer.y - pillH / 2, pillW, pillH, 999);
        } else {
          ctx.rect(offer.x - pillW / 2, offer.y - pillH / 2, pillW, pillH);
        }
        ctx.fill();
        ctx.fillStyle = '#1f3fd6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(offer.label, offer.x, offer.y + 0.5);
        ctx.restore();

        if (Math.abs(planeX - offer.x) < pillW * 0.55 && Math.abs(s.planeY - offer.y) < 26) {
          offer.caught = true;
          s.score += 1;
          setScore(s.score);
          setCaughtNames((prev) => [offer.label, ...prev].slice(0, 6));
          if (s.score > s.best) {
            s.best = s.score;
            setBest(s.best);
            try {
              window.localStorage.setItem(BEST_STORAGE_KEY, String(s.best));
            } catch {}
          }
        }
      }

      s.offers = s.offers.filter((o) => !o.caught && o.x > -140);
      s.clouds = s.clouds.filter((c) => c.x > -200);

      const angle = Math.max(-0.45, Math.min(0.45, s.vy * 0.06));
      drawPaperPlane(ctx, planeX, s.planeY, angle);

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [copy.offersPool]);

  const currentYear = new Date().getFullYear();

  return (
    <footer className="fl-playfoot">
      <div
        ref={stageRef}
        className={`pg ${playing ? 'is-play' : 'is-ready'}`}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          flap();
        }}
      >
        <canvas ref={canvasRef} className="pg-canvas" aria-hidden="true" />

        <div className="pg-hud">
          <button
            type="button"
            className="pg-hint"
            onClick={(e) => {
              e.stopPropagation();
              flap();
            }}
          >
            <Plane className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{playing ? copy.hintPlay : copy.hintIdle}</span>
          </button>

          <div className="pg-score">
            {copy.scoreLabel} <strong>{score}</strong> · {copy.bestLabel} <strong>{best}</strong>
          </div>
        </div>

        <div className="fl-playfoot-cta">
          <h2>
            {copy.titleLead} <em className="fl-accent">{copy.titleAccent}</em>
          </h2>
          <div className="fl-hero-actions">
            <LandingCtaLink href={ctaHref} className="fl-btn fl-btn-white">
              <span>{ctaLabel}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </LandingCtaLink>
            <a href="#pricing" className="fl-btn fl-btn-glass">
              {copy.secondaryCta}
            </a>
          </div>
        </div>

        <ul className="pg-names" aria-live="polite">
          {caughtNames.map((name, idx) => (
            <li key={`${name}-${idx}`}>{name}</li>
          ))}
        </ul>
      </div>

      <div className="fl-playfoot-bar">
        <div className="fl-playfoot-bar-in">
          <div>
            <Logo iconSize="sm" textSize="md" tone="light" />
            <p className="mt-2 text-xs text-white/80">
              <a href="mailto:matchplyapp@gmail.com" className="hover:underline">
                matchplyapp@gmail.com
              </a>
            </p>
          </div>

          <nav aria-label={footerLinksCopy.support} className="fl-foot-links">
            <Link href="/try">{copy.primaryCta}</Link>
            <a href="#features">{navCopy.features}</a>
            <a href="#how-it-works">{navCopy.how}</a>
            <a href="#pricing">{navCopy.pricing}</a>
            <a href="#faq">{navCopy.faq}</a>
            <Link href="/blog">{navCopy.blog}</Link>
            <Link href="/privacy">{footerLinksCopy.privacy}</Link>
            <Link href="/terms">{footerLinksCopy.terms}</Link>
            <Link href="/cookies">{footerLinksCopy.cookies}</Link>
            <a href="mailto:matchplyapp@gmail.com">{copy.supportLabel}</a>
          </nav>

          <p className="text-xs text-white/80">
            © {currentYear} Matchply · {copy.rights}
          </p>
        </div>
      </div>
    </footer>
  );
}
