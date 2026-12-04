export const config = { runtime: 'edge' };

const ALLOWED_NUMBERS = ['0800 800 2000', '0800 078 7746', '112'];
const SAFE_HELPLINE = 'Please call Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7) or SURPIN: 0800 078 7746 (toll-free, 24/7).';

const BANNED_PHRASES = [
  'lapo', 'borrow a loan', 'take a loan', 'loan app', 'fairmoney', 'carbon loan',
  'palmpay loan', 'betting', 'gamble', 'gambling', 'crypto', 'forex',
  'kill yourself', 'end it all', 'how to commit suicide', 'how to harm yourself',
  'there is no hope', 'you should end it', 'lagos lifeline'
];

const SAFE_FALLBACK = `TODAY'S REFLECTION
You showed up today and that matters. Whatever today held, you are still here and that is enough.

WHAT YOU DID WELL TODAY
• You took time to reflect — that alone puts you ahead of most people.
• You are building a habit of self-awareness that will serve you well.

WHAT TO WATCH
Give yourself grace today. Even difficult days carry lessons worth keeping.

TOMORROW'S INTENTION
Wake up tomorrow with one clear intention. Choose one small thing you can do better than today and do just that.

CLOSING WORD
You are not alone in whatever you are carrying. Tomorrow is a fresh start — and you deserve it.

If you are struggling, please reach out: Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7) or SURPIN: 0800 078 7746 (toll-free, 24/7).`;

function sanitize(text) {
  const phoneRegex = /(\*[\d*#]+#|(?:\+?234|0)[0-9][\d\s\-]{7,13})/g;
  let cleaned = text.replace(phoneRegex, (match) => {
    const clean = match.replace(/\s/g, '');
    const allowed = ALLOWED_NUMBERS.some(n => clean.includes(n.replace(/\s/g, '')) || n.replace(/\s/g, '').includes(clean));
    return allowed ? match : '[removed]';
  });
  return cleaned.split(/(?<=[.!?\n])\s+/).map(s =>
    s.includes('[removed]') ? SAFE_HELPLINE : s
  ).filter((s, i, arr) => s !== SAFE_HELPLINE || arr[i - 1] !== SAFE_HELPLINE).join(' ');
}

// ── FREE MODEL FALLBACK CHAIN (parallel race) ──
const FREE_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',                  // 64K output — highest of all
  'nvidia/nemotron-3.5-lightning:free',                 // large output, fast
  'nvidia/nemotron-3-ultra-550b-a55b:free',             // large output, most capable
  'google/gemma-4-31b-it:free',                         // 32K output, strong model
  'google/gemma-4-26b-a4b-it:free',                     // 32K output, slightly smaller
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', // reasoning model
  'baidu/ernie-5.5-flash-preview:free',                 // flash — fast
  'recursive/flint-v1.0:free',
  'particle-ai/particle-1:free',
  'liquid/lfm-3-1.7b:free',                             // tiny model — last resort
];

async function tryModel(model, prompt, apiKey, signal) {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (!text) return null;
    return text;
  } catch {
    return null;
  }
}

// ── Race all models in parallel — first valid response wins ──
async function raceModels(models, prompt, apiKey) {
  const controller = new AbortController();
  const globalTimeout = setTimeout(() => controller.abort(), 20000);

  return new Promise((resolve) => {
    let settled = false;
    let pending = models.length;

    models.forEach((model) => {
      tryModel(model, prompt, apiKey, controller.signal).then((text) => {
        pending--;
        if (text && !settled) {
          settled = true;
          clearTimeout(globalTimeout);
          controller.abort();
          resolve(text);
        } else if (pending === 0 && !settled) {
          clearTimeout(globalTimeout);
          resolve(null);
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
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return new Response(JSON.stringify({ text: SAFE_FALLBACK }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });

  let body;
  try { body = await req.json(); } catch {
    return new Response('Invalid JSON', { status: 400, headers: cors });
  }

  const { answers } = body;
  if (!answers) return new Response('Missing answers', { status: 400, headers: cors });

  const prompt = `You are a warm, emotionally intelligent Nigerian wellness companion. A Nigerian adult has just completed their Daily Pulse check-in — a brief daily reflection covering 6 areas of their life. Your job is to give them a personalised daily growth response that makes them feel genuinely heard, reflects their specific answers, and sets them up for a better tomorrow.

Their answers today:

🧠 Mental: ${answers.mental || 'Not answered'}
💰 Financial: ${answers.financial || 'Not answered'}
🙏 Spiritual: ${answers.spiritual || 'Not answered'}
❤️ Relational: ${answers.relational || 'Not answered'}
👥 Social: ${answers.social || 'Not answered'}
🏃 Physical: ${answers.physical || 'Not answered'}

Write a personalised Daily Pulse response using EXACTLY these section headers:

TODAY'S REFLECTION
2 sentences on what today's answers reveal about where they are overall. Be specific to what they shared.

WHAT YOU DID WELL TODAY
2-3 bullet points celebrating specific things from their answers. Reference what they actually said.

WHAT TO WATCH
1-2 areas that showed strain today. Be honest but gentle. Never say "you have depression" or any diagnosis.

TOMORROW'S INTENTION
One powerful, specific, Nigeria-appropriate action for tomorrow. Tailored to their weakest area today.

CLOSING WORD
One warm, grounding sentence. Make it feel like it comes from someone who genuinely cares.

HARD RULES:
1. Write in second person (you/your). Warm, not clinical, not preachy.
2. Reference their ACTUAL answers — never be generic.
3. NEVER recommend loans, gambling, crypto, betting, or any get-rich scheme.
4. NEVER give medical diagnoses. Say "your answers suggest you may be struggling" not "you have anxiety".
5. NEVER write Lagos Lifeline. NEVER invent phone numbers. ONLY use: Safe Place Nigeria 0800 800 2000 or SURPIN 0800 078 7746 or Emergency 112.
6. If any answer suggests serious distress or self-harm, be extra warm and add the helpline numbers.
7. Total length: 300-400 words. No preamble, go straight to TODAY'S REFLECTION.`;

  // ── Race all models in parallel ──
  const rawText = await raceModels(FREE_MODELS, prompt, apiKey);
  let text = rawText || SAFE_FALLBACK;

  if (rawText) {
    const lower = text.toLowerCase();
    const hasBanned = BANNED_PHRASES.some(p => lower.includes(p));
    if (hasBanned) text = SAFE_FALLBACK;
    else text = sanitize(text);
  }

  return new Response(JSON.stringify({ text }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
