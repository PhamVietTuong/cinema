// Front-end performance of the three sites (CinemaUser, CinemaAdmin, CinemaStaff) in a real Chromium.
//
//   cd cinemafe && ng build CinemaUser && ng build CinemaAdmin && ng build CinemaStaff      # production builds
//   node performance/web/measure.mjs --admin-email admin@cinema.vn --admin-password '...'
//     --apps user,admin,staff   which sites (default all)       --runs 3    cold loads per route, the MEDIAN is reported
//     --profiles desktop,mobile (default both)                  --strict    exit 1 when any budget is exceeded
//     --routes home,"seat map"  only pages with these names (see routesFor)
//     --api http://localhost:5102   --dist cinemafe/dist        --out .local/logs
//
// Why a production build behind serve-dist.mjs: `ng serve` is unminified and uncompressed, so its numbers say nothing about
// what a visitor downloads. The API must be running (same start-up as performance/README.md).
//
// Per route (cold context, empty cache): TTFB, FCP, LCP, CLS, TBT (long tasks after FCP), DOM content loaded, load, transferred
// kB by type, request count, JS heap, console errors and failed requests. Profiles: desktop (1280x800) and mobile (360x740,
// 4x CPU slowdown, ~Slow 4G: 1.6 Mbit/s, 150 ms RTT). Interaction timings are measured for the seat map (the heaviest screen).
// A route that is redirected (for example by an auth guard) is flagged and not judged: the numbers belong to the wrong page.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve-dist.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { chromium } = createRequire(path.join(repo, 'e2e', 'package.json'))('@playwright/test');

// ───────────────────────────── arguments ─────────────────────────────
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);
const API = arg('api', 'http://localhost:5102');
const APPS = arg('apps', 'user,admin,staff').split(',');
const PROFILES = arg('profiles', 'desktop,mobile').split(',');
const RUNS = Number(arg('runs', '3'));
const ROUTE_FILTER = arg('routes', '') ? arg('routes', '').split(',') : null; // page names, e.g. --routes home,"seat map"
const DIST = path.resolve(repo, arg('dist', 'cinemafe/dist'));
const OUT = path.resolve(repo, arg('out', '.local/logs'));
const ADMIN_EMAIL = arg('admin-email', process.env.ADMIN_EMAIL);
const ADMIN_PASSWORD = arg('admin-password', process.env.ADMIN_PASSWORD);
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Pass --admin-email and --admin-password (or ADMIN_EMAIL / ADMIN_PASSWORD).');
  process.exit(2);
}

const APP = {
  user: { project: 'CinemaUser', port: 4302, role: 'customer' },
  admin: { project: 'CinemaAdmin', port: 4301, role: 'admin' },
  staff: { project: 'CinemaStaff', port: 4303, role: 'admin' },
};

// ───────────────────────────── budgets ─────────────────────────────
// Web Vitals "good" thresholds, with a looser mobile TBT/LCP because of the 4x CPU slowdown and Slow 4G.
const BUDGET = {
  desktop: { fcp: 1800, lcp: 2500, cls: 0.1, tbt: 200, jsKB: 800 },
  mobile: { fcp: 3000, lcp: 4000, cls: 0.1, tbt: 600, jsKB: 800 },
};
const PROFILE = {
  desktop: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, cpu: 1, net: null },
  mobile: {
    viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, cpu: 4,
    net: { offline: false, latency: 150, downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8), uploadThroughput: Math.round((750 * 1024) / 8) },
  },
};

