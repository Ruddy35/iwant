import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { availableParallelism, cpus, platform, release, totalmem } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import type { Browser } from 'playwright';
import { createClient, initData, startServer } from '../tests/harness.ts';

type List = { id: string; title: string };
type Observation = { readyMs: number; ttfbMs: number; domContentLoadedMs: number;
  resourceCount: number; transferredBytes: number; jsTransferBytes: number; stylesTransferBytes: number };

const { values } = parseArgs({ options: {
  root: { type: 'string', default: process.cwd() },
  output: { type: 'string' },
  repetitions: { type: 'string', default: '7' },
  requests: { type: 'string', default: '480' },
  label: { type: 'string', default: 'local' },
} });
const root = resolve(values.root);
const repetitions = Number(values.repetitions);
const requests = Number(values.requests);
assert.ok(Number.isInteger(repetitions) && repetitions > 0);
assert.ok(Number.isInteger(requests) && requests >= 48);

const levels = [1, 16, 48];
const counts = { short: 12, long: 150, history: 260 };
const sdkDelayMs = 400;
const mobile = { width: 360, height: 740 };
const desktop = { width: 1440, height: 900 };
const throttle = { latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8, cpuRate: 4 };

function percentiles(values: number[]) {
  assert.ok(values.length);
  const samples = [...values].sort((a, b) => a - b);
  const round = (value: number) => Math.round(value * 100) / 100;
  const at = (quantile: number) => round(samples[Math.ceil(samples.length * quantile) - 1]);
  return { p50: at(.5), p95: at(.95), p99: at(.99), min: round(samples[0]), max: at(1) };
}

async function bundle() {
  const dist = resolve(root, 'dist');
  const filenames = (await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile())
    .map(file => relative(dist, join(file.parentPath, file.name)))
    .sort();
  const files = await Promise.all(filenames.map(async path => {
    const data = await readFile(resolve(dist, path));
    return { path, raw: data.length, gzip: gzipSync(data, { level: 9 }).length };
  }));
  const totals = (group: typeof files) => group.reduce((sum, file) =>
    ({ raw: sum.raw + file.raw, gzip: sum.gzip + file.gzip }), { raw: 0, gzip: 0 });
  const mapped = [
    ['html', /\.html$/], ['js', /\.js$/], ['css', /\.css$/],
    ['fonts', /\.woff2?$/], ['images', /\.(webp|png|svg|avif|jpe?g)$/],
  ] as const;
  return { files, total: totals(files), groups: Object.fromEntries(mapped.map(([name, pattern]) =>
    [name, totals(files.filter(file => pattern.test(file.path)))])) };
}

async function seed(origin: string) {
  const owner = createClient(origin);
  await owner.json('/home');
  const products = ['Городской рюкзак', 'Портативные наушники', 'Наручные часы', 'Набор для кофе', 'Плед', 'Настольная лампа'];
  const photos = ['/demo/backpack.webp', '/demo/headphones.webp', '/demo/watch.webp'];
  const create = async (title: string, count: number) => {
    const list = await owner.json<List>('/lists', 'POST', { title }, 201);
    for (let index = 0; index < count; index++) {
      await owner.json(`/lists/${list.id}/wishes`, 'POST', {
        title: `${products[index % products.length]} ${index + 1}`,
        note: 'Точный цвет и модель по ссылке, можно подобрать похожий вариант.',
        price: `${1200 + 175 * (index % 80)} ₽`,
        url: `https://example.org/gift-${index + 1}`,
        image: photos[index % photos.length],
      });
    }
    return list;
  };
  const short = await create('Короткий список для замеров', counts.short);
  const long = await create('Длинный список для замеров', counts.long);
  const guests = Array.from({ length: 16 }, () => createClient(origin));
  await Promise.all(guests.map(client => client.json('/home')));
  for (let index = 0; index < counts.history; index++) {
    await guests[index % guests.length].json(`/lists/${short.id}`);
  }
  return { short, long, owner, guests };
}

async function measureApi(action: (worker: number) => Promise<Response>, concurrency: number) {
  const latencies: number[] = [];
  let next = 0;
  let responseBytes = 0;
  const batch = async (count: number, record: boolean) => {
    next = 0;
    await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
      while (next++ < count) {
        const start = performance.now();
        const response = await action(worker);
        assert.equal(response.status, 200);
        const body = await response.arrayBuffer();
        if (record) {
          latencies.push(performance.now() - start);
          responseBytes += body.byteLength;
        }
      }
    }));
  };
  await batch(Math.max(concurrency * 2, 40), false);
  const start = performance.now();
  await batch(requests, true);
  const elapsedMs = performance.now() - start;
  return {
    concurrency, requests, elapsedMs,
    requestsPerSecond: Math.round(requests * 100000 / elapsedMs) / 100,
    latencyMs: percentiles(latencies),
    averageResponseBytes: Math.round(responseBytes / requests),
  };
}

async function apiBench(fixture: Awaited<ReturnType<typeof seed>>) {
  const { owner, guests, short, long } = fixture;
  const scenarios = [
    ['home_owner', () => owner.request('/api/home')],
    ['list_short_guest_activity', (worker: number) => guests[worker % guests.length].request(`/api/lists/${short.id}`)],
    ['list_long_guest_activity', (worker: number) => guests[worker % guests.length].request(`/api/lists/${long.id}`)],
    ['history_owner', () => owner.request(`/api/lists/${short.id}/history`)],
  ] as const;
  const output: Record<string, Awaited<ReturnType<typeof measureApi>>[]> = {};
  for (const [name, action] of scenarios) {
    output[name] = [];
    for (const concurrency of levels) output[name].push(await measureApi(action, concurrency));
  }
  return output;
}

