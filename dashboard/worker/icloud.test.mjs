// iCloud CalDAV source against a fake iCloud that answers like the real one (207 multistatus,
// mixed prefixes, escaped and CDATA calendar-data, a redirect to a partition host).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dav, expand, icloudCalendar, multistatus, _reset } from './icloud.js';
import { calendar } from './model.js';

const ENV = { ICLOUD_USER: 'me@example.com', ICLOUD_APP_PASSWORD: 'abcd-efgh-ijkl-mnop' };
const TZ = 'America/Indiana/Indianapolis';
const P = 'https://p42-caldav.icloud.com:443';

const ms = (inner) => '<?xml version="1.0" encoding="UTF-8"?><multistatus xmlns="DAV:">' + inner + '</multistatus>';
const ok = (href, prop) => '<response><href>' + href + '</href><propstat><prop>' + prop + '</prop><status>HTTP/1.1 200 OK</status></propstat></response>';
const cal = (href, name, color, comps = 'VEVENT') =>
  '<response><href>' + href + '</href><propstat><prop><displayname>' + name + '</displayname>' +
  '<resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>' +
  '<B:supported-calendar-component-set xmlns:B="urn:ietf:params:xml:ns:caldav">' + comps.split(',').map((c) => '<B:comp name="' + c + '"/>').join('') + '</B:supported-calendar-component-set>' +
  '<calendar-color xmlns="http://apple.com/ns/ical/">' + color + '</calendar-color></prop><status>HTTP/1.1 200 OK</status></propstat>' +
  '<propstat><prop><x/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>';

const vcal = (body, extra = '') => 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Apple Inc.//iOS 26//EN\r\n' + extra + body + 'END:VCALENDAR\r\n';
const vev = (lines) => 'BEGIN:VEVENT\r\n' + lines.join('\r\n') + '\r\nEND:VEVENT\r\n';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Weekly soccer Tuesdays 5:30 PM Indianapolis, one week skipped, one week moved to Wednesday.
const SOCCER = vcal(
  vev(['UID:soccer-1', 'DTSTART;TZID=America/Indiana/Indianapolis:20261103T173000', 'DTEND;TZID=America/Indiana/Indianapolis:20261103T183000',
    'RRULE:FREQ=WEEKLY;BYDAY=TU', 'EXDATE;TZID=America/Indiana/Indianapolis:20261110T173000', 'SUMMARY:Soccer & snacks', 'LOCATION:Field 3']) +
  vev(['UID:soccer-1', 'RECURRENCE-ID;TZID=America/Indiana/Indianapolis:20261117T173000', 'DTSTART;TZID=America/Indiana/Indianapolis:20261118T180000',
    'DTEND;TZID=America/Indiana/Indianapolis:20261118T190000', 'SUMMARY:Soccer (moved)']));
const THANKSGIVING = vcal(vev(['UID:tg', 'DTSTART;VALUE=DATE:20261126', 'DTEND;VALUE=DATE:20261127', 'SUMMARY:Thanksgiving']));
const NOEND = vcal(vev(['UID:noend', 'DTSTART;VALUE=DATE:20261120', 'SUMMARY:Pajama day']));
// An Outlook invite: a Windows zone name, defined only by the VTIMEZONE that came with it.
const WINDOWS = vcal(vev(['UID:work', 'DTSTART;TZID=Eastern Standard Time:20261119T140000', 'DTEND;TZID=Eastern Standard Time:20261119T150000', 'SUMMARY:Budget review']),
  'BEGIN:VTIMEZONE\r\nTZID:Eastern Standard Time\r\nBEGIN:STANDARD\r\nDTSTART:16011104T020000\r\nRRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nEND:STANDARD\r\n' +
  'BEGIN:DAYLIGHT\r\nDTSTART:16010311T020000\r\nRRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n');
const FLOAT = vcal(vev(['UID:float', 'DTSTART:20261121T100000', 'DTEND:20261121T110000', 'SUMMARY:Floating brunch']));
const UTC = vcal(vev(['UID:utc', 'DTSTART:20261121T150000Z', 'DTEND:20261121T160000Z', 'SUMMARY:Call', 'STATUS:CANCELLED']));