// ───────────────────────────── API helpers (test data) ─────────────────────────────
async function api(pathname, { method = 'POST', body, token } = {}) {
  const res = await fetch(API + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? safeJson(text) : null };
}
function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function provisionData() {
  const login = await api('/api/Identity/Login', { body: { emailOrPhone: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  if (!login.json?.token) {
    throw new Error(`Admin login failed (${login.status}). Is the API running at ${API}?`);
  }
  const admin = login.json.token;
  const list = async (p) => (await api(p, { body: { pageIndex: 1, pageSize: 200 }, token: admin })).json?.results ?? [];
  const [movies, rooms, theaters, types] = await Promise.all([list('/api/Cinema/GetMovies'), list('/api/Cinema/GetRooms'), list('/api/Cinema/GetTheaters'), list('/api/Cinema/GetUserTypes')]);
  const data = { admin, userId: null, showTimeId: null, roomId: null, movieSlug: movies.find((m) => m.slug)?.slug ?? null, customer: null };

  const stamp = Date.now();
  const customer = { email: `perf-web-${stamp}@perf.test`, password: 'Perf@12345' };
  const created = await api('/api/Identity/CreateUser', {
    token: admin,
    body: { name: `perf-web-${stamp}`, email: customer.email, phone: '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'), password: customer.password, userTypeId: types.find((t) => t.name === 'Customer')?.id, theaterId: null, status: 0 },
  });
  if (created.status === 200) {
    data.userId = created.json.id;
    data.customer = customer;
  }

  // A showtime with a seat map, a few days out, so the booking screen has something real to render.
  const theaterOk = Object.fromEntries(theaters.filter((t) => t.isActive).map((t) => [t.id, true]));
  const usableMovies = movies.filter((m) => m.isActive && m.duration > 0 && Number(/(\d+)/.exec(m.ageRestrictionCode ?? '')?.[1] ?? 0) <= 12);
  const usableRooms = rooms.filter((r) => r.status === 0 && theaterOk[r.theaterId] && r.seatCount >= 40);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  for (let i = 0; i < 120 && usableMovies.length && usableRooms.length; i++) {
    const movie = usableMovies[i % usableMovies.length];
    const room = usableRooms[i % usableRooms.length];
    const start = new Date();
    start.setDate(start.getDate() + 2 + (i % 5));
    start.setHours(8 + (i % 13), (i % 2) * 30, 0, 0);
    const day = iso(start).slice(0, 10);
    if ((movie.releaseDate && movie.releaseDate.slice(0, 10) > day) || (movie.endDate && movie.endDate.slice(0, 10) < day)) {
      continue;
    }
    const end = new Date(start.getTime() + (movie.duration + 5) * 60000);
    const st = await api('/api/Cinema/CreateShowTime', { token: admin, body: { movieId: movie.id, roomId: room.id, startTime: iso(start), endTime: iso(end), projectionForm: 1, showTimeType: 0, isActive: true, basePrice: 0 } });
    if (st.status !== 200) {
      continue;
    }
    const prices = (await api(`/api/Payment/GetShowTimePrices?showTimeId=${st.json.id}&roomId=${room.id}`)).json ?? [];
    if (prices.length) {
      data.showTimeId = st.json.id;
      data.roomId = room.id;
      break;
    }
    await api(`/api/Cinema/DeleteShowTime?id=${st.json.id}`, { method: 'DELETE', token: admin });
  }
  return data;
}

async function cleanupData(data) {
  if (data.showTimeId) {
    await api(`/api/Cinema/DeleteShowTime?id=${data.showTimeId}`, { method: 'DELETE', token: data.admin });
  }
  if (data.userId) {
    await api(`/api/Identity/DeleteUser?id=${data.userId}`, { method: 'POST', token: data.admin });
  }
}

// ───────────────────────────── routes ─────────────────────────────
function routesFor(app, data) {
  if (app === 'user') {
    const routes = [
      { path: '/', name: 'home' }, { path: '/movies', name: 'movies' }, { path: '/theaters', name: 'theaters' },
      { path: '/promotions', name: 'promotions' }, { path: '/membership', name: 'membership' }, { path: '/auth/login', name: 'login' },
      { path: '/profile', name: 'profile', auth: true },
    ];
    if (data.movieSlug) {
      routes.splice(2, 0, { path: `/movies/${data.movieSlug}`, name: 'movie detail' });
    }
    if (data.showTimeId) {
      routes.push({ path: `/booking/seats?showTimeId=${data.showTimeId}&roomId=${data.roomId}`, name: 'seat map', auth: true, seatMap: true });
    }
    return routes;
  }
  if (app === 'admin') {
    return ['/dashboard', '/movies', '/theaters', '/showtimes', '/invoices', '/users', '/reports', '/audit-log', '/promotion-programs', '/promotion-campaigns', '/news', '/comments', '/holidays', '/memberships', '/user-types', '/age-restrictions', '/movie-types', '/templates', '/splash-banners']
      .map((p) => ({ path: p, name: p.slice(1), auth: true }));
  }
  return ['/home', '/pos', '/gate', '/schedule', '/incidents', '/reports', '/audit-log'].map((p) => ({ path: p, name: p.slice(1), auth: true }));
}

// ───────────────────────────── measuring ─────────────────────────────
const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
};

const OBSERVERS = () => {
  window.__perf = { fcp: 0, lcp: 0, cls: 0, longtasks: [], shifts: [] };
  const describe = (n) => (n && n.nodeType === 1 ? `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}${typeof n.className === 'string' && n.className.trim() ? `.${n.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''}` : '(text)');
  const watch = (type, onEntry) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(onEntry)).observe({ type, buffered: true });
    } catch { /* unsupported entry type */ }
  };
  watch('paint', (e) => { if (e.name === 'first-contentful-paint') { window.__perf.fcp = e.startTime; } });
  watch('largest-contentful-paint', (e) => { window.__perf.lcp = e.startTime; });
  watch('layout-shift', (e) => {
    if (!e.hadRecentInput) {
      window.__perf.cls += e.value;
      // Which elements moved, and by how much: this is what turns "CLS 0.24" into a fixable line of CSS.
      window.__perf.shifts.push({
        value: e.value, at: Math.round(e.startTime),
        sources: (e.sources ?? []).slice(0, 3).map((s) => ({ node: describe(s.node), from: [Math.round(s.previousRect.y), Math.round(s.previousRect.height)], to: [Math.round(s.currentRect.y), Math.round(s.currentRect.height)] })),
      });
    }
  });
  watch('longtask', (e) => window.__perf.longtasks.push({ start: e.startTime, duration: e.duration }));
};

async function newPage(browser, profile, app, session) {
  const p = PROFILE[profile];
  const context = await browser.newContext({
    baseURL: `http://localhost:${APP[app].port}`, viewport: p.viewport, isMobile: p.isMobile, hasTouch: p.hasTouch,
    deviceScaleFactor: p.deviceScaleFactor, locale: 'en-US', timezoneId: 'Asia/Ho_Chi_Minh', serviceWorkers: 'block',
  });
  if (session) {
    await context.addInitScript((s) => {
      for (const [k, v] of Object.entries(s.local)) { localStorage.setItem(k, v); }
      for (const [k, v] of Object.entries(s.session)) { sessionStorage.setItem(k, v); }
    }, session);
  }
  await context.addInitScript(OBSERVERS);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  if (p.cpu > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
  }
  if (p.net) {
    await cdp.send('Network.emulateNetworkConditions', p.net);
  }
  return { context, page, cdp };
}

