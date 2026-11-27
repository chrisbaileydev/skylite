// Home HQ Worker: serves the built dashboard (assets) and a small API under /api/.
// Calendar: iCloud over CalDAV, read at request time (icloud.js). Groceries: the family list in
// Cloudflare D1, binding DB (groceries.js), the only thing stored on Cloudflare. Weather:
// Open-Meteo. Writes change one item each, except a pasted import and "clear ticked".
//
// Secrets (wrangler secret put / .dev.vars): ICLOUD_USER, ICLOUD_APP_PASSWORD,
// ACCESS_TEAM_DOMAIN, ACCESS_AUD.
// MOCK=1 (local only: `wrangler dev --var MOCK:1`) shows the mock calendar from mock.js and a
// sample grocery list in the local D1. LOCAL=1 (local only, `npm run worker:live`) reads the real
// iCloud calendar but skips Access on localhost, and needs only the iCloud secrets.
import S from './settings.gen.json';
import { verifyAccess } from './access.js';
import * as G from './groceries.js';
import { icloudCalendar } from './icloud.js';
import { mockSource } from './mock.js';
import * as M from './model.js';
import { openMeteo, Upstream } from './sources.js';

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const DATA_SECRETS = ['ICLOUD_USER', 'ICLOUD_APP_PASSWORD'];
const LIVE_SECRETS = [...DATA_SECRETS, 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD'];

const MOCKS = ['1'];

function source(env) {
  if (env.MOCK === '1') return mockSource(S);
  return { calendar: icloudCalendar(env), weather: openMeteo };
}

// Writes must come from the dashboard page itself: same origin, JSON body, small (a pasted list
// may be bigger).
async function body(request, url, max = 2048) {
  if (request.headers.get('origin') !== url.origin) throw new M.BadRequest('origin');
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) throw new M.BadRequest('type');
  if (+(request.headers.get('content-length') || 0) > max) throw new M.BadRequest('size');
  const text = await request.text();
  if (text.length > max) throw new M.BadRequest('size');
  try {
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw 0;
    return b;
  } catch { throw new M.BadRequest('json'); }
}

function config(env) {
  return {
    mock: MOCKS.includes(env.MOCK),
    timezone: S.timezone,
    familyCalendar: S.familyCalendar,
    stores: S.stores.map(({ name, tab, color, ink }) => ({
      name, tab: !!tab,
      // tag colours go into a style attribute: only plain #RRGGBB passes
      color: HEX.test(color) ? color : null, ink: HEX.test(ink) ? ink : null,
    })),
    night: S.night,
    idleSeconds: S.idleSeconds,
    // Chores need a list behind them; none yet, so the panel hides them.
    chores: false,
  };
}

async function api(request, env, url) {
  const mock = MOCKS.includes(env.MOCK);
  // Access JWT check first (before saying anything about configuration). Live mode needs it; a
  // local mock run without the Access settings skips it, and the runs on real data (MOCK=calendar,
  // LOCAL=1) skip it only on localhost.
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  const real = !mock && env.LOCAL === '1' ? 'live' : null;
  if (env.ACCESS_AUD || (!mock && !real) || (real && !local)) {
    if (!(await verifyAccess(request, env))) return json({ error: 'unauthorized' }, 401);
  }
  let needed = LIVE_SECRETS;
  if (mock) needed = [];
  else if (real && local && !env.ACCESS_AUD) needed = DATA_SECRETS;
  if (needed.some((k) => !env[k]) || !env.DB) return json({ error: 'not configured' }, 503);
  const src = source(env), db = env.DB, path = url.pathname, method = request.method;
  let m;
  if (method === 'GET') {
    if (path === '/api/config') return json(config(env));
    if (path === '/api/calendar') return json(await M.calendar(src, S, url.searchParams.get('from'), url.searchParams.get('to')));
    if (path === '/api/shopping') {
      if (mock) await G.seed(db, S);
      return json(await G.shopping(db, S));
    }
    if (path === '/api/weather') return json(await M.weather(src, S));
  } else if (method === 'POST') {
    const str = (v) => v === undefined || v === null || typeof v === 'string';
    if (path === '/api/shopping') {
      const b = await body(request, url);
      if (typeof b.name !== 'string' || !str(b.store)) throw new M.BadRequest('fields');
      return json({ ok: true, item: await G.addItem(db, S, b.name, b.store || null) });
    }
    if (path === '/api/shopping/import') {
      const b = await body(request, url, 16384);
      if (typeof b.text !== 'string' || !str(b.store)) throw new M.BadRequest('fields');
      return json({ ok: true, ...(await G.importItems(db, S, b.text, b.store || null)) });
    }
    if (path === '/api/shopping/clear') {
      await body(request, url);
      return json({ ok: true, ...(await G.clearGot(db)) });
    }
    if ((m = path.match(/^\/api\/shopping\/([^/]+)\/delete$/))) {
      await body(request, url);
      await G.deleteItem(db, m[1]);
      return json({ ok: true });
    }
    if ((m = path.match(/^\/api\/shopping\/([^/]+)$/))) {
      const b = await body(request, url);
      const fields = ['done', 'name', 'store', 'note'].filter((k) => k in b);
      if (!fields.length || (b.done !== undefined && typeof b.done !== 'boolean') ||
        !['name', 'note'].every((k) => b[k] === undefined || typeof b[k] === 'string') || !str(b.store)) throw new M.BadRequest('fields');
      await G.updateItem(db, S, m[1], Object.fromEntries(fields.map((k) => [k, b[k]])));
      return json({ ok: true });
    }
  } else {
    return json({ error: 'method' }, 405);
  }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const res = await handle(request, env, url);
    // The deployed version: an open panel that sees it change reloads once it is idle.
    const build = env.CF_VERSION_METADATA && env.CF_VERSION_METADATA.id;
    if (build) res.headers.set('x-build', String(build).slice(0, 64));
    return res;
  },
};

async function handle(request, env, url) {
  try {
    return await api(request, env, url);
  } catch (e) {
    if (e instanceof M.BadRequest) return json({ error: 'bad request' }, 400);
    if (e instanceof M.NotFound) return json({ error: 'not found' }, 404);
    if (e instanceof Upstream) {
      console.log('upstream', e.service, e.status); // visible in `wrangler tail` only
      return json({ error: 'upstream', service: e.service }, 502);
    }
    console.log('error', e && e.message);
    return json({ error: 'server' }, 500);
  }
}