function fakeICloud(log = []) {
  return async (url, init) => {
    const u = new URL(url);
    log.push([init.method, u.host + u.pathname, init.headers.depth, init.headers.authorization]);
    const reply = (status, body, headers = {}) => new Response(body, { status, headers });
    if (u.host === 'caldav.icloud.com' && u.pathname === '/') {
      return reply(207, ms(ok('/', '<current-user-principal><href>/123456/principal/</href></current-user-principal>')));
    }
    if (u.host === 'caldav.icloud.com' && u.pathname === '/123456/principal/') {
      return reply(301, '', { location: P + '/123456/principal/' });
    }
    if (u.host === 'p42-caldav.icloud.com' && u.pathname === '/123456/principal/') {
      return reply(207, ms(ok('/123456/principal/', '<C:calendar-home-set xmlns:C="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">' + P + '/123456/calendars/</href></C:calendar-home-set>')));
    }
    if (u.pathname === '/123456/calendars/' && init.method === 'PROPFIND') {
      return reply(207, ms(
        ok('/123456/calendars/', '<resourcetype><collection/></resourcetype>') +
        cal('/123456/calendars/home/', 'Family', '#FF2968FF') +
        cal('/123456/calendars/work/', 'Chris &amp; Work', '#FFCC00') +
        cal('/123456/calendars/tasks/', 'Reminders', '#000000', 'VTODO') +
        ok('/123456/calendars/inbox/', '<resourcetype><collection/><schedule-inbox xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype>')));
    }
    if (init.method === 'REPORT') {
      assert.match(init.body, /time-range start="\d{8}T\d{6}Z" end="\d{8}T\d{6}Z"/);
      const data = u.pathname.endsWith('/home/')
        ? [esc(SOCCER), '<![CDATA[' + THANKSGIVING + ']]>', esc(NOEND), esc(FLOAT), esc(UTC), esc('BEGIN:VCALENDAR\r\ngarbage')]
        : [esc(WINDOWS)];
      return reply(207, ms(data.map((d, i) => ok(u.pathname + i + '.ics', '<getetag>"' + i + '"</getetag><cal:calendar-data xmlns:cal="urn:ietf:params:xml:ns:caldav">' + d + '</cal:calendar-data>')).join('')));
    }
    return reply(404, 'no');
  };
}

const NOV = [new Date('2026-11-01T04:00:00Z'), new Date('2026-12-01T05:00:00Z')];

test('discovers the calendar home, follows the partition redirect, lists only event calendars', async () => {
  _reset();
  const log = [];
  const cals = await icloudCalendar(ENV, fakeICloud(log)).calendars();
  assert.deepEqual(cals.map((c) => c.summary), ['Family', 'Chris & Work']);
  assert.equal(cals[0].id, 'https://p42-caldav.icloud.com/123456/calendars/home/');
  assert.equal(cals[0].backgroundColor, '#FF2968');
  assert.equal(cals[0].foregroundColor, '#FFFFFF');
  assert.equal(cals[1].foregroundColor, '#111111'); // yellow gets dark ink
  assert.ok(log.every((l) => l[3] === 'Basic ' + btoa('me@example.com:abcd-efgh-ijkl-mnop')));
  // Cached: a second call asks iCloud nothing.
  const n = log.length;
  await icloudCalendar(ENV, fakeICloud(log)).calendars();
  assert.equal(log.length, n);
});

