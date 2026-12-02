"use client";

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Mail, Lock, User, AlertCircle, CheckCircle2 } from 'lucide-react';
import { signIn } from 'next-auth/react';
import { registerUser } from '../actions';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import Logo from '@/components/ui/Logo';
import { Button } from '@/components/ui/Button';
import OnboardingStage from '@/components/landing/OnboardingStage';
import GoogleContinueButton from '@/components/auth/GoogleContinueButton';
import { buildClaimPath, getAuthIntent } from '@/lib/auth-intent';
import { trackUmamiConversion } from '@/components/analytics/UmamiTracker';

export default function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useLanguage();
  const intent = getAuthIntent(searchParams);
  const claimPath = buildClaimPath(intent);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    setError(null);
    try {
      await signIn('google', { callbackUrl: claimPath });
    } catch (err) {
      setError('unexpected');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(false);

    try {
      const formData = new FormData();
      formData.append('name', name);
      formData.append('email', email);
      formData.append('password', password);

      const res = await registerUser(null, formData);

      if (res.error) {
        setError(res.error);
      } else {
        setSuccess(true);
        trackUmamiConversion('signup_completed');
        const loginRes = await signIn('credentials', {
          email,
          password,
          redirect: false,
        });

        if (loginRes?.error) {
          setTimeout(() => {
            router.push(`/login?callbackUrl=${encodeURIComponent(claimPath)}`);
          }, 1200);
          return;
        }

        router.push(claimPath);
      }
    } catch (err) {
      setError('unexpected');
    } finally {
      setLoading(false);
    }
  };

  const getErrorMessage = () => {
    if (!error) return null;
    if (error === 'unexpected') {
      return t('auth.register.errorUnexpected');
    }
    return error;
  };

  return (
    <OnboardingStage maxWidth="md">
      <div className="fl-onboarding-card p-7 sm:p-8 transition-colors duration-300">
        <div className="text-center mb-7">
          <Link href="/" className="inline-block mb-4 rounded-lg hover:opacity-90 transition-opacity">
            <Logo />
          </Link>
          <h1 className="text-2xl sm:text-[1.65rem] font-bold text-text tracking-tight font-display">
            {t('auth.register.title')}
          </h1>
          <p className="text-text-muted text-sm mt-1.5 font-sans">
            {t('auth.register.subtitle')}
          </p>
        </div>

        {error && (
          <div role="alert" className="bg-danger-surface border border-danger-text/30 text-danger-text text-xs sm:text-sm p-3.5 rounded-lg mb-6 flex items-start gap-2.5 font-sans">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{getErrorMessage()}</span>
          </div>
        )}

        {success && (
          <div role="status" className="bg-success-surface border border-action/40 text-success-text text-xs sm:text-sm p-3.5 rounded-lg mb-6 flex items-start gap-2.5 font-sans">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t('auth.register.successCreated')}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-name" className="block text-text text-sm font-medium mb-1.5 font-sans">
              {t('auth.register.fullNameLabel')}
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-3.5 w-4 h-4 text-text-muted pointer-events-none" strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('auth.register.fullNamePlaceholder')}
                className="w-full min-h-11 bg-canvas border border-control rounded-lg py-2.5 pl-10 pr-4 text-base sm:text-sm text-text placeholder-text-muted focus:outline-none focus:border-[#1f3fd6] dark:focus:border-[#4f72ff] focus:ring-2 focus:ring-[#1f3fd6]/20 dark:focus:ring-[#4f72ff]/25 transition-all font-sans"
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-email" className="block text-text text-sm font-medium mb-1.5 font-sans">
              {t('auth.register.emailLabel')}
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-3.5 w-4 h-4 text-text-muted pointer-events-none" strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auth.register.emailPlaceholder')}
                className="w-full min-h-11 bg-canvas border border-control rounded-lg py-2.5 pl-10 pr-4 text-base sm:text-sm text-text placeholder-text-muted focus:outline-none focus:border-[#1f3fd6] dark:focus:border-[#4f72ff] focus:ring-2 focus:ring-[#1f3fd6]/20 dark:focus:ring-[#4f72ff]/25 transition-all font-sans"
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-password" className="block text-text text-sm font-medium mb-1.5 font-sans">
              {t('auth.register.passwordLabel')}
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-3.5 w-4 h-4 text-text-muted pointer-events-none" strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.register.passwordPlaceholder')}
                className="w-full min-h-11 bg-canvas border border-control rounded-lg py-2.5 pl-10 pr-4 text-base sm:text-sm text-text placeholder-text-muted focus:outline-none focus:border-[#1f3fd6] dark:focus:border-[#4f72ff] focus:ring-2 focus:ring-[#1f3fd6]/20 dark:focus:ring-[#4f72ff]/25 transition-all font-sans"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading || success || googleLoading}
            loading={loading}
            className="w-full"
          >
            {t('auth.register.submitButton')}
          </Button>
        </form>

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <span className="w-full border-t border-subtle" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-[var(--fl-card)] px-3 text-text-muted font-medium font-sans">{t('auth.login.orContinueWith')}</span>
          </div>
        </div>

        <GoogleContinueButton
          label={t('auth.register.googleButton')}
          loading={googleLoading}
          disabled={loading || success || googleLoading}
          onClick={handleGoogleLogin}
        />

        <p className="text-center text-xs text-text-muted mt-7 font-sans">
          {t('auth.register.alreadyHaveAccount')}{' '}
          <Link href="/login" className="text-ai-action font-semibold hover:underline">
            {t('auth.register.logInHere')}
          </Link>
        </p>
      </div>
    </OnboardingStage>
  );
}
