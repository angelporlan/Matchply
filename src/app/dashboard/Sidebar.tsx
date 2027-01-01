'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, Building2, Users, ChevronDown, Briefcase, FileText, Menu, Search, Target, UserPlus, X } from 'lucide-react';
import ThemeToggle from '@/components/ui/ThemeToggle';
import LanguageToggle from '@/components/ui/LanguageToggle';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import Logo from '@/components/ui/Logo';
import UserMenu from '@/components/account/UserMenu';
import NavigationLink from '@/components/navigation/NavigationLink';
import { useNavigationPending } from '@/components/navigation/NavigationPendingProvider';
import SidebarLimits from '@/components/subscription/SidebarLimits';

interface SidebarProps {
  user: {
    name?: string | null;
    email?: string | null;
    image?: string | null;
    role?: string | null;
  };
  isPremium: boolean;
  isGuest?: boolean;
  supportMode?: boolean;
}

type SidebarChildItem = {
  name: string;
  href: string;
  isActive: (pathname: string) => boolean;
  icon: typeof Building2;
};

type SidebarMenuItem = {
  name: string;
  href: string;
  icon: any;
  children?: SidebarChildItem[];
};

function isApplicationsListPath(pathname: string) {
  return pathname === '/dashboard/applications' || pathname.startsWith('/dashboard/applications/offer');
}

function isCompaniesPath(pathname: string) {
  return pathname.startsWith('/dashboard/applications/companies');
}