test('recurring series: EXDATE skipped, moved occurrence on its new day, DST handled', async () => {
  _reset();
  const src = icloudCalendar(ENV, fakeICloud());
  const [home] = await src.calendars();
  const evs = await src.events(home.id, NOV[0], NOV[1], TZ);
  const soccer = evs.filter((e) => /^Soccer/.test(e.summary));
  assert.deepEqual(soccer.map((e) => e.start.dateTime), [
    '2026-11-03T22:30:00.000Z', // 5:30 PM EST (DST ended Nov 1)
    '2026-11-18T23:00:00.000Z', // moved to Wednesday 6 PM
    '2026-11-24T22:30:00.000Z',
  ]);
  assert.equal(soccer[1].summary, 'Soccer (moved)');
  assert.equal(soccer[0].summary, 'Soccer & snacks');
  assert.equal(soccer[0].location, 'Field 3');
  assert.equal(new Set(evs.map((e) => e.id)).size, evs.length);
});

test('all-day, missing DTEND, floating, cancelled, and a broken resource', async () => {
  _reset();
  const src = icloudCalendar(ENV, fakeICloud());
  const [home] = await src.calendars();
  const evs = await src.events(home.id, NOV[0], NOV[1], TZ);
  const by = (s) => evs.find((e) => e.summary === s);
  assert.deepEqual([by('Thanksgiving').start, by('Thanksgiving').end], [{ date: '2026-11-26' }, { date: '2026-11-27' }]);
  assert.deepEqual(by('Pajama day').end, { date: '2026-11-21' });
  assert.equal(by('Floating brunch').start.dateTime, '2026-11-21T15:00:00.000Z'); // 10 AM local
  assert.equal(by('Call').status, 'cancelled');
});

test('a Windows zone name uses the VTIMEZONE sent with it', async () => {
  _reset();
  const src = icloudCalendar(ENV, fakeICloud());
  const [, work] = await src.calendars();
  const [e] = await src.events(work.id, NOV[0], NOV[1], TZ);
  assert.equal(e.start.dateTime, '2026-11-19T19:00:00.000Z');
});

test('through model.js: names, colours, cancelled dropped, columns by calendar', async () => {
  _reset();
  const src = { calendar: icloudCalendar(ENV, fakeICloud()) };
  const S = { timezone: TZ, familyCalendar: 'Family', calendars: [{ match: 'Family' }, { match: 'Chris & Work', name: 'Chris' }] };
  const r = await calendar(src, S, '2026-11-16', '2026-11-23');
  assert.deepEqual(r.calendars.map((c) => [c.name, c.family]), [['Family', true], ['Chris', false]]);
  const titles = r.events.map((e) => e.title).sort();
  assert.deepEqual(titles, ['Budget review', 'Floating brunch', 'Pajama day', 'Soccer (moved)']);
});

test('never sends the password outside iCloud', async () => {
  const seen = [];
  const evil = async (url) => { seen.push(url); return new Response('', { status: 302, headers: { location: 'https://example.com/steal' } }); };
  await assert.rejects(dav(ENV, 'PROPFIND', 'https://caldav.icloud.com/', 0, '', evil), (e) => e.service === 'icloud-host');
  assert.deepEqual(seen, ['https://caldav.icloud.com/']);
  await assert.rejects(dav(ENV, 'REPORT', 'https://icloud.com.example.net/x', 1, '', evil), (e) => e.service === 'icloud-host');
});

test('wrong app-specific password is an auth error, not a crash', async () => {
  _reset();
  const deny = async () => new Response('', { status: 401 });
  await assert.rejects(icloudCalendar(ENV, deny).calendars(), (e) => e.service === 'icloud-auth');
});

test('multistatus ignores non-200 propstats', () => {
  const r = multistatus(ms('<response><href>/a</href><propstat><prop><displayname>x</displayname></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>'));
  assert.equal(r[0].props, '');
});

test('expand: long-running daily series stays fast and in range', () => {
  const ics = vcal(vev(['UID:daily', 'DTSTART;TZID=America/Indiana/Indianapolis:20150101T070000', 'DTEND;TZID=America/Indiana/Indianapolis:20150101T073000', 'RRULE:FREQ=DAILY', 'SUMMARY:Vitamins']));
  const t = Date.now();
  const out = expand(ics, NOV[0], NOV[1], TZ);
  assert.equal(out.length, 30);
  assert.ok(Date.now() - t < 2000);
});
