// iCloud Calendar over CalDAV (read-only), in the same raw shapes as the Google source it
// replaces, so model.js reads it unchanged:
//   calendars() -> [{ id, summary, backgroundColor, foregroundColor, selected }]
//   events(id, timeMin, timeMax, tz) -> [{ id, status, summary, location, start, end }]
// with start/end as { date: 'YYYY-MM-DD' } (all day, end exclusive) or { dateTime: ISO }.
//
// Secrets: ICLOUD_USER (the Apple Account email) and ICLOUD_APP_PASSWORD (an app-specific
// password from account.apple.com, never the real one). Requests only ever go to *.icloud.com,
// so a stray href in an answer can't send the password anywhere else. Discovery and the calendar
// list are kept in this isolate's memory for a while; events are fetched on every request.
import ICAL from 'ical.js';
import { Upstream } from './sources.js';
import { zoned } from './time.js';

const ROOT = 'https://caldav.icloud.com/';
const HOME_FOR = 3600e3, LIST_FOR = 600e3;
const MAX_OCCURRENCES = 20000; // a daily series since 1970 still reaches today

// ------------------------------------------------------------------ WebDAV plumbing
const icloudHost = (u) => u.protocol === 'https:' && (u.hostname === 'icloud.com' || u.hostname.endsWith('.icloud.com'));

function basic(env) {
  const bytes = new TextEncoder().encode(String(env.ICLOUD_USER).trim() + ':' + String(env.ICLOUD_APP_PASSWORD).trim());
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return 'Basic ' + btoa(s);
}

// One PROPFIND / REPORT. Redirects are followed by hand, and only to iCloud, so the
// Authorization header never leaves Apple.
export async function dav(env, method, url, depth, body, fetchImpl = fetch) {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (!icloudHost(u)) throw new Upstream('icloud-host', 400);
    const r = await fetchImpl(u.toString(), {
      method,
      redirect: 'manual',
      headers: { authorization: basic(env), depth: String(depth), 'content-type': 'application/xml; charset=utf-8' },
      body,
    });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      u = new URL(r.headers.get('location'), u);
      continue;
    }
    if (r.status === 401 || r.status === 403) throw new Upstream('icloud-auth', r.status);
    if (r.status !== 207 && !r.ok) throw new Upstream('icloud', r.status);
    return { text: await r.text(), url: u };
  }
  throw new Upstream('icloud-redirects', 508);
}

// ------------------------------------------------------------------ tiny multistatus reader
// Enough XML for iCloud's answers: elements are matched by local name, whatever the prefix.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function text(s) {
  const cdata = s.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  if (cdata) return cdata[1];
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1));
    return ENT[e] ?? m;
  });
}
function blocks(xml, name) {
  const re = new RegExp('<(?:[\\w-]+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?' + name + '>', 'g');
  return [...xml.matchAll(re)].map((m) => m[1]);
}
const first = (xml, name) => blocks(xml, name)[0];
const has = (xml, name) => new RegExp('<(?:[\\w-]+:)?' + name + '[\\s/>]').test(xml);

// [{ href, props }] where props is the inner XML of every 200 propstat, joined.
export function multistatus(xml) {
  return blocks(xml, 'response').map((r) => ({
    href: text(first(r, 'href') || '').trim(),
    props: blocks(r, 'propstat').filter((p) => /\s200\s/.test(first(p, 'status') || '')).map((p) => first(p, 'prop') || '').join(''),
  }));
}

// ------------------------------------------------------------------ discovery + calendar list
const PROP = (inner) => '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop>' + inner + '</d:prop></d:propfind>';

