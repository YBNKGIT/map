import { NextResponse } from "next/server";

const WMO_LABELS: Record<number, string> = {
  0: "Clear",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Fog",
  51: "Light drizzle",
  53: "Drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  80: "Rain showers",
  95: "Thunderstorm",
};

export async function GET() {
  const owKey = (process.env.OPENWEATHER_KEY || "").trim();
  if (owKey) {
    try {
      const r = await fetch(
        `https://api.openweathermap.org/data/2.5/weather?lat=13.068&lon=80.268&units=metric&appid=${encodeURIComponent(owKey)}`,
        { next: { revalidate: 600 }, signal: AbortSignal.timeout(8000) }
      );
      if (r.ok) {
        const d = await r.json();
        const temp = typeof d?.main?.temp === "number" ? Math.round(d.main.temp) : null;
        return NextResponse.json(
          {
            source: "OpenWeatherMap",
            tempC: temp,
            humidity: d?.main?.humidity ?? null,
            condition: d?.weather?.[0]?.description || "Clear",
            rain1hMm: d?.rain?.["1h"] ?? 0,
          },
          { headers: { "Cache-Control": "public, max-age=300" } }
        );
      }
    } catch {
      // fall through to zero-key Open-Meteo
    }
  }

  try {
    const r = await fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=13.068&longitude=80.268&current=temperature_2m,relative_humidity_2m,precipitation,weather_code",
      { next: { revalidate: 600 }, signal: AbortSignal.timeout(8000) }
    );
    if (r.ok) {
      const d = await r.json();
      const c = d.current || {};
      const code = typeof c.weather_code === "number" ? c.weather_code : -1;
      return NextResponse.json(
        {
          source: "Open-Meteo",
          tempC: typeof c.temperature_2m === "number" ? Math.round(c.temperature_2m) : null,
          humidity: c.relative_humidity_2m ?? null,
          condition: WMO_LABELS[code] || ((c.precipitation ?? 0) > 0 ? "Light rain" : "Clear"),
          rain1hMm: c.precipitation ?? 0,
        },
        { headers: { "Cache-Control": "public, max-age=300" } }
      );
    }
  } catch {
    // unavailable
  }

  return NextResponse.json(
    { source: "unavailable", tempC: null, humidity: null, condition: "—", rain1hMm: 0 },
    { headers: { "Cache-Control": "no-store" } }
  );
}
