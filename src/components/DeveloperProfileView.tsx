import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Copyright,
  ExternalLink,
  FlaskConical,
  Mail,
  Send,
  UserRound,
} from 'lucide-react';
import {
  DEVELOPER_PROFILE,
  copyTextSafely,
  detectRuntimeEnvironment,
  formatAppVersion,
  getAppVersion,
} from '../core/config/developerProfile';
import { useI18n } from '../core/i18n/I18nContext';

interface DeveloperProfileViewProps {
  hasActiveProject: boolean;
  onReturn: () => void;
  onNotify: (message: string) => void;
}

export const DeveloperProfileView: React.FC<DeveloperProfileViewProps> = ({
  hasActiveProject,
  onReturn,
  onNotify,
}) => {
  const { locale, t } = useI18n();
  const [copiedId, setCopiedId] = useState<'telegram' | 'email' | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const rawVersion = getAppVersion();
  const displayVersion = formatAppVersion(rawVersion);
  const runtime = detectRuntimeEnvironment();

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (id: 'telegram' | 'email', value: string) => {
    const ok = await copyTextSafely(value);
    if (ok) {
      setCopiedId(id);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2200);
      onNotify(t('dev.contact.toastCopied', { value }));
    } else {
      onNotify(t('dev.contact.toastCopyFailed', { value }));
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-6">
      {/* Top Return Bar & Section Eyebrow */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
        <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-blue-700 font-semibold">
          <UserRound className="w-3.5 h-3.5 shrink-0" />
          <span>{t('dev.eyebrow')}</span>
        </div>
        <button
          type="button"
          onClick={onReturn}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-200 hover:border-slate-300 bg-white px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
          <span>{hasActiveProject ? t('dev.returnProject') : t('dev.returnWorkspace')}</span>
        </button>
      </div>

      {/* A. Developer Identity */}
      <section
        aria-labelledby="developer-identity-heading"
        className="bg-white border border-slate-200 rounded-md p-5 sm:p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div
              aria-hidden="true"
              className="w-12 h-12 rounded-md bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0"
            >
              <UserRound className="w-5 h-5 text-blue-700" />
            </div>
            <div className="min-w-0 space-y-1 text-start">
              <h1
                id="developer-identity-heading"
                className="text-2xl font-semibold tracking-tight text-slate-900 leading-tight"
              >
                {locale === 'fa' ? DEVELOPER_PROFILE.fullNameFa : DEVELOPER_PROFILE.fullName}
              </h1>
              {locale === 'fa' && (
                <p className="text-xs font-mono text-slate-500">
                  <span data-ltr="true">{DEVELOPER_PROFILE.fullName}</span>
                </p>
              )}
              <p className="text-sm text-slate-600">{t('dev.roleTitle')}</p>
            </div>
          </div>

          <div className="sm:text-end border-t sm:border-t-0 sm:border-s border-slate-200 pt-3.5 sm:pt-0 sm:ps-6 shrink-0">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FlaskConical className="w-4 h-4 text-blue-700 shrink-0" />
              <span data-ltr="true">{DEVELOPER_PROFILE.applicationName}</span>
            </div>
            <p className="text-xs text-slate-500 mt-1">{t('dev.appDesc')}</p>
          </div>
        </div>
      </section>

      {/* B. About the Developer */}
      <section
        aria-labelledby="about-developer-heading"
        className="bg-white border border-slate-200 rounded-md p-5 space-y-2.5"
      >
        <h2
          id="about-developer-heading"
          className="text-xs font-mono uppercase tracking-wider text-slate-500 font-semibold"
        >
          {t('dev.about.heading')}
        </h2>
        <p className="text-sm text-slate-700 leading-relaxed">{t('dev.about.body')}</p>
        <p className="text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-2.5">
          {t('dev.about.scopeNote')}
        </p>
      </section>

      {/* C. Contact Information */}
      <section aria-labelledby="contact-info-heading" className="space-y-3">
        <div className="space-y-0.5">
          <h2
            id="contact-info-heading"
            className="text-xs font-mono uppercase tracking-wider text-slate-500 font-semibold"
          >
            {t('dev.contact.heading')}
          </h2>
          <p className="text-xs text-slate-500">{t('dev.contact.subtitle')}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Telegram Card */}
          <div className="bg-white border border-slate-200 hover:border-slate-300 rounded-md p-5 flex flex-col justify-between gap-4 transition-colors">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 text-blue-700 flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  {t('dev.contact.telegram')}
                </div>
                <a
                  href={DEVELOPER_PROFILE.telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('dev.contact.telegramAria', {
                    handle: DEVELOPER_PROFILE.telegramHandle,
                  })}
                  data-ltr="true"
                  className="inline-block text-sm font-mono font-semibold text-slate-900 hover:text-blue-700 transition-colors break-all"
                >
                  {DEVELOPER_PROFILE.telegramHandle}
                </a>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  <span data-ltr="true">{DEVELOPER_PROFILE.telegramUrl}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
              <a
                href={DEVELOPER_PROFILE.telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3 py-2 rounded-md transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>{t('dev.contact.telegramOpen')}</span>
              </a>
              <button
                type="button"
                onClick={() => handleCopy('telegram', DEVELOPER_PROFILE.telegramHandle)}
                aria-label={t('dev.contact.telegramCopyAria', {
                  handle: DEVELOPER_PROFILE.telegramHandle,
                })}
                className={`inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  copiedId === 'telegram'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700'
                }`}
              >
                {copiedId === 'telegram' ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('dev.contact.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('dev.contact.copy')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Email Card */}
          <div className="bg-white border border-slate-200 hover:border-slate-300 rounded-md p-5 flex flex-col justify-between gap-4 transition-colors">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 text-blue-700 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  {t('dev.contact.email')}
                </div>
                <a
                  href={DEVELOPER_PROFILE.emailUrl}
                  aria-label={t('dev.contact.emailAria', { address: DEVELOPER_PROFILE.email })}
                  data-ltr="true"
                  className="inline-block text-sm font-mono font-semibold text-slate-900 hover:text-blue-700 transition-colors break-all"
                >
                  {DEVELOPER_PROFILE.email}
                </a>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  <span data-ltr="true">{DEVELOPER_PROFILE.emailUrl}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
              <a
                href={DEVELOPER_PROFILE.emailUrl}
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium px-3 py-2 rounded-md transition-colors whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>{t('dev.contact.emailOpen')}</span>
              </a>
              <button
                type="button"
                onClick={() => handleCopy('email', DEVELOPER_PROFILE.email)}
                aria-label={t('dev.contact.emailCopyAria', { address: DEVELOPER_PROFILE.email })}
                className={`inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  copiedId === 'email'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700'
                }`}
              >
                {copiedId === 'email' ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('dev.contact.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('dev.contact.copy')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* D & E. Software Ownership/Copyright + Application Information */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* D. Software Ownership & Copyright */}
        <section
          aria-labelledby="ownership-heading"
          className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-3.5"
        >
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-500 font-semibold">
              <Copyright className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <h2 id="ownership-heading">{t('dev.ownership.heading')}</h2>
            </div>
            <div className="space-y-1 text-start">
              <p className="text-sm font-semibold text-slate-900">
                <span data-ltr="true">{DEVELOPER_PROFILE.applicationName}</span>
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                {t('dev.ownership.statement')}
              </p>
            </div>
          </div>

          <p className="text-xs font-mono text-slate-500 border-t border-slate-100 pt-2.5 text-start">
            <span data-ltr="true">{t('dev.ownership.copyright')}</span>
          </p>
        </section>

        {/* E. Application Information */}
        <section
          aria-labelledby="app-info-heading"
          className="bg-white border border-slate-200 rounded-md p-5 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-500 font-semibold">
            <FlaskConical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <h2 id="app-info-heading">{t('dev.appInfo.heading')}</h2>
          </div>

          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-1.5 flex items-center justify-between gap-3">
              <dt className="text-slate-500">{t('dev.appInfo.nameLabel')}</dt>
              <dd className="font-medium text-slate-900 text-end">
                <span data-ltr="true">{DEVELOPER_PROFILE.applicationName}</span>
              </dd>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-3">
              <dt className="text-slate-500">{t('dev.appInfo.descLabel')}</dt>
              <dd className="font-medium text-slate-900 text-end">{t('dev.appDesc')}</dd>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-3">
              <dt className="text-slate-500">{t('dev.appInfo.versionLabel')}</dt>
              <dd className="text-end">
                <span className="font-mono font-semibold text-slate-900 tabular-nums" data-ltr="true">
                  {displayVersion}
                </span>
                <span className="block text-[10px] font-mono text-slate-400">
                  {t('dev.appInfo.versionSource')}
                </span>
              </dd>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-3">
              <dt className="text-slate-500">{t('dev.appInfo.runtimeLabel')}</dt>
              <dd className="font-medium text-slate-700 text-end">
                {runtime === 'electron'
                  ? t('dev.appInfo.runtimeElectron')
                  : t('dev.appInfo.runtimeWeb')}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
};