let home = null; // { user, url, at }
async function calendarHome(env, f) {
  if (home && home.user === env.ICLOUD_USER && Date.now() - home.at < HOME_FOR) return home.url;
  const a = await dav(env, 'PROPFIND', ROOT, 0, PROP('<d:current-user-principal/>'), f);
  const p = first(multistatus(a.text)[0]?.props || '', 'current-user-principal');
  const principal = p && text(first(p, 'href') || '').trim();
  if (!principal) throw new Upstream('icloud-principal', 502);
  const pu = new URL(principal, a.url);
  const b = await dav(env, 'PROPFIND', pu, 0, PROP('<c:calendar-home-set/>'), f);
  const h = first(multistatus(b.text)[0]?.props || '', 'calendar-home-set');
  const href = h && text(first(h, 'href') || '').trim();
  if (!href) throw new Upstream('icloud-home', 502);
  home = { user: env.ICLOUD_USER, url: new URL(href, b.url).toString(), at: Date.now() };
  return home.url;
}

// Text colour for a calendar colour: dark ink on light colours.
function inkFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#111111' : '#FFFFFF';
}
// iCloud colours come as #RRGGBB or #RRGGBBAA.
function colorOf(s) {
  const m = String(s || '').trim().match(/^#([0-9a-f]{6})/i);
  return m ? '#' + m[1].toUpperCase() : '#7A756B';
}

let list = null; // { user, cals, at }
async function calendarList(env, f) {
  if (list && list.user === env.ICLOUD_USER && Date.now() - list.at < LIST_FOR) return list.cals;
  const url = await calendarHome(env, f);
  const r = await dav(env, 'PROPFIND', url, 1, PROP('<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/><a:calendar-color/>'), f);
  const cals = [];
  for (const x of multistatus(r.text)) {
    const rt = first(x.props, 'resourcetype') || '';
    // Calendars only: not the home itself, the scheduling inbox/outbox, or Reminders-only lists.
    if (!has(rt, 'calendar')) continue;
    const comps = first(x.props, 'supported-calendar-component-set');
    if (comps && !/name\s*=\s*["']VEVENT["']/i.test(comps)) continue;
    const bg = colorOf(text(first(x.props, 'calendar-color') || ''));
    cals.push({
      id: new URL(x.href, r.url).toString(),
      summary: text(first(x.props, 'displayname') || '').trim() || 'Calendar',
      backgroundColor: bg,
      foregroundColor: inkFor(bg),
      selected: true,
    });
  }
  list = { user: env.ICLOUD_USER, cals, at: Date.now() };
  return cals;
}

// ------------------------------------------------------------------ events
const utc = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (t) => t.year + '-' + pad(t.month) + '-' + pad(t.day);

function validZone(z) {
  if (!z) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; }
}

// An ICAL.Time as an instant. tzid is the DTSTART/DTEND TZID parameter: an IANA name is read
// with the platform's own rules; anything else uses the VTIMEZONE iCloud sent along, and a
// floating time is read in the household's zone.
function instant(t, tzid, tz) {
  if (t.zone === ICAL.Timezone.utcTimezone) return t.toJSDate();
  if (validZone(tzid)) return zoned(tzid, dayOf(t), t.hour, t.minute);
  if (t.zone && t.zone !== ICAL.Timezone.localTimezone && t.zone.tzid !== 'floating') return t.toJSDate();
  return zoned(tz, dayOf(t), t.hour, t.minute);
}
const tzidOf = (comp, name) => comp.getFirstProperty(name)?.getParameter('tzid') || comp.getFirstProperty('dtstart')?.getParameter('tzid');

function shape(comp, uid, key, s, e, tz) {
  const status = String(comp.getFirstPropertyValue('status') || '').toLowerCase();
  const out = {
    id: uid + (key ? '/' + key : ''),
    status: status === 'cancelled' ? 'cancelled' : 'confirmed',
    summary: String(comp.getFirstPropertyValue('summary') || ''),
    location: comp.getFirstPropertyValue('location') ? String(comp.getFirstPropertyValue('location')) : '',
  };
  if (s.isDate) {
    let end = e && e.isDate ? dayOf(e) : null;
    const start = dayOf(s);
    if (!end || end <= start) { const n = s.clone(); n.day += 1; end = dayOf(n); }
    return { ...out, start: { date: start }, end: { date: end }, _from: zoned(tz, start), _to: zoned(tz, end) };
  }
  const a = instant(s, tzidOf(comp, 'dtstart'), tz);
  let b = e ? instant(e, tzidOf(comp, 'dtend'), tz) : a;
  if (b < a) b = a;
  return { ...out, start: { dateTime: a.toISOString() }, end: { dateTime: b.toISOString() }, _from: a, _to: b };
}

// Every occurrence in one iCloud resource (a VCALENDAR) that overlaps [from, to).
export function expand(ics, from, to, tz) {
  const cal = new ICAL.Component(ICAL.parse(ics));
  for (const vtz of cal.getAllSubcomponents('vtimezone')) {
    const z = new ICAL.Timezone(vtz);
    if (z.tzid && !ICAL.TimezoneService.has(z.tzid)) ICAL.TimezoneService.register(z);
  }
  const all = cal.getAllSubcomponents('vevent');
  const masters = all.filter((v) => !v.hasProperty('recurrence-id'));
  const overrides = all.filter((v) => v.hasProperty('recurrence-id'));
  const out = [];
  // Overlaps [from, to); a zero-length event counts if it starts inside.
  const keep = (x) => { if (x._from < to && (x._to > from || (+x._to === +x._from && x._from >= from))) out.push(x); };

  for (const m of masters) {
    const ev = new ICAL.Event(m);
    const uid = ev.uid || 'event';
    const mine = overrides.filter((o) => (o.getFirstPropertyValue('uid') || 'event') === uid);
    for (const o of mine) ev.relateException(o);
    if (!ev.isRecurring()) {
      keep(shape(m, uid, '', ev.startDate, ev.endDate, tz));
      continue;
    }
    const it = ev.iterator();
    const tzid = m.getFirstProperty('dtstart')?.getParameter('tzid');
    for (let n = 0, next; n < MAX_OCCURRENCES && (next = it.next()); n++) {
      const at = next.isDate ? zoned(tz, dayOf(next)) : instant(next, tzid, tz);
      if (at >= to) break;
      const d = ev.getOccurrenceDetails(next);
      keep(shape(d.item.component, uid, next.toString(), d.startDate, d.endDate, tz));
    }
  }
  // Moved occurrences whose series didn't come along: show them on their own.
  for (const o of overrides) {
    const uid = o.getFirstPropertyValue('uid') || 'event';
    if (masters.some((m) => (m.getFirstPropertyValue('uid') || 'event') === uid)) continue;
    const ev = new ICAL.Event(o);
    keep(shape(o, uid, o.getFirstPropertyValue('recurrence-id').toString(), ev.startDate, ev.endDate, tz));
  }
  return out.map(({ _from, _to, ...x }) => x);
}

const QUERY = (a, b) => '<?xml version="1.0" encoding="utf-8"?>' +
  '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
  '<d:prop><d:getetag/><c:calendar-data/></d:prop>' +
  '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">' +
  '<c:time-range start="' + utc(a) + '" end="' + utc(b) + '"/>' +
  '</c:comp-filter></c:comp-filter></c:filter></c:calendar-query>';

export function icloudCalendar(env, f = fetch) {
  return {
    calendars: () => calendarList(env, f),
    events: async (calId, timeMin, timeMax, tz) => {
      const r = await dav(env, 'REPORT', calId, 1, QUERY(timeMin, timeMax), f);
      const out = [];
      for (const x of multistatus(r.text)) {
        const data = first(x.props, 'calendar-data');
        if (!data) continue;
        try { out.push(...expand(text(data), timeMin, timeMax, tz)); } catch (e) {
          console.log('icloud: skipped an event that would not parse', e && e.message); // one bad event shouldn't blank the calendar
        }
      }
      return out.sort((a, b) => String(a.start.dateTime || a.start.date).localeCompare(String(b.start.dateTime || b.start.date)));
    },
  };
}

// For tests: forget what this isolate remembered.
export function _reset() { home = null; list = null; }
