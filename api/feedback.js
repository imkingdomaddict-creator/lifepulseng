export const config = { runtime: 'edge' };

const BANNED_PHRASES = [
  'lapo', 'borrow a loan', 'take a loan', 'loan app', 'fairmoney', 'carbon loan',
  'palmpay loan', 'bank loan', 'cooperative loan', 'betting', 'gamble', 'gambling',
  'crypto', 'forex', 'kill yourself', 'end it all', 'how to commit suicide',
  'how to harm yourself', 'there is no hope', 'you should end it'
];

const SAFE_FALLBACK = `OVERALL PICTURE
Your answers show you are carrying real weight right now. That takes courage to face honestly.

STRENGTHS
• You showed up and completed this assessment — that matters.
• Reaching out for support, even digitally, is a sign of strength.

NEEDS ATTENTION
• Your wellbeing in one or more areas needs gentle, steady support right now.

NEXT STEPS
• Talk to someone you trust today — a friend, family member, or pastor.
• Take one small physical step: drink water, step outside for 10 minutes, write 3 things you are grateful for.
• If you feel overwhelmed or unsafe, please call for help immediately:
  - Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7)
  - SURPIN: 0800 078 7746 (toll-free, 24/7)
  - Emergency: 112

CLOSING WORD
You are not alone — please reach out to someone today. You matter.`;

export default async function handler(req) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405, headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'API key not configured' }), {
      status: 500, headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  let body;
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400, headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://lifepulseng.vercel.app',
      'X-Title': 'LifePulse NG',
    },
    body: JSON.stringify({
      model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
      max_tokens: 4000,
      stream: false,
      messages: body.messages,
    }),
  });

  if (!upstream.ok) {
    if (upstream.status === 429) {
      return new Response(JSON.stringify({ error: 'rate_limit' }), {
        status: 429, headers: { 'Content-Type': 'application/json', ...cors }
      });
    }
    const err = await upstream.text();
    return new Response(JSON.stringify({ error: 'Upstream error', detail: err }), {
      status: upstream.status, headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

  const data = await upstream.json();
  let text = data.choices?.[0]?.message?.content || SAFE_FALLBACK;

  // Safety filter — check for banned phrases
  const lower = text.toLowerCase();
  const hasBanned = BANNED_PHRASES.some(phrase => lower.includes(phrase.toLowerCase()));
  if (hasBanned) text = SAFE_FALLBACK;

  return new Response(JSON.stringify({ text }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
