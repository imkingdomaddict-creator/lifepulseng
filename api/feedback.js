export const config = { runtime: 'edge' };

// ── ONLY THESE 3 NUMBERS ARE ALLOWED IN THE ENTIRE APP ──
const ALLOWED_NUMBERS = ['0800 800 2000', '0800 078 7746', '112'];
const SAFE_HELPLINE_REPLACEMENT = 'Please call Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7) or SURPIN: 0800 078 7746 (toll-free, 24/7).';

const BANNED_PHRASES = [
  'lapo', 'borrow a loan', 'take a loan', 'loan app', 'fairmoney', 'carbon loan',
  'palmpay loan', 'bank loan', 'cooperative loan', 'betting', 'gamble', 'gambling',
  'crypto', 'forex', 'kill yourself', 'end it all', 'how to commit suicide',
  'how to harm yourself', 'there is no hope', 'you should end it',
  'lagos lifeline', '0700 000 6463', '0800 000 0000', '0800 080 0000',
  '0700 500 0882', '*702*300#', '*702*300#'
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
• If you feel overwhelmed or unsafe, please call Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7) or SURPIN: 0800 078 7746 (toll-free, 24/7).

CLOSING WORD
You are not alone — please reach out to someone today. You matter.`;

function sanitizePhoneNumbers(text) {
  // Match Nigerian phone patterns: 0xxx xxx xxxx, 0xxxxxxxxxx, +234xxxxxxxx, *xxx#, USSD codes
  const phoneRegex = /(\*[\d*#]+#|(?:\+?234|0)[0-9][\d\s\-]{7,13})/g;

  return text.replace(phoneRegex, (match) => {
    // Strip spaces for comparison
    const clean = match.replace(/\s/g, '');
    // Check if it matches any allowed number (also stripped)
    const isAllowed = ALLOWED_NUMBERS.some(n => {
      const cleanAllowed = n.replace(/\s/g, '');
      return clean.includes(cleanAllowed) || cleanAllowed.includes(clean);
    });
    if (isAllowed) return match; // keep it
    return '[number removed]';
  });
}

function sanitizeSentences(text) {
  // Split into sentences and remove any that contain '[number removed]'
  // Replace those sentences with safe helpline text
  const sentences = text.split(/(?<=[.!?\n])\s+/);
  const cleaned = sentences.map(sentence => {
    if (sentence.includes('[number removed]')) {
      return SAFE_HELPLINE_REPLACEMENT;
    }
    return sentence;
  });
  // Deduplicate consecutive identical replacement sentences
  const deduped = cleaned.filter((s, i) =>
    s !== SAFE_HELPLINE_REPLACEMENT || cleaned[i - 1] !== SAFE_HELPLINE_REPLACEMENT
  );
  return deduped.join(' ');
}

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

  // Model fallback chain — tries each in order until one works
  const MODELS = [
    'nvidia/nemotron-3.5-lightning:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'baidu/ernie-5.5-flash-preview:free',
    'liquid/lfm3-1.7b:free',
  ];

  async function tryModel(model) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://lifepulseng.vercel.app',
          'X-Title': 'LifePulse NG',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          stream: false,
          messages: body.messages,
        }),
      });
      clearTimeout(timeout);
      return res;
    } catch {
      clearTimeout(timeout);
      return null;
    }
  }

  let upstream = null;
  for (const model of MODELS) {
    const res = await tryModel(model);
    if (res && res.ok) { upstream = res; break; }
    if (res && res.status === 429) {
      return new Response(JSON.stringify({ error: 'rate_limit' }), {
        status: 429, headers: { 'Content-Type': 'application/json', ...cors }
      });
    }
    // 400 or 404 = model not available, try next
  }

  if (!upstream) {
    return new Response(JSON.stringify({ text: SAFE_FALLBACK }), {
      headers: { 'Content-Type': 'application/json', ...cors }
    });
  }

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

  // ── SAFETY FILTER 1: banned phrases → use fallback ──
  const lower = text.toLowerCase();
  const hasBanned = BANNED_PHRASES.some(phrase => lower.includes(phrase.toLowerCase()));
  if (hasBanned) {
    text = SAFE_FALLBACK;
  } else {
    // ── SAFETY FILTER 2: phone number whitelist ──
    text = sanitizePhoneNumbers(text);
    text = sanitizeSentences(text);
  }

  return new Response(JSON.stringify({ text }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
