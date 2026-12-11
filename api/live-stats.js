export const config = { runtime: 'edge' };

function dayKey(resetHour) {
  const d = new Date(Date.now() + 3600000);
  if (d.getUTCHours() < resetHour) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export default async function handler(req) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  const json = (o) => new Response(JSON.stringify(o), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors }
  });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return json({ assessments: 0, pulses: 0 });

  const h = { apikey: key, Authorization: `Bearer ${key}` };
  const one = async (table, date) => {
    try {
      const r = await fetch(`${url}/rest/v1/${table}?date=eq.${date}&select=count`, { headers: h });
      if (!r.ok) return 0;
      const rows = await r.json();
      return rows[0]?.count || 0;
    } catch { return 0; }
  };

  const [assessments, pulses] = await Promise.all([
    one('daily_usage', dayKey(1)),      // full assessments: day resets 1 AM WAT
    one('daily_pulse_usage', dayKey(10)) // daily pulse: day resets 10 AM WAT (streak grace period)
  ]);
  return json({ assessments, pulses });
}
