export const config = { runtime: 'edge' };

const DAILY_LIMIT = 50;

function getWATDate() {
  const now = new Date();
  const wat = new Date(now.getTime() + 60 * 60 * 1000);
  const resetHour = 1;
  if (wat.getUTCHours() < resetHour) {
    wat.setUTCDate(wat.getUTCDate() - 1);
  }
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
    return new Response(JSON.stringify({ error: 'Supabase not configured' }), {
      status: 500, headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  let body;
  try { body = await req.json(); } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const { scores, debug } = body;

  const headers = {
    'apikey': supabaseKey,
    'Authorization': `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
  };

  const today = getWATDate();

  // Check current count
  const checkRes = await fetch(
    `${supabaseUrl}/rest/v1/daily_usage?date=eq.${today}&select=count`,
    { headers }
  );
  const checkText = await checkRes.text();
  let currentCount = 0;
  try {
    const rows = JSON.parse(checkText);
    currentCount = rows[0]?.count || 0;
  } catch {}

  if (currentCount >= DAILY_LIMIT && !debug) {
    return new Response(JSON.stringify({ error: 'daily_limit_reached' }), {
      status: 429, headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  // Save assessment scores (skip in debug mode)
  let assessmentResult = 'skipped';
  if (!debug && scores) {
    const aRes = await fetch(`${supabaseUrl}/rest/v1/assessments`, {
      method: 'POST',
      headers: { ...headers, 'Prefer': 'return=minimal' },
      body: JSON.stringify({
        mental: scores.mental ?? null,
        financial: scores.financial ?? null,
        spiritual: scores.spiritual ?? null,
        relational: scores.relational ?? null,
        social: scores.social ?? null,
        physical: scores.physical ?? null,
        overall: scores.overall ?? null,
      }),
    });
    assessmentResult = `${aRes.status}`;
  }

  // Call RPC function
  const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/increment_daily_usage`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_date: today }),
  });
  const rpcText = await rpcRes.text();

  // If RPC fails, fall back to manual upsert
  let newCount = currentCount + 1;
  if (!rpcRes.ok) {
    // Fallback: try direct upsert
    const upsertRes = await fetch(`${supabaseUrl}/rest/v1/daily_usage`, {
      method: 'POST',
      headers: { ...headers, 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ date: today, count: newCount }),
    });
    const upsertText = await upsertRes.text();

    return new Response(JSON.stringify({
      ok: false,
      rpcStatus: rpcRes.status,
      rpcError: rpcText,
      upsertStatus: upsertRes.status,
      upsertResult: upsertText,
      assessmentResult,
      today,
      currentCount,
    }), { headers: { 'Content-Type': 'application/json', ...cors } });
  }

  try { newCount = parseInt(rpcText) || newCount; } catch {}

  return new Response(JSON.stringify({
    ok: true,
    count: newCount,
    limit: DAILY_LIMIT,
    assessmentResult,
    rpcStatus: rpcRes.status,
  }), { headers: { 'Content-Type': 'application/json', ...cors } });
}