async function browserBench(origin: string, fixture: Awaited<ReturnType<typeof seed>>) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    args: ['--host-resolver-rules=MAP telegram.org ~NOTFOUND'],
  });
  try {
    const example = new URL('/?list=example', origin).href;
    const telegram = new URL(origin);
    telegram.hash = new URLSearchParams({ tgWebAppData: initData(890204) }).toString();
    const observations = {
      desktop_home: await bookend(browser, origin, 'Мои списки'),
      desktop_demo: await bookend(browser, example, 'Новоселье'),
      desktop_long: await bookend(browser, `${origin}/?list=${fixture.long.id}`, fixture.long.title),
      throttled_home: await bookend(browser, origin, 'Мои списки', 'mobile'),
      throttled_demo: await bookend(browser, example, 'Новоселье', 'mobile'),
      throttled_long: await bookend(browser, `${origin}/?list=${fixture.long.id}`, fixture.long.title, 'mobile'),
      desktop_sdk_delay: await bookend(browser, telegram.href, 'Мои списки', 'sdk-delay'),
    };
    return { chromium: browser.version(), observations };
  } finally {
    await browser.close();
  }
}

async function bookend(browser: Browser, url: string, title: string, mode = 'desktop') {
  const cold: Observation[] = [];
  const warm: Observation[] = [];
  let interceptedSdkRequests = 0;
  for (let repetition = 0; repetition < repetitions; repetition++) {
    const isMobile = mode === 'mobile';
    const context = await browser.newContext({ viewport: isMobile ? mobile : desktop, isMobile, hasTouch: isMobile });
    try {
      if (mode === 'sdk-delay') {
        await context.route('https://telegram.org/js/telegram-web-app.js*', async route => {
          interceptedSdkRequests++;
          await new Promise(resolve => setTimeout(resolve, sdkDelayMs));
          await route.fulfill({ contentType: 'application/javascript', body: '' });
        });
      }
      const page = await context.newPage();
      const failures: string[] = [];
      page.on('pageerror', error => failures.push(error.message));
      page.on('requestfailed', request => failures.push(`${request.failure()?.errorText} ${request.url()}`));
      page.on('response', response => {
        if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
      });
      if (isMobile) {
        const session = await context.newCDPSession(page);
        await session.send('Network.enable');
        await session.send('Network.emulateNetworkConditions', { ...throttle, offline: false });
        await session.send('Emulation.setCPUThrottlingRate', { rate: throttle.cpuRate });
      }
      const visit = async (): Promise<Observation> => {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40_000 });
        try {
          await page.waitForFunction((text) =>
            document.querySelector('h1')?.textContent?.trim() === text, title, { timeout: 10_000 });
        } catch (error) {
          const summary = (await page.locator('body').innerText()).slice(0, 500);
          const details = [`Browser did not render "${title}" at ${url} (${mode}, sample ${repetition + 1}).`, summary, ...failures];
          throw new Error(details.join('\n'), { cause: error });
        }
        return page.evaluate(() => {
          const time = performance.now();
          const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
          const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
          const firstParty = resources.filter(resource => new URL(resource.name).origin === location.origin);
          const bytes = (rows: PerformanceResourceTiming[]) =>
            rows.reduce((sum, resource) => sum + resource.transferSize, 0);
          return {
            readyMs: time,
            ttfbMs: nav.responseStart,
            domContentLoadedMs: nav.domContentLoadedEventEnd,
            resourceCount: firstParty.length + 1,
            transferredBytes: nav.transferSize + bytes(firstParty),
            jsTransferBytes: bytes(firstParty.filter(resource => /\.js$/.test(resource.name))),
            stylesTransferBytes: bytes(firstParty.filter(resource => /\.css$/.test(resource.name))),
          };
        });
      };
      cold.push(await visit());
      if (mode !== 'sdk-delay') {
        await page.waitForLoadState('load');
        warm.push(await visit());
      }
    } finally {
      await context.close();
    }
  }
  const reduce = (samples: Observation[]) => {
    const keys = Object.keys(samples[0]) as Array<keyof Observation>;
    return {
      samples: samples.length,
      metrics: Object.fromEntries(keys.map(key => [key, percentiles(samples.map(sample => sample[key]))])),
      observations: samples,
    };
  };
  return { cold: reduce(cold), ...(warm.length && { warm: reduce(warm) }), ...(mode === 'sdk-delay' && { interceptedSdkRequests }) };
}

const sizes = await bundle();
const server = await startServer(root);
try {
  const fixture = await seed(server.origin);
  const api = await apiBench(fixture);
  const browser = await browserBench(server.origin, fixture);
  const result = {
    label: values.label,
    measuredAt: new Date().toISOString(),
    environment: {
      platform: platform(), release: release(), arch: process.arch, node: process.version,
      cpu: cpus()[0]?.model, parallelism: availableParallelism(), memoryBytes: totalmem(),
    },
    settings: {
      warmupPerApiRun: 'max(40, 2 × concurrency)', requestCountPerApiRun: requests,
      concurrencyLevels: levels, browserRepetitions: repetitions, counts,
      headless: true, transport: 'loopback HTTP, client and server on same host',
      browserSdk: 'DNS blocked for cold/warm controls; cold-only external-SDK fixture intercepts and delays response',
      sdkDelayMs, mobile, desktop, throttle, encoding: 'file gzip level 9; real transfer from browser Resource Timing',
      browserReady: 'DOM content loaded and wishlist h1 rendered',
    },
    bundle: sizes,
    api,
    browser,
  };
  const json = JSON.stringify(result, null, 2) + '\n';
  if (values.output) await writeFile(resolve(values.output), json);
  else process.stdout.write(json);
} finally {
  await server.close();
}
