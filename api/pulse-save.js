export const config = { runtime: 'edge' };

// A "Daily Pulse day" runs 10:00 AM to 10:00 AM WAT, matching the streak grace period in the app
function pulseDate() {
  const d = new Date(Date.now() + 3600000);
  if (d.getUTCHours() < 10) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export default async function handler(req) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  const json = (o, s = 200) => new Response(JSON.stringify(o), {
    status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors }
  });

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return json({ ok: false, error: 'Supabase not configured' }, 500);

  let b = {};
  try { b = await req.json(); } catch {}
  const deviceId = typeof b.deviceId === 'string' ? b.deviceId.slice(0, 64) : '';
  const streak = Math.max(1, Math.min(parseInt(b.streak) || 1, 400));
  const date = pulseDate();

  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const rpc = (name, args) => fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers, body: JSON.stringify(args)
  });

  let firstError = '';
  if (deviceId) {
    const r = await rpc('record_pulse', { p_date: date, p_device: deviceId, p_streak: streak });
    if (r.ok) return json({ ok: true, method: 'record_pulse', count: await r.json() });
    firstError = await r.text();
  }

  // Fallback: daily total only (no device tracking)
  const r2 = await rpc('increment_pulse_usage', { p_date: date });
  if (r2.ok) return json({ ok: true, method: 'increment_pulse_usage', warning: firstError || undefined });
  return json({ ok: false, error: await r2.text(), firstError }, 500);
}
