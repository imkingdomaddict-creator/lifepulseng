export const config = { runtime: 'edge' };

const ALLOWED_NUMBERS = ['0800 800 2000', '0800 078 7746', '112'];
const SAFE_HELPLINE = 'If you need urgent support, please call Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7) or SURPIN: 0800 078 7746 (toll-free, 24/7).';

const BANNED_PHRASES = [
  'lapo', 'borrow a loan', 'take a loan', 'loan app', 'fairmoney', 'carbon loan',
  'palmpay loan', 'betting', 'gamble', 'gambling', 'crypto', 'forex',
  'kill yourself', 'end it all', 'how to commit suicide', 'how to harm yourself',
  'there is no hope', 'you should end it', 'lagos lifeline'
];

const SAFE_FALLBACK = `Thank you for sharing tonight — I read every word you wrote.

I was not able to generate a fully personalised response right now due to a temporary service issue, but please know this: the fact that you showed up and reflected on your day is already a powerful act of self-care.

Whatever today held — the wins, the struggles, the quiet moments — you made it through. That matters.

Come back tomorrow and try again. Your streak is saved and your entry is recorded. Sleep well tonight.

You are not alone. If you ever feel overwhelmed, please reach out: Safe Place Nigeria: 0800 800 2000 (toll-free, 24/7).`;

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

// Use streaming so Vercel does not time out waiting for full response
const MODELS = [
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

  const { answer } = body;
  if (!answer) return new Response('Missing answer', { status: 400 });

  const prompt = `You are a warm, caring, emotionally intelligent companion named LifePulse. A Nigerian adult has just shared how their day went tonight as part of their nightly mental health check-in. Your job is to respond like a genuinely caring friend who truly listened — not a therapist, not a robot, but someone who deeply cares about their wellbeing.

What they shared tonight:
"${answer}"

Write a warm, personal, detailed response that:
1. Shows you truly heard and understood what they shared — reference specific things they said
2. Validates their feelings — whether the day was good, hard, or mixed
3. Gives them genuine hope and encouragement for tomorrow
4. Reminds them that they are capable of their dreams and that consistency and hope are the foundations of a productive life
5. Ends with a warm, grounding closing line that makes them feel seen and not alone

TONE: Warm, human, like a trusted friend. Not clinical. Not preachy. Not generic. Second person (you/your).

HARD RULES:
- NEVER recommend loans, gambling, crypto, betting, or any get-rich scheme
- NEVER give a medical diagnosis
- NEVER write Lagos Lifeline or invent phone numbers
- ONLY use these numbers if needed: Safe Place Nigeria 0800 800 2000 or SURPIN 0800 078 7746 or Emergency 112
- If their answer suggests serious distress or self-harm thoughts, be extra gentle and add the helpline numbers
- Do NOT start with "I" — start with something warm like "What you shared..." or "Tonight..." or "Reading what you wrote..."
- Length: 200-300 words. Genuine and personal. NO reasoning or thinking text — go straight to the response.`;

  // Try each model with streaming
  for (const model of MODELS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 28000);

    try {
      const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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
          max_tokens: 800,
          stream: true,
          messages: [{ role: 'user', content: prompt }],
        }),
      });

      clearTimeout(timeout);

      if (!upstream.ok) {
        if (upstream.status === 429) {
          return new Response(JSON.stringify({ error: 'rate_limit' }), {
            status: 429, headers: { 'Content-Type': 'application/json', ...cors }
          });
        }
        continue; // try next model
      }

      // Stream and collect full text
      const reader = upstream.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let fullText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;
          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) fullText += delta;
          } catch {}
        }
      }

      if (!fullText || fullText.trim().length < 20) continue; // too short, try next

      // Safety filters
      const lower = fullText.toLowerCase();
      const hasBanned = BANNED_PHRASES.some(p => lower.includes(p));
      const finalText = hasBanned ? SAFE_FALLBACK : sanitize(fullText);

      return new Response(JSON.stringify({ text: finalText }), {
        headers: { 'Content-Type': 'application/json', ...cors }
      });

    } catch {
      clearTimeout(timeout);
      continue; // try next model
    }
  }

  // All models failed
  return new Response(JSON.stringify({ text: SAFE_FALLBACK }), {
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}
