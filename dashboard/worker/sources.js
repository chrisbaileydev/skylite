// Shared error type and the Open-Meteo source. iCloud Calendar lives in icloud.js.
// Each call goes straight to the service; nothing is cached beyond short-lived
// tokens and ids in this isolate's memory.

export class Upstream extends Error {
  constructor(service, status) {
    super(service + ' ' + status);
    this.service = service;
    this.status = status;
  }
}

// ------------------------------------------------------------------ Open-Meteo
export async function openMeteo(w, tz) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(w.latitude), longitude: String(w.longitude), timezone: tz,
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
    daily: 'temperature_2m_max,temperature_2m_min',
    forecast_days: '2', wind_speed_unit: 'kmh', temperature_unit: 'celsius',
  });
  const r = await fetch(url);
  if (!r.ok) throw new Upstream('open-meteo', r.status);
  return r.json();
}
