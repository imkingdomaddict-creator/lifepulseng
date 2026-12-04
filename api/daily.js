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

const MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'baidu/ernie-5.5-flash-preview:free',
  'liquid/lfm3-1.7b:free',
];

export default async function handler(req) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return new Response(JSON.stringify({ text: SAFE_FALLBACK }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });

  let body;
  try { body = await req.json(); } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const { answers } = body;
  if (!answers) return new Response('Missing answers', { status: 400 });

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
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      clearTimeout(timeout);
      return res;
    } catch { clearTimeout(timeout); return null; }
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
  }

  if (!upstream) return new Response(JSON.stringify({ text: SAFE_FALLBACK }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });

  const data = await upstream.json();
  let text = data.choices?.[0]?.message?.content || SAFE_FALLBACK;

  const lower = text.toLowerCase();
  const hasBanned = BANNED_PHRASES.some(p => lower.includes(p));
  if (hasBanned) text = SAFE_FALLBACK;
  else text = sanitize(text);

  return new Response(JSON.stringify({ text }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
