import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEVELOPER_CONTACTS,
  DEVELOPER_PROFILE,
  copyTextSafely,
  detectRuntimeEnvironment,
  formatAppVersion,
  getAppVersion,
} from './developerProfile';

test('DEVELOPER_PROFILE matches exact official creator and contact metadata', () => {
  assert.equal(DEVELOPER_PROFILE.fullName, 'Naser Ebrahimabadi');
  assert.equal(DEVELOPER_PROFILE.professionalTitle, 'Developer & Creator of VeriStat Lab');
  assert.equal(DEVELOPER_PROFILE.applicationName, 'VeriStat Lab');
  assert.equal(DEVELOPER_PROFILE.applicationDescription, 'Scientific Data Analysis Platform');
  assert.equal(DEVELOPER_PROFILE.telegramHandle, '@mr_ebrahimabadi');
  assert.equal(DEVELOPER_PROFILE.telegramUrl, 'https://t.me/mr_ebrahimabadi');
  assert.equal(DEVELOPER_PROFILE.email, 'nea1375@gmail.com');
  assert.equal(DEVELOPER_PROFILE.emailUrl, 'mailto:nea1375@gmail.com');
  assert.equal(DEVELOPER_PROFILE.copyright, '© 2026 Naser Ebrahimabadi. All rights reserved.');
  assert.equal(
    DEVELOPER_PROFILE.ownershipStatement,
    'Created and developed by Naser Ebrahimabadi.'
  );

  // Ensure no third-party platform attribution sneaks into developer profile fields
  const serialized = JSON.stringify(DEVELOPER_PROFILE).toLowerCase();
  assert.equal(serialized.includes('google'), false);
  assert.equal(serialized.includes('ai studio'), false);
});

test('DEVELOPER_CONTACTS exposes valid Telegram and Email links', () => {
  assert.equal(DEVELOPER_CONTACTS.length, 2);
  const telegram = DEVELOPER_CONTACTS.find((c) => c.id === 'telegram');
  const email = DEVELOPER_CONTACTS.find((c) => c.id === 'email');
  assert.ok(telegram);
  assert.ok(email);
  assert.equal(telegram.href, 'https://t.me/mr_ebrahimabadi');
  assert.equal(telegram.displayValue, '@mr_ebrahimabadi');
  assert.equal(telegram.external, true);
  assert.equal(email.href, 'mailto:nea1375@gmail.com');
  assert.equal(email.displayValue, 'nea1375@gmail.com');
  assert.equal(email.external, false);
});

test('getAppVersion and formatAppVersion format package.json version cleanly', () => {
  const pkgPath = path.resolve(process.cwd(), 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version: string };

  assert.equal(getAppVersion(pkg.version), pkg.version);
  assert.equal(formatAppVersion(pkg.version), `v${pkg.version}`);
  assert.equal(formatAppVersion('1.4.2'), 'v1.4.2');
  assert.equal(formatAppVersion('v2.0.0'), 'v2.0.0');
  assert.equal(formatAppVersion('  '), 'v0.0.0');
});

test('detectRuntimeEnvironment distinguishes Electron desktop from web browser', () => {
  assert.equal(
    detectRuntimeEnvironment('Mozilla/5.0 AppleWebKit/537.36 Chrome/128.0 Electron/32.0.1 Safari/537.36'),
    'electron'
  );
  assert.equal(
    detectRuntimeEnvironment('Mozilla/5.0 AppleWebKit/537.36 Chrome/128.0 Safari/537.36'),
    'web'
  );
});

test('copyTextSafely uses Clipboard API, falls back when rejected, and never throws', async () => {
  let captured = '';
  const okPrimary = await copyTextSafely('@mr_ebrahimabadi', {
    writeText: async (text) => {
      captured = text;
    },
    execCopyFallback: () => false,
  });
  assert.equal(okPrimary, true);
  assert.equal(captured, '@mr_ebrahimabadi');

  let fallbackCaptured = '';
  const okFallback = await copyTextSafely('nea1375@gmail.com', {
    writeText: async () => {
      throw new Error('Permissions policy blocked clipboard');
    },
    execCopyFallback: (text) => {
      fallbackCaptured = text;
      return true;
    },
  });
  assert.equal(okFallback, true);
  assert.equal(fallbackCaptured, 'nea1375@gmail.com');

  const bothFailed = await copyTextSafely('nea1375@gmail.com', {
    writeText: async () => {
      throw new Error('Blocked');
    },
    execCopyFallback: () => {
      throw new Error('Unavailable');
    },
  });
  assert.equal(bothFailed, false);
  assert.equal(await copyTextSafely(''), false);
});
