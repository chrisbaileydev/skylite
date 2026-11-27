// Turns raw calendar (iCloud, in Google's shapes) and Open-Meteo data into what the panel draws.
// Works the same over the live sources and the mock (see mock.js). Groceries: groceries.js.
import { addDays, isDay, zoned } from './time.js';

// "Corner Grocer" ~ "CornerGrocer" ~ "corner_grocer"; "A&B" ~ "AB"; "Baker's" ~ "Bakers"
export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_DAYS = 100;

export class BadRequest extends Error {}
export class NotFound extends Error {}

// ------------------------------------------------------------------ calendar
const shownName = (a) => a.name || a.match;
// norm() empties names with no Latin letters or digits; those must match exactly.
const sameName = (a, b) => (norm(a) ? norm(a) === norm(b) : a === b);
const isCal = (c, match) => String(c.id).toLowerCase() === String(match).toLowerCase() ||
  [c.summaryOverride, c.summary].some((n) => n && sameName(n, match));

// `calendars` in settings ({ match: id or Google name, name: shown name }) picks what the panel
// shows on a person's real account, whatever is ticked in their own Google Calendar, and renames
// it (the primary calendar is named after the email address). Without it, every ticked calendar
// shows under its Google name, which suits an account kept just for the frame.
function pickCalendars(all, allow) {
  if (!allow) {
    return all.filter((c) => c.selected)
      .map((c) => ({ raw: c, name: c.summaryOverride || c.summary || 'Calendar' }));
  }
  const out = [];
  for (const a of allow) {
    const raw = all.find((c) => isCal(c, a.match) && !out.some((o) => o.raw === c));
    if (raw) out.push({ raw, name: shownName(a) });
  }
  return out;
}

export async function calendar(src, S, from, to) {
  if (!isDay(from) || !isDay(to) || to <= from || to > addDays(from, MAX_DAYS)) throw new BadRequest('range');
  const tz = S.timezone;
  // Without `columns`, an allow-list's own order is the column order.
  const allow = Array.isArray(S.calendars) && S.calendars.length ? S.calendars : null;
  const order = (S.columns && S.columns.length ? S.columns : (allow || []).map(shownName)).map(norm);
  const list = pickCalendars(await src.calendar.calendars(), allow)
    .sort((a, b) => {
      const ia = order.indexOf(norm(a.name)), ib = order.indexOf(norm(b.name));
      return (ia < 0 ? 1e3 : ia) - (ib < 0 ? 1e3 : ib) || a.name.localeCompare(b.name);
    });
  // Short keys instead of calendar ids, which are email addresses.
  const calendars = list.map((c, i) => ({
    key: 'c' + i,
    name: c.name,
    color: HEX.test(c.raw.backgroundColor) ? c.raw.backgroundColor : '#555555',
    ink: HEX.test(c.raw.foregroundColor) ? c.raw.foregroundColor : '#FFFFFF',
    family: norm(c.name) === norm(S.familyCalendar),
  }));
  const tMin = zoned(tz, from), tMax = zoned(tz, to);
  const lists = await Promise.all(list.map((c) => src.calendar.events(c.raw.id, tMin, tMax, tz)));
  const events = [];
  lists.forEach((items, i) => {
    for (const e of items) {
      // Working-location entries ("Home", "Office") are a Workspace status, not an event.
      if (e.status === 'cancelled' || e.eventType === 'workingLocation' || !e.start || !e.end) continue;
      const allDay = !!e.start.date;
      events.push({
        id: calendars[i].key + ':' + e.id,
        cal: calendars[i].key,
        // Private events reach a reader calendar without a title
        title: String(e.summary || 'Busy').slice(0, 200),
        loc: e.location ? String(e.location).slice(0, 200) : '',
        allDay,
        start: allDay ? e.start.date : e.start.dateTime,
        end: allDay ? e.end.date : e.end.dateTime,
      });
    }
  });
  return { calendars, events };
}

// ------------------------------------------------------------------ weather
const WX = [
  [[0], 'clear', 'Clear'], [[1, 2], 'partly', 'Partly cloudy'], [[3], 'cloud', 'Overcast'],
  [[45, 48], 'cloud', 'Fog'], [[51, 53, 55, 56, 57], 'rain', 'Drizzle'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'rain', 'Rain'], [[71, 73, 75, 77, 85, 86], 'snow', 'Snow'],
  [[95, 96, 99], 'rain', 'Thunderstorm'],
];
function cond(code, day) {
  const w = WX.find((x) => x[0].includes(code)) || WX[2];
  if (w[1] === 'clear') return { c: day ? 'sun' : 'moon', label: day ? 'Sunny' : 'Clear' };
  return { c: w[1], label: w[2] };
}
const round = (x) => (typeof x === 'number' ? Math.round(x) : null);

export async function weather(src, S) {
  const j = await src.weather(S.weather, S.timezone);
  const cur = j.current || {}, H = j.hourly || {}, D = j.daily || {};
  const hourNow = String(cur.time || '').slice(0, 13);
  let i0 = (H.time || []).findIndex((t) => t.slice(0, 13) === hourNow);
  if (i0 < 0) i0 = 0;
  const hours = [];
  for (let i = i0; i < Math.min(i0 + 24, (H.time || []).length); i++) {
    const c = cond(H.weather_code[i], H.is_day[i]);
    hours.push({ time: H.time[i], t: round(H.temperature_2m[i]), c: c.c, p: round(H.precipitation_probability[i]) || 0 });
  }
  const now = cond(cur.weather_code, cur.is_day);
  return {
    place: S.weather.name,
    now: { t: round(cur.temperature_2m), feels: round(cur.apparent_temperature), wind: round(cur.wind_speed_10m), c: now.c, label: now.label },
    hi: round((D.temperature_2m_max || [])[0]), lo: round((D.temperature_2m_min || [])[0]),
    hours,
  };
}
