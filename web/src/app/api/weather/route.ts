import { NextResponse } from "next/server";

export async function GET() {
  const owKey = (process.env.OPENWEATHER_KEY || "").trim();
  if (owKey) {
    try {
      const r = await fetch(
        `https://api.openweathermap.org/data/2.5/weather?lat=13.068&lon=80.268&units=metric&appid=${encodeURIComponent(owKey)}`,
        { next: { revalidate: 600 } }
      );
      if (r.ok) {
        const d = await r.json();
        return NextResponse.json({
          source: "OpenWeatherMap",
          tempC: Math.round(d.main.temp),
          humidity: d.main.humidity,
          condition: d.weather?.[0]?.description || "Clear",
          rain1hMm: d.rain?.["1h"] ?? 0,
        });
      }
    } catch {
      // fall through to zero-key Open-Meteo
    }
  }

  // Zero-key live Chennai weather fallback via Open-Meteo
  try {
    const r = await fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=13.068&longitude=80.268&current=temperature_2m,relative_humidity_2m,precipitation",
      { next: { revalidate: 600 } }
    );
    if (r.ok) {
      const d = await r.json();
      const c = d.current || {};
      return NextResponse.json({
        source: "Open-Meteo",
        tempC: typeof c.temperature_2m === "number" ? Math.round(c.temperature_2m) : null,
        humidity: c.relative_humidity_2m ?? null,
        condition: (c.precipitation ?? 0) > 0 ? "Light rain" : "Live",
        rain1hMm: c.precipitation ?? 0,
      });
    }
  } catch {
    // ignore
  }

  return NextResponse.json({ source: "unavailable", tempC: null, humidity: null, condition: "—" });
}