async function loginSession(browser, app, credentials) {
  const { context, page } = await newPage(browser, 'desktop', app, null);
  try {
    await page.goto('/auth/login', { waitUntil: 'networkidle' });
    await page.locator('[formcontrolname="emailOrPhone"]').fill(credentials.email);
    await page.locator('[formcontrolname="password"]').fill(credentials.password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((u) => !u.pathname.includes('/auth/login'), { timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    return await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
  } finally {
    await context.close();
  }
}

async function measureOnce(browser, profile, app, route, session) {
  const { context, page, cdp } = await newPage(browser, profile, app, route.auth ? session : null);
  const resources = { total: 0, js: 0, css: 0, img: 0, font: 0, api: 0, other: 0, count: 0 };
  const typeById = new Map();
  const consoleErrors = [];
  const failed = [];
  cdp.on('Network.responseReceived', (e) => {
    typeById.set(e.requestId, e.type);
    if (e.response.status >= 400 && e.response.url.includes('/api/') && e.response.status !== 401) {
      failed.push(`${e.response.status} ${new URL(e.response.url).pathname}`);
    }
  });
  cdp.on('Network.loadingFinished', (e) => {
    const bytes = e.encodedDataLength || 0;
    const type = typeById.get(e.requestId);
    resources.total += bytes;
    resources.count += 1;
    if (type === 'Script') { resources.js += bytes; }
    else if (type === 'Stylesheet') { resources.css += bytes; }
    else if (type === 'Image') { resources.img += bytes; }
    else if (type === 'Font') { resources.font += bytes; }
    else if (type === 'XHR' || type === 'Fetch') { resources.api += bytes; }
    else { resources.other += bytes; }
  });
  page.on('console', (m) => { if (m.type() === 'error') { consoleErrors.push(m.text().slice(0, 120)); } });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 120)}`));

  const result = { ok: true };
  try {
    await page.goto(route.path, { waitUntil: 'networkidle', timeout: 60_000 });
    await page.waitForTimeout(1500); // let LCP and late layout shifts land
    const finalPath = new URL(page.url()).pathname;
    const wantedPath = route.path.split('?')[0];
    result.redirected = finalPath !== wantedPath && !(wantedPath === '/' && finalPath === '/');
    result.finalPath = finalPath;

    const raw = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return { perf: window.__perf, ttfb: nav?.responseStart ?? 0, dcl: nav?.domContentLoadedEventEnd ?? 0, load: nav?.loadEventEnd ?? 0 };
    });
    const heap = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
    const tbt = raw.perf.longtasks.filter((t) => t.start >= raw.perf.fcp).reduce((s, t) => s + Math.max(0, t.duration - 50), 0);
    Object.assign(result, {
      ttfb: raw.ttfb, fcp: raw.perf.fcp, lcp: raw.perf.lcp, cls: raw.perf.cls, tbt, dcl: raw.dcl, load: raw.load,
      totalKB: resources.total / 1024, jsKB: resources.js / 1024, cssKB: resources.css / 1024, imgKB: resources.img / 1024,
      apiKB: resources.api / 1024, requests: resources.count, heapMB: heap / 1048576, errors: consoleErrors.length, failedApi: failed.length,
      errorSample: [...consoleErrors, ...failed].slice(0, 3),
      shifts: [...raw.perf.shifts].sort((a, b) => b.value - a.value).slice(0, 4),
    });

    if (route.seatMap) {
      Object.assign(result, await measureSeatMap(page, profile));
    }
  } catch (error) {
    result.ok = false;
    result.error = String(error.message).split('\n')[0];
  } finally {
    await context.close();
  }
  return result;
}

// The seat map is the heaviest screen: time until it is drawn, then until a click on a seat shows as selected.
async function measureSeatMap(page, profile) {
  const out = {};
  try {
    const start = Date.now();
    await page.locator('[aria-label="A1"]').first().waitFor({ state: 'visible', timeout: 30_000 });
    out.seatMapDrawnMs = Date.now() - start;
    out.seatCount = await page.locator('.seat').count();
    await page.locator('button:has-text("+")').first().click();
    const t0 = Date.now();
    await page.locator('[aria-label="C5"]').first().click();
    await page.locator('.seat.selected').first().waitFor({ state: 'visible', timeout: 10_000 });
    out.seatSelectMs = Date.now() - t0;
    out.interactionBudgetOk = out.seatSelectMs <= (profile === 'mobile' ? 600 : 300);
  } catch (error) {
    out.seatMapError = String(error.message).split('\n')[0];
  }
  return out;
}

function summarize(samples) {
  const ok = samples.filter((s) => s.ok);
  if (!ok.length) {
    return { ok: false, error: samples[0]?.error ?? 'no successful run' };
  }
  const m = (k) => median(ok.map((s) => s[k]));
  return {
    ok: true, redirected: ok.some((s) => s.redirected), finalPath: ok[0].finalPath,
    ttfb: m('ttfb'), fcp: m('fcp'), lcp: m('lcp'), cls: m('cls'), tbt: m('tbt'), dcl: m('dcl'), load: m('load'),
    totalKB: m('totalKB'), jsKB: m('jsKB'), cssKB: m('cssKB'), imgKB: m('imgKB'), apiKB: m('apiKB'), requests: m('requests'), heapMB: m('heapMB'),
    errors: Math.max(...ok.map((s) => s.errors)), failedApi: Math.max(...ok.map((s) => s.failedApi)),
    errorSample: ok.find((s) => s.errors || s.failedApi)?.errorSample ?? [],
    shifts: ok.reduce((worst, s) => (s.cls > (worst?.cls ?? -1) ? s : worst), null)?.shifts ?? [],
    seatMapDrawnMs: m('seatMapDrawnMs'), seatSelectMs: m('seatSelectMs'), seatCount: m('seatCount'), seatMapError: ok.find((s) => s.seatMapError)?.seatMapError,
  };
}

function judge(profile, r) {
  if (!r.ok) { return { verdict: 'ERROR', reasons: [r.error] }; }
  if (r.redirected) { return { verdict: 'REDIRECTED', reasons: [`ended on ${r.finalPath}`] }; }
  const b = BUDGET[profile];
  const reasons = [];
  if (r.fcp > b.fcp) { reasons.push(`FCP ${Math.round(r.fcp)}>${b.fcp}`); }
  if (r.lcp > b.lcp) { reasons.push(`LCP ${Math.round(r.lcp)}>${b.lcp}`); }
  if (r.cls > b.cls) { reasons.push(`CLS ${r.cls.toFixed(3)}>${b.cls}`); }
  if (r.tbt > b.tbt) { reasons.push(`TBT ${Math.round(r.tbt)}>${b.tbt}`); }
  if (r.jsKB > b.jsKB) { reasons.push(`JS ${Math.round(r.jsKB)}kB>${b.jsKB}`); }
  if (r.errors) { reasons.push(`${r.errors} console error(s)`); }
  if (r.failedApi) { reasons.push(`${r.failedApi} failed API call(s)`); }
  if (r.seatSelectMs !== undefined && r.seatSelectMs > (profile === 'mobile' ? 600 : 300)) { reasons.push(`seat select ${r.seatSelectMs}ms`); }
  if (r.seatMapError) { reasons.push(`seat map: ${r.seatMapError}`); }
  return { verdict: reasons.length ? 'FAIL' : 'PASS', reasons };
}

// ───────────────────────────── main ─────────────────────────────
const data = await provisionData();
const servers = [];
const rows = [];
const browser = await chromium.launch();
try {
  for (const app of APPS) {
    const conf = APP[app];
    const dist = [path.join(DIST, conf.project, 'browser'), path.join(DIST, conf.project)].find((d) => fs.existsSync(path.join(d, 'index.html')));
    if (!dist) {
      console.error(`No production build of ${conf.project} under ${DIST}. Run: cd cinemafe && npx ng build ${conf.project}`);
      rows.push({ app, route: '(build missing)', profile: '-', verdict: 'ERROR', reasons: ['no dist'] });
      continue;
    }
    servers.push(await startServer(dist, conf.port, API));
    const credentials = conf.role === 'customer' ? data.customer : { email: ADMIN_EMAIL, password: ADMIN_PASSWORD };
    let session = null;
    try {
      session = credentials ? await loginSession(browser, app, credentials) : null;
    } catch (error) {
      console.error(`[${app}] sign-in failed: ${String(error.message).split('\n')[0]} (authenticated routes will be flagged)`);
    }
    for (const profile of PROFILES) {
      for (const route of routesFor(app, data)) {
        if (ROUTE_FILTER && !ROUTE_FILTER.includes(route.name)) {
          continue;
        }
        const samples = [];
        for (let i = 0; i < RUNS; i++) {
          samples.push(await measureOnce(browser, profile, app, route, session));
        }
        const summary = summarize(samples);
        const verdict = judge(profile, summary);
        rows.push({ app, route: route.name, path: route.path, profile, ...summary, ...verdict });
        console.log(`${verdict.verdict.padEnd(10)} ${app}/${route.name} [${profile}] ${summary.ok ? `LCP ${Math.round(summary.lcp)}ms FCP ${Math.round(summary.fcp)}ms TBT ${Math.round(summary.tbt)}ms CLS ${summary.cls.toFixed(3)} JS ${Math.round(summary.jsKB)}kB` : summary.error}${verdict.reasons.length ? `  <- ${verdict.reasons.join('; ')}` : ''}`);
        if (summary.ok && summary.cls > BUDGET[profile].cls) {
          for (const s of summary.shifts) {
            console.log(`             shift ${s.value.toFixed(3)} at ${s.at}ms: ${s.sources.map((x) => `${x.node} y ${x.from[0]}->${x.to[0]}, h ${x.from[1]}->${x.to[1]}`).join(' | ')}`);
          }
        }
      }
    }
  }
} finally {
  await browser.close();
  servers.forEach((s) => s.close());
  await cleanupData(data);
}

// ───────────────────────────── report ─────────────────────────────
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'web-perf.json'), JSON.stringify(rows, null, 2));
const f = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? '-' : Number(v).toFixed(d));
const lines = [
  `# Front-end performance (${new Date().toISOString().slice(0, 16)}Z, median of ${RUNS} cold loads)`, '',
  '| Site | Page | Profile | TTFB ms | FCP ms | LCP ms | CLS | TBT ms | JS kB | Total kB | Req | Heap MB | Verdict |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.app} | ${r.route} | ${r.profile} | ${f(r.ttfb)} | ${f(r.fcp)} | ${f(r.lcp)} | ${f(r.cls, 3)} | ${f(r.tbt)} | ${f(r.jsKB)} | ${f(r.totalKB)} | ${f(r.requests)} | ${f(r.heapMB, 1)} | ${r.verdict}${r.reasons?.length ? ` (${r.reasons.join('; ')})` : ''} |`),
];
const seat = rows.filter((r) => r.seatMapDrawnMs !== undefined && r.seatMapDrawnMs !== null);
if (seat.length) {
  lines.push('', '## Seat map interaction', '', '| Profile | Seats drawn | Map visible ms | Click to selected ms |', '|---|---|---|---|', ...seat.map((r) => `| ${r.profile} | ${f(r.seatCount)} | ${f(r.seatMapDrawnMs)} | ${f(r.seatSelectMs)} |`));
}
fs.writeFileSync(path.join(OUT, 'web-perf.md'), lines.join('\n') + '\n');

const counts = rows.reduce((c, r) => ({ ...c, [r.verdict]: (c[r.verdict] ?? 0) + 1 }), {});
console.log(`\n${JSON.stringify(counts)}  ->  ${path.join(OUT, 'web-perf.md')}`);
process.exit(flag('strict') && (counts.FAIL || counts.ERROR) ? 1 : 0);
