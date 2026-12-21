export interface DeveloperContactItem {
  id: 'telegram' | 'email';
  label: string;
  displayValue: string;
  copyValue: string;
  href: string;
  external: boolean;
}

export const DEVELOPER_PROFILE = {
  fullName: 'Naser Ebrahimabadi',
  fullNameFa: 'ناصر ابراهیم‌آبادی',
  professionalTitle: 'Developer & Creator of VeriStat Lab',
  applicationName: 'VeriStat Lab',
  applicationDescription: 'Scientific Data Analysis Platform',
  telegramHandle: '@mr_ebrahimabadi',
  telegramUrl: 'https://t.me/mr_ebrahimabadi',
  email: 'nea1375@gmail.com',
  emailUrl: 'mailto:nea1375@gmail.com',
  copyright: '© 2026 Naser Ebrahimabadi. All rights reserved.',
  ownershipStatement: 'Created and developed by Naser Ebrahimabadi.',
} as const;

export const DEVELOPER_CONTACTS: readonly DeveloperContactItem[] = [
  {
    id: 'telegram',
    label: 'Telegram',
    displayValue: DEVELOPER_PROFILE.telegramHandle,
    copyValue: DEVELOPER_PROFILE.telegramHandle,
    href: DEVELOPER_PROFILE.telegramUrl,
    external: true,
  },
  {
    id: 'email',
    label: 'Email',
    displayValue: DEVELOPER_PROFILE.email,
    copyValue: DEVELOPER_PROFILE.email,
    href: DEVELOPER_PROFILE.emailUrl,
    external: false,
  },
];

/**
 * Resolves the raw application version injected from package.json at build time.
 * Falls back cleanly when evaluated outside Vite (e.g., unit tests).
 */
export function getAppVersion(override?: string): string {
  if (typeof override === 'string' && override.trim()) {
    return override.trim();
  }
  if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()) {
    return __APP_VERSION__.trim();
  }
  return '0.0.0';
}

/**
 * Formats a semantic version string for consistent display (e.g., "v0.0.0").
 */
export function formatAppVersion(rawVersion?: string): string {
  const cleaned = (rawVersion ?? '').trim();
  if (!cleaned) return 'v0.0.0';
  return cleaned.startsWith('v') || cleaned.startsWith('V') ? cleaned : `v${cleaned}`;
}

/**
 * Detects whether the UI is currently running inside an Electron desktop runtime.
 */
export function detectRuntimeEnvironment(userAgent?: string): 'electron' | 'web' {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
      ? navigator.userAgent
      : '';
  return /\bElectron\//i.test(ua) ? 'electron' : 'web';
}

export interface ClipboardDependencies {
  writeText?: (text: string) => Promise<void>;
  execCopyFallback?: (text: string) => boolean;
}

function defaultExecCopyFallback(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

/**
 * Copies text safely across standard browsers, sandboxed iframes, and Electron.
 * Never throws or triggers window.alert.
 */
export async function copyTextSafely(
  text: string,
  deps?: ClipboardDependencies
): Promise<boolean> {
  if (!text) return false;

  const writeText =
    deps?.writeText !== undefined
      ? deps.writeText
      : typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? (value: string) => navigator.clipboard.writeText(value)
      : undefined;

  if (writeText) {
    try {
      await writeText(text);
      return true;
    } catch {
      // Fall through to execCommand copy fallback when Clipboard API is blocked (e.g. iframe policy)
    }
  }

  const fallback = deps?.execCopyFallback ?? defaultExecCopyFallback;
  try {
    return Boolean(fallback(text));
  } catch {
    return false;
  }
}
