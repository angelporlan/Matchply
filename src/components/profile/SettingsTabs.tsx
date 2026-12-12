'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { SlidersHorizontal, Terminal, UserCircle } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { replaceUrlQuery } from '@/lib/client-url';
import { loadSettingsTabAction } from '@/app/dashboard/settings-actions';
import dynamic from 'next/dynamic';
import { ProfileTabsSkeleton } from '@/components/skeletons';

const CareerProfileForm = dynamic(() => import('@/components/profile/CareerProfileForm'), {
  ssr: false,
  loading: () => <ProfileTabsSkeleton />,
});
const AccountSettings = dynamic(() => import('@/components/profile/AccountSettings'));
const IntegrationsPanel = dynamic(() => import('@/components/subscription/IntegrationsPanel'));
import type {
  AccountSettingsPayload,
  IntegrationsSettingsPayload,
  ProfileSettingsPayload,
  SettingsTabPayload,
} from '@/lib/settings-data';

export type SettingsTab = 'profile' | 'integrations' | 'account';

const VALID_TABS: SettingsTab[] = ['profile', 'integrations', 'account'];

interface SettingsTabsProps {
  defaultTab?: SettingsTab;
  hideSensitiveTabs?: boolean;
  initialProfile?: ProfileSettingsPayload | null;
  initialIntegrations?: IntegrationsSettingsPayload | null;
  initialAccount?: AccountSettingsPayload | null;
}

export default function SettingsTabs({
  defaultTab = 'profile',
  hideSensitiveTabs = false,
  initialProfile = null,
  initialIntegrations = null,
  initialAccount = null,
}: SettingsTabsProps) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const readTab = (value: string | null): SettingsTab | null =>
    value && (VALID_TABS as string[]).includes(value) ? (value as SettingsTab) : null;

  const [activeTab, setActiveTab] = useState<SettingsTab>(readTab(searchParams.get('tab')) || defaultTab);
  const [profile, setProfile] = useState<ProfileSettingsPayload | null>(initialProfile);
  const [integrations, setIntegrations] = useState<IntegrationsSettingsPayload | null>(initialIntegrations);
  const [account, setAccount] = useState<AccountSettingsPayload | null>(initialAccount);
  const [loadingTabs, setLoadingTabs] = useState<Partial<Record<SettingsTab, boolean>>>({});
  const [failedTabs, setFailedTabs] = useState<Partial<Record<SettingsTab, boolean>>>({});
  const pendingTabs = useRef(new Set<SettingsTab>());

  // Keep the lazily loaded account tab current after a profile photo/name save.
  useEffect(() => { if (initialAccount) setAccount(initialAccount); }, [initialAccount]);

  useEffect(() => {
    const fromUrl = readTab(searchParams.get('tab'));
    if (fromUrl && fromUrl !== activeTab) {
      setActiveTab(fromUrl);
      void ensureTab(fromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const applyPayload = (payload: SettingsTabPayload) => {
    if (payload.tab === 'profile') setProfile(payload);
    if (payload.tab === 'integrations') setIntegrations(payload);
    if (payload.tab === 'account') setAccount(payload);
  };

  const cached = (tab: SettingsTab) => {
    if (tab === 'profile') return profile;
    if (tab === 'integrations') return integrations;
    return account;
  };

  const ensureTab = async (tab: SettingsTab) => {
    if (cached(tab) || pendingTabs.current.has(tab)) return;
    pendingTabs.current.add(tab);
    setLoadingTabs(current => ({ ...current, [tab]: true }));
    try {
      const result = await loadSettingsTabAction(tab);
      if ('error' in result) throw new Error('SETTINGS_TAB_UNAVAILABLE');
      applyPayload(result.data);
      setFailedTabs(current => ({ ...current, [tab]: false }));
    } catch {
      setFailedTabs(current => ({ ...current, [tab]: true }));
    } finally {
      pendingTabs.current.delete(tab);
      setLoadingTabs(current => ({ ...current, [tab]: false }));
    }
  };

  const tabFallback = (tab: SettingsTab) => {
    if (activeTab !== tab) return null;
    if (failedTabs[tab]) return (
      <div className="rounded-xl border border-subtle bg-surface p-4 text-sm">
        <p role={loadingTabs[tab] ? 'status' : 'alert'}>{t(loadingTabs[tab] ? 'settings.loadingTab' : 'settings.loadError')}</p>
        <button type="button" className="btn-raised btn-raised--secondary mt-3"
          aria-disabled={loadingTabs[tab] || undefined} onClick={() => void ensureTab(tab)}>{t('settings.retryTab')}</button>
      </div>
    );
    if (!loadingTabs[tab]) return null;
    return tab === 'profile' ? <ProfileTabsSkeleton /> : <p role="status" className="text-sm text-text-muted">{t('settings.loadingTab')}</p>;
  };

  const selectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    replaceUrlQuery(pathname, params);
    void ensureTab(tab);
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'profile',
      label: t('settings.tabs.profile'),
      icon: <SlidersHorizontal className="w-4 h-4 stroke-[1.75]" />,
    },
    ...(!hideSensitiveTabs ? [
      {
        id: 'integrations' as const,
        label: t('settings.tabs.integrations'),
        icon: <Terminal className="w-4 h-4 stroke-[1.75]" />,
      },
      {
        id: 'account' as const,
        label: t('settings.tabs.account'),
        icon: <UserCircle className="w-4 h-4 stroke-[1.75]" />,
      },
    ] : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex border-b border-subtle pb-px gap-1 overflow-x-auto scrollbar-none" role="tablist">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              id={`settings-tab-${tab.id}`}
              aria-selected={active}
              aria-controls={`settings-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onKeyDown={event => {
                const index = tabs.findIndex(item => item.id === tab.id);
                let next: number;
                switch (event.key) {
                  case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
                  case 'ArrowRight': next = (index + 1) % tabs.length; break;
                  case 'Home': next = 0; break;
                  case 'End': next = tabs.length - 1; break;
                  default: return;
                }
                event.preventDefault();
                const target = tabs[next].id;
                selectTab(target);
                document.getElementById(`settings-tab-${target}`)?.focus();
              }}
              role="tab"
              className={`flex items-center gap-2 px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 whitespace-nowrap font-display ${
                active
                  ? 'border-text dark:border-white text-text'
                  : 'border-transparent text-text-muted hover:text-text dark:hover:text-white'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          );
        })}
      </div>

      <div>
        <section role="tabpanel" id="settings-panel-profile" aria-labelledby="settings-tab-profile" hidden={activeTab !== 'profile'}>
          {profile ? (
            <CareerProfileForm
              initialProfile={profile.careerProfile as any}
              userCvs={profile.userCvs}
              baseCvContent={profile.baseCvContent}
            />
          ) : tabFallback('profile')}
        </section>
        {!hideSensitiveTabs && (
          <>
            <section role="tabpanel" id="settings-panel-integrations" aria-labelledby="settings-tab-integrations" hidden={activeTab !== 'integrations'}>
              {integrations ? (
                <IntegrationsPanel
                  isPremium={integrations.isPremium}
                  initialInstallations={integrations.installations}
                  initialQuota={integrations.quota}
                  initialApiTokens={integrations.apiTokens}
                />
              ) : tabFallback('integrations')}
            </section>
            <section role="tabpanel" id="settings-panel-account" aria-labelledby="settings-tab-account" hidden={activeTab !== 'account'}>
              {account ? (
                <AccountSettings
                  user={account.user}
                  isPremium={account.isPremium}
                  memberSince={account.memberSince}
                />
              ) : tabFallback('account')}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
