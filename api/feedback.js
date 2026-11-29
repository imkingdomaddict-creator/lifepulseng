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

// ── FREE MODEL FALLBACK CHAIN (tried in order) ──
const FREE_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',                  // 64K output — highest of all
  'nvidia/nemotron-3.5-lightning:free',                 // large output, fast
  'nvidia/nemotron-3-ultra-550b-a55b:free',             // large output, most capable
  'google/gemma-4-31b-it:free',                         // 32K output, strong model
  'google/gemma-4-26b-a4b-it:free',                     // 32K output, slightly smaller
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', // reasoning model
  'baidu/ernie-5.5-flash-preview:free',                 // flash — fast but lower output
  'recursive/flint-v1.0:free',
  'particle-ai/particle-1:free',
  'liquid/lfm-3-1.7b:free',                             // tiny model — last resort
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
  const phoneRegex = /(\*[\d*#]+#|(?:\+?234|0)[0-9][\d\s\-]{7,13})/g;
  return text.replace(phoneRegex, (match) => {
    const clean = match.replace(/\s/g, '');
    const isAllowed = ALLOWED_NUMBERS.some(n => {
      const cleanAllowed = n.replace(/\s/g, '');
      return clean.includes(cleanAllowed) || cleanAllowed.includes(clean);
    });
    if (isAllowed) return match;
    return '[number removed]';
  });
}

function sanitizeSentences(text) {
  const sentences = text.split(/(?<=[.!?\n])\s+/);
  const cleaned = sentences.map(sentence => {
    if (sentence.includes('[number removed]')) {
      return SAFE_HELPLINE_REPLACEMENT;
    }
    return sentence;
  });
  const deduped = cleaned.filter((s, i) =>
    s !== SAFE_HELPLINE_REPLACEMENT || cleaned[i - 1] !== SAFE_HELPLINE_REPLACEMENT
  );
  return deduped.join(' ');
}

function applySafetyFilters(text) {
  const lower = text.toLowerCase();
  const hasBanned = BANNED_PHRASES.some(phrase => lower.includes(phrase.toLowerCase()));
  if (hasBanned) return SAFE_FALLBACK;
  text = sanitizePhoneNumbers(text);
  text = sanitizeSentences(text);
  return text;
}

// ── Try a single model, return text on success or null on failure ──
async function tryModel(model, messages, apiKey, signal) {
  try {
    const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://lifepulseng.vercel.app',
        'X-Title': 'LifePulse NG',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4000,
        stream: false,
        messages,
      }),
    });

    if (!upstream.ok) return null;

    const data = await upstream.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) return null;

    return text;
  } catch {
    return null;
  }
}

// ── Race all models in parallel — first valid response wins ──
async function raceModels(models, messages, apiKey) {
  const controller = new AbortController();
  const globalTimeout = setTimeout(() => controller.abort(), 20000); // 20s total

  return new Promise((resolve) => {
    let settled = false;
    let pending = models.length;

    models.forEach((model) => {
      tryModel(model, messages, apiKey, controller.signal).then((text) => {
        pending--;
        if (text && !settled) {
          settled = true;
          clearTimeout(globalTimeout);
          controller.abort(); // cancel remaining requests
          resolve(text);
        } else if (pending === 0 && !settled) {
          clearTimeout(globalTimeout);
          resolve(null); // all failed
        }
      });
    });
  });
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

  // ── Race all models in parallel — fastest valid response wins ──
  const rawText = await raceModels(FREE_MODELS, body.messages, apiKey);

  // ── All models failed — use static safe fallback ──
  const text = rawText ? applySafetyFilters(rawText) : SAFE_FALLBACK;

  return new Response(JSON.stringify({ text }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
