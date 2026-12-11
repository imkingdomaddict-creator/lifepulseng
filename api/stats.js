export const config = { runtime: 'edge' };

function dayKey(resetHour, offset = 0) {
  const d = new Date(Date.now() + 3600000);
  if (d.getUTCHours() < resetHour) d.setUTCDate(d.getUTCDate() - 1);
  d.setUTCDate(d.getUTCDate() + offset);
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

  let body = {};
  try { body = await req.json(); } catch {}
  const stored = (process.env.ADMIN_PASSWORD || '').trim();
  if (!stored || String(body.password || '').trim() !== stored) return json({ error: 'Unauthorized' }, 401);

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return json({ error: 'Supabase not configured' }, 500);
  const h = { apikey: key, Authorization: `Bearer ${key}` };

  // Pages through results so totals are not capped at 1,000 rows
  async function getAll(path, required) {
    let out = [];
    for (let off = 0; off < 10000; off += 1000) {
      const r = await fetch(`${url}/rest/v1/${path}&limit=1000&offset=${off}`, { headers: h });
      if (!r.ok) { if (required) throw new Error(await r.text()); return out; }
      const part = await r.json();
      out = out.concat(part);
      if (part.length < 1000) break;
    }
    return out;
  }

  let rows;
  try { rows = await getAll('assessments?select=*&order=created_at.desc', true); }
  catch (e) { return json({ error: 'Supabase error', detail: String(e.message || e) }, 500); }

  const [aToday, pulseRows, devices] = await Promise.all([
    getAll(`daily_usage?select=count&date=eq.${dayKey(1)}`),
    getAll('daily_pulse_usage?select=date,count&order=date.desc'),
    getAll('pulse_devices?select=last_checkin,streak,total_checkins&order=device_id'),
  ]);

  // Full assessments
  const domains = ['mental', 'financial', 'spiritual', 'relational', 'social', 'physical'];
  const averages = {};
  domains.forEach(d => {
    const v = rows.filter(r => r[d] !== null).map(r => r[d]);
    averages[d] = v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
  });
  const overallAvg = Math.round(domains.reduce((s, d) => s + averages[d], 0) / domains.length);
  const monthly = {};
  rows.forEach(r => {
    const d = new Date(r.created_at);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthly[k] = (monthly[k] || 0) + 1;
  });

  // Daily Pulse
  const pulseToday = pulseRows.find(r => r.date === dayKey(10))?.count || 0;
  let pulseTotal = 0;
  const pulseMonthly = {};
  pulseRows.forEach(r => {
    pulseTotal += r.count || 0;
    const k = (r.date || '').slice(0, 7);
    if (k) pulseMonthly[k] = (pulseMonthly[k] || 0) + (r.count || 0);
  });

  // Consistency (anonymous devices)
  const yest = dayKey(10, -1), week = dayKey(10, -6);
  const live = devices.filter(d => d.last_checkin >= yest);
  const consistency = {
    uniqueDevices: devices.length,
    active7: devices.filter(d => d.last_checkin >= week).length,
    returning: devices.filter(d => d.total_checkins >= 2).length,
    streak3: live.filter(d => d.streak >= 3).length,
    streak7: live.filter(d => d.streak >= 7).length,
    streak30: live.filter(d => d.streak >= 30).length,
  };

  return json({
    total: rows.length, averages, overallAvg, monthly,
    assessmentsToday: aToday[0]?.count || 0,
    pulseTotal, pulseMonthly, pulseToday, consistency,
  });
}
