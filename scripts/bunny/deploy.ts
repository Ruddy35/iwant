import { createHash } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { applyCdn, inspectCdn } from './cdn.ts';
import type { CdnConfig } from './cdn.ts';
import { applyMagic, inspectMagic } from './magic.ts';
import type { MagicConfig, MagicRelease } from './magic.ts';
import { assertPlan, sealPlan } from './plan.ts';
import { applyTelegram, inspectTelegram, telegramClient, telegramProfileCopy } from './telegram.ts';
import { applyTelegramAvatar, inspectTelegramAvatar } from './telegram-avatar.ts';

const optional = (name: string) => process.env[name] || undefined;

function required(name: string) {
  const value = optional(name);
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

function zone(name: string) {
  const value = Number(required(name));
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${name}.`);
  return value;
}

async function assertPublicRelease(publicUrl: string, release: MagicRelease, html: string) {
  const origin = new URL(publicUrl).origin;
  const read = (path: string) => fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  for (let attempt = 0; attempt < 24; attempt++) {
    try {
      const [api, unsigned, metadata, entry] = await Promise.all([
        read('/api/healthz'), read('/api/home'), read('/release.json'), read('/'),
      ]);
      const check = await api.json() as { ok?: boolean; version?: string; commit?: string };
      const staticRelease = await metadata.json() as { version?: string; commit?: string };
      const hasNoStore = (response: Response) => /\bno-store\b/i.test(response.headers.get('cache-control') || '') &&
        !/^(?:HIT|STALE)$/i.test(response.headers.get('cdn-cache') || '');
      const revalidates = (response: Response) => /\b(?:no-cache|no-store|max-age=0)\b/i.test(response.headers.get('cache-control') || '');
      if (api.ok && check.ok === true && check.version === release.version && check.commit === release.commit &&
          unsigned.status === 401 && hasNoStore(api) && hasNoStore(unsigned) && metadata.ok &&
          staticRelease.version === release.version && staticRelease.commit === release.commit &&
          entry.ok && revalidates(metadata) && revalidates(entry) && await entry.text() === html) return;
    } catch {
      // Give endpoint and cache changes time to propagate.
    }
    if (attempt < 23) await delay(5000);
  }
  throw new Error('The public CDN did not confirm the release, authentication and cache policy. Check the rollout before retrying.');
}

async function main() {
  const [mode, artifact, digest] = process.argv.slice(2);
  if (!['plan', 'apply'].includes(mode) || !artifact) throw new Error('Usage: deploy.ts plan|apply <verified release directory> [plan digest]');
  const folder = resolve(artifact);
  const release = JSON.parse(await readFile(join(folder, 'iwant-bunny.json'), 'utf8')) as MagicRelease;
  if (!/^\d+\.\d+\.\d+$/.test(release.version) || !/^[a-f0-9]{40}$/.test(release.commit) ||
      !/^ghcr\.io\/[a-z0-9_.-]+\/[a-z0-9_.-]+@sha256:[a-f0-9]{64}$/.test(release.image)) throw new Error('Invalid Bunny release manifest.');
  const dist = { distDir: join(folder, 'dist') };
  const apiKey = required('BUNNY_API_KEY');
  const botToken = required('TELEGRAM_BOT_TOKEN');
  const botUsername = required('TELEGRAM_BOT_USERNAME');
  const magic: MagicConfig = {
    apiKey, appName: optional('BUNNY_APP_NAME') ?? 'iwant', region: required('BUNNY_REGION'),
    databaseName: optional('BUNNY_DATABASE_NAME') ?? 'iwant', appId: optional('BUNNY_APP_ID'),
    registryId: optional('BUNNY_REGISTRY_ID'),
    databaseId: optional('BUNNY_DATABASE_ID'), databaseRegion: optional('BUNNY_DATABASE_REGION'),
    databaseStorageRegion: optional('BUNNY_DATABASE_STORAGE_REGION'),
    databaseToken: optional('BUNNY_DATABASE_TOKEN'), telegramBotToken: botToken,
    telegramBotUsername: botUsername, jevApiKey: optional('JEV_API_KEY'),
  };
  const cdn: CdnConfig = {
    apiKey, pullZoneId: zone('BUNNY_PULL_ZONE_ID'), storageZoneId: zone('BUNNY_STORAGE_ZONE_ID'),
    publicUrl: optional('BUNNY_PUBLIC_URL'), storagePassword: optional('BUNNY_STORAGE_PASSWORD'),
  };
  const backend = await inspectMagic(magic, release);
  const edge = await inspectCdn(cdn, dist, backend.backendOrigin);
  const telegram = telegramClient(botToken);
  const avatarPath = new URL('../../media/telegram/iwant-bot-avatar.jpg', import.meta.url);
  const previewPath = new URL('../../media/telegram/iwant-preview-640x360.png', import.meta.url);
  const [avatarBytes, previewBytes] = await Promise.all([readFile(avatarPath), readFile(previewPath)]);
  async function telegramSnapshot() {
    const profile = await inspectTelegram(telegram, botUsername, edge.publicUrl);
    const avatar = await inspectTelegramAvatar(telegram, profile.bot.id, avatarBytes);
    return { profile, avatar };
  }
  const telegramPlan = await telegramSnapshot();
  const plan = {
    release, publicUrl: edge.publicUrl, backendOrigin: backend.backendOrigin,
    targets: { pullZoneId: cdn.pullZoneId, storageZoneId: cdn.storageZoneId, appName: magic.appName,
      appId: backend.state.appId, databaseName: magic.databaseName, databaseId: backend.state.database.id,
      region: magic.region, databaseRegion: magic.databaseRegion, registryId: backend.state.registryId,
      telegramBotUsername: magic.telegramBotUsername },
    changes: [...backend.changes, ...edge.changes, ...telegramPlan.profile.changes, ...telegramPlan.avatar.changes],
    purge: edge.state.purge,
    telegramBotFather: {
      mode: 'manual',
      mainMiniAppEnabled: telegramPlan.profile.bot.hasMainApp,
      url: edge.publicUrl,
      directLink: `https://t.me/${telegramPlan.profile.bot.username}/app`,
      shortName: 'app',
      copy: telegramProfileCopy,
      preview: { path: 'media/telegram/iwant-preview-640x360.png',
        digest: createHash('sha256').update(previewBytes).digest('hex'), languages: ['ru', 'en'] },
    },
  };
  const planDigest = sealPlan(plan, apiKey, {
    databaseToken: magic.databaseToken, telegramBotToken: magic.telegramBotToken,
    jevApiKey: magic.jevApiKey, storagePassword: cdn.storagePassword, backend: backend.state, edge: edge.state,
    telegram: { profile: telegramPlan.profile.state, avatar: telegramPlan.avatar.state },
  });
  console.log(JSON.stringify({ planDigest, ...plan }, null, 2));
  if (mode === 'plan') {
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
      `### Bunny deployment plan\n\nApply digest: \`${planDigest}\`\n\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\n`);
    return;
  }

  assertPlan(digest, planDigest);
  const origin = await applyMagic(magic, release, backend);
  if (!isDeepStrictEqual(edge, await inspectCdn(cdn, dist, backend.backendOrigin))) {
    throw new Error('CDN or Storage changed during the container rollout. Generate a fresh plan.');
  }
  await applyCdn(cdn, dist, edge, origin);
  await assertPublicRelease(edge.publicUrl, release, await readFile(join(dist.distDir, 'index.html'), 'utf8'));
  if (!isDeepStrictEqual(telegramPlan, await telegramSnapshot())) {
    throw new Error('Telegram settings changed during the Bunny rollout. Generate a fresh plan before updating the bot.');
  }
  await applyTelegram(telegram, telegramPlan.profile);
  await applyTelegramAvatar(telegram, telegramPlan.avatar, avatarBytes);
  for (let attempt = 0; attempt < 4; attempt++) {
    const verified = await telegramSnapshot();
    if (!verified.profile.changes.length && !verified.avatar.changes.length) {
      console.log(`Bunny deployment and Telegram profile verified for v${release.version} at ${edge.publicUrl}`);
      return;
    }
    if (attempt < 3) await delay(1500);
  }
  throw new Error('Bunny is serving the release. Telegram profile verification did not converge. Generate a fresh plan to inspect what remains.');
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Bunny deployment failed.');
  process.exitCode = 1;
}