export default function Sidebar({ user, isPremium, isGuest = false, supportMode = false }: SidebarProps) {
  const pathname = usePathname();
  const { pendingHref } = useNavigationPending();
  const [isOpen, setIsOpen] = useState(false);
  const mobileDialog = useRef<HTMLDialogElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const closeTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = mobileDialog.current;
    if (!isOpen || !dialog) return;
    const trigger = menuTrigger.current;
    const desktop = window.matchMedia('(min-width: 768px)');
    if (desktop.matches) { setIsOpen(false); return; }
    const onResize = () => { if (desktop.matches) setIsOpen(false); };
    desktop.addEventListener('change', onResize);
    dialog.showModal();
    closeTrigger.current?.focus({ preventScroll: true });
    return () => {
      desktop.removeEventListener('change', onResize);
      dialog.close();
      if (!desktop.matches) trigger?.focus({ preventScroll: true });
    };
  }, [isOpen]);
  const [applicationsOpen, setApplicationsOpen] = useState(
    pathname.startsWith('/dashboard/applications'),
  );
  const { t, language } = useLanguage();

  const menuItems: SidebarMenuItem[] = [
    {
      name: t('sidebar.menu.cvs'),
      href: '/dashboard',
      icon: FileText,
    },
    ...(supportMode ? [] : [{
      name: language === 'es' ? 'Para ti' : 'For you',
      href: '/dashboard/for-you',
      icon: Target,
    }, {
      name: language === 'es' ? 'Buscar ofertas' : 'Find jobs',
      href: '/dashboard/discover',
      icon: Search,
    }]),
    {
      name: t('sidebar.menu.applications'),
      href: '/dashboard/applications',
      icon: Briefcase,
      children: [
        {
          name: t('sidebar.menu.companies'),
          href: '/dashboard/applications/companies',
          isActive: isCompaniesPath,
          icon: Building2,
        },
        { name: language === 'es' ? 'Personas' : 'People', href: '/dashboard/applications/people', icon: Users, isActive: (path: string) => path.startsWith('/dashboard/applications/people') },
        { name: language === 'es' ? 'Resultados' : 'Outcomes', href: '/dashboard/applications/insights', icon: BarChart3, isActive: path => path.startsWith('/dashboard/applications/insights') },
      ],
    },
  ];

  const menuLabel = language === 'es' ? 'Menú de navegación' : 'Navigation menu';

  const isActive = (href: string) => {
    if (href === '/dashboard') {
      return pathname === '/dashboard';
    }
    if (href === '/dashboard/applications') {
      return isApplicationsListPath(pathname);
    }
    return pathname.startsWith(href);
  };

  const navigation = (
    <>
        <div className="space-y-8">
          {/* Logo & ThemeToggle at original position */}
          <div className="flex items-center justify-between">
            <Link href="/" className="hover:opacity-90 transition-opacity">
              <Logo />
            </Link>
            {isOpen ? (
              <button ref={closeTrigger} type="button" onClick={() => setIsOpen(false)}
                aria-label={t('common.close')} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-subtle text-text">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : <ThemeToggle />}
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const childActive = Boolean(item.children?.some((child) => child.isActive(pathname)));
              const active = isActive(item.href);
              if (!item.children) {
                const pending = pendingHref === item.href;
                return (
                  <NavigationLink
                    key={item.name}
                    href={item.href}
                    isCurrent={active}
                    onClick={() => setIsOpen(false)}
                    className={`flex items-center gap-3 px-4 py-3 rounded-[8px] text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-surface-muted text-text shadow-sm'
                        : pending
                        ? 'bg-surface-muted/70 text-text'
                        : 'text-text-muted hover:text-text hover:bg-surface-muted'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 stroke-[1.75] ${
                        active || pending ? 'text-text' : 'text-text-muted'
                      }`}
                    />
                    <span>{item.name}</span>
                    {pending && !active && (
                      <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-text-muted">
                        {t('sidebar.nav.pending')}
                      </span>
                    )}
                  </NavigationLink>
                );
              }

              return (
                <div key={item.name} className="space-y-1">
                  <div
                    className={`flex items-center rounded-[8px] text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-surface-muted text-text shadow-sm'
                        : childActive
                        ? 'text-text hover:bg-surface-muted'
                        : 'text-text-muted hover:text-text hover:bg-surface-muted'
                    }`}
                  >
                    <NavigationLink
                      href={item.href}
                      isCurrent={active}
                      onClick={() => setIsOpen(false)}
                      className="flex flex-1 items-center gap-3 px-4 py-3 min-w-0"
                    >
                      <Icon
                        className={`w-4 h-4 stroke-[1.75] ${
                          active || childActive ? 'text-text' : 'text-text-muted'
                        }`}
                      />
                      <span className="truncate">{item.name}</span>
                      {pendingHref === item.href && !active && (
                        <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-text-muted">
                          {t('sidebar.nav.pending')}
                        </span>
                      )}
                    </NavigationLink>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setApplicationsOpen((open) => !open);
                      }}
                      aria-expanded={applicationsOpen}
                      aria-label={t('sidebar.menu.toggleApplications')}
                      className="shrink-0 mr-1 p-1.5 rounded-[8px] text-text-muted hover:bg-surface-muted hover:text-text transition-colors"
                    >
                      <ChevronDown
                        className={`w-4 h-4 stroke-[1.75] transition-transform ${applicationsOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>
                  {applicationsOpen && (
                    <div className="ml-4 pl-3 border-l border-subtle space-y-1">
                      {item.children.map((child) => {
                        const childIsActive = child.isActive(pathname);
                        const ChildIcon = child.icon;
                        return (
                          <NavigationLink
                            key={child.href}
                            href={child.href}
                            isCurrent={childIsActive}
                            onClick={() => setIsOpen(false)}
                            className={`flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-sm font-semibold transition-colors ${
                              childIsActive
                                ? 'bg-surface-muted text-text'
                                : pendingHref === child.href
                                ? 'bg-surface-muted/70 text-text'
                                : 'text-text-muted hover:text-text hover:bg-surface-muted'
                            }`}
                          >
                            <ChildIcon className="w-3.5 h-3.5 stroke-[1.75]" />
                            <span>{child.name}</span>
                            {pendingHref === child.href && !childIsActive && (
                              <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-text-muted">
                                {t('sidebar.nav.pending')}
                              </span>
                            )}
                          </NavigationLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* User profile & limits */}
        <div className="pt-4 border-t border-subtle space-y-3 mt-auto shrink-0">
          {/* Sleek Limits Accordion */}
          <SidebarLimits />

          {isGuest ? (
            <>
              {/* Guest profile */}
              <div className="flex items-center justify-between px-1">
                <div className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-text truncate font-display">
                    {language === 'es' ? 'Invitado' : 'Guest'}
                  </span>
                  <span className="block text-[11px] text-text-muted truncate">
                    {language === 'es' ? 'Prueba sin registro' : 'Trial without signup'}
                  </span>
                </div>
                <LanguageToggle compact />
              </div>

              <div className="space-y-2 font-display">
                <Link
                  href="/register"
                  className="flex items-center justify-center gap-2 w-full bg-action hover:bg-action-hover text-on-action font-bold py-2.5 px-4 rounded-[8px] text-xs transition-all shadow-sm"
                >
                  <UserPlus className="w-3.5 h-3.5 stroke-[1.75]" />
                  <span>{language === 'es' ? 'Guardar mi CV' : 'Save my CV'}</span>
                </Link>
                <Link
                  href="/login"
                  className="flex items-center justify-center gap-2 w-full bg-surface-muted/30 text-text-muted dark:text-slate-300 border border-subtle font-bold py-2.5 px-4 rounded-[8px] text-xs transition-all shadow-sm"
                >
                  {language === 'es' ? 'Ya tengo cuenta' : 'I have an account'}
                </Link>
              </div>
            </>
          ) : (
            <UserMenu user={user} isPremium={isPremium} supportMode={supportMode} />
          )}
        </div>
    </>
  );

  return (
    <>
      {/* Mobile Header */}
      <div className="md:hidden flex items-center justify-between h-16 px-4 bg-canvas border-b border-subtle w-full sticky top-0 z-40 transition-colors duration-300">
        <Link href="/dashboard" className="hover:opacity-90 transition-opacity">
          <Logo iconSize="sm" textSize="sm" />
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            ref={menuTrigger}
            type="button"
            onClick={() => setIsOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            aria-controls={isOpen ? 'workspace-mobile-menu' : undefined}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-subtle text-text-muted dark:text-slate-300"
            aria-label={menuLabel}
          >
            <Menu className="h-5 w-5 stroke-[1.75]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isOpen ? (
        <dialog
          ref={mobileDialog}
          id="workspace-mobile-menu"
          aria-label={menuLabel}
          onCancel={event => { event.preventDefault(); setIsOpen(false); }}
          onClick={event => {
            if (event.target === event.currentTarget) { setIsOpen(false); return; }
            const link = (event.target as Element).closest('a[href]');
            if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !link.hasAttribute('target')) {
              setIsOpen(false);
            }
          }}
          className="workspace-dialog fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-64 max-w-full border-0 border-r border-subtle bg-canvas p-0 text-text backdrop:bg-black/60"
        >
          <div className="flex min-h-full flex-col justify-between gap-6 p-4">
            {navigation}
          </div>
        </dialog>
      ) : (
        <aside className="sticky top-0 z-50 hidden h-dvh w-64 shrink-0 flex-col justify-between gap-6 border-r border-subtle bg-canvas p-6 md:flex">
          {navigation}
        </aside>
      )}
    </>
  );
}
