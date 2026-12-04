export const config = { runtime: 'edge' };

function getWATDate() {
  const now = new Date();
  const wat = new Date(now.getTime() + 60 * 60 * 1000);
  if (wat.getUTCHours() < 1) wat.setUTCDate(wat.getUTCDate() - 1);
  return wat.toISOString().slice(0, 10);
}

export default async function handler(req) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return new Response(JSON.stringify({ ok: true }), {
      headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  const headers = {
    'apikey': supabaseKey,
    'Authorization': `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    'Prefer': 'return=minimal',
  };

  const today = getWATDate();

  // Upsert daily pulse counter using RPC
  await fetch(`${supabaseUrl}/rest/v1/rpc/increment_pulse_usage`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_date: today }),
  });

  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
