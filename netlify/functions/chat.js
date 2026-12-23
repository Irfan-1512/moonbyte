// Chat endpoint. Keys stay in Netlify env vars: GROQ_API_KEY (needed), OPENROUTER_API_KEY (optional, search).
const MAX_MESSAGES = 12;     // newest messages kept
const MAX_CHARS = 8000;      // per message / system prompt
const MAX_TOTAL = 30000;     // all text together

const json = (body, status = 200) => new Response(JSON.stringify({
  ...body,
  nextStep: (typeof body?.nextStep === 'string' && body.nextStep.trim())
    ? body.nextStep.trim()
    : 'Continue',
}), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export default async (req) => {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON in request body.' }, 400); }

  const systemPrompt = text(body?.systemPrompt, MAX_CHARS);
  const searchQuery = text(body?.searchQuery, 200);
  const messages = (Array.isArray(body?.messages) ? body.messages : [])
    .slice(-MAX_MESSAGES)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .map((m) => ({ role: m.role, content: text(m.content, MAX_CHARS) }));

  const total = messages.reduce((n, m) => n + m.content.length, systemPrompt.length + searchQuery.length);
  if (total > MAX_TOTAL) {
    return json({ error: 'Too long.', reply: 'That is too long for me to handle in one go. Please shorten it. 🌙', nextStep: 'Shorten & Retry' }, 413);
  }

  try {
    // 1. Search request: try OpenRouter first, fall back to Groq
    const orKey = Netlify.env.get('OPENROUTER_API_KEY');
    if (searchQuery && orKey) {
      try {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${orKey}`,
            'HTTP-Referer': 'https://moonbyte-ai.netlify.app',
            'X-Title': 'Moonbyte',
          },
          body: JSON.stringify({
            model: 'openrouter/free',
            messages: [{ role: 'user', content: `Search for: ${searchQuery}. Give me a clear, concise answer in 2-3 sentences.` }],
          }),
          signal: AbortSignal.timeout(20000),
        });
        const d = await r.json();
        if (r.ok && d.choices?.[0]) {
          return json({
            reply: `🔍 **Search Result:**\n\n${d.choices[0].message.content}`,
            nextStep: 'Continue',
          });
        }
        console.warn('OpenRouter odd reply, falling back to Groq');
      } catch (err) {
        console.warn('OpenRouter failed, falling back to Groq:', err.message);
      }
    }

    // 2. Main Groq reply
    const groqKey = Netlify.env.get('GROQ_API_KEY');
    if (!groqKey) {
      return json({
        error: 'Missing GROQ_API_KEY.',
        reply: 'Configuration error: GROQ_API_KEY is not set on the server.',
        nextStep: 'Retry',
      }, 500);
    }
    const groqMessages = [...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []), ...messages];
    if (searchQuery && !messages.length) groqMessages.push({ role: 'user', content: `Search for information on: ${searchQuery}` });
    if (!groqMessages.some((m) => m.role === 'user')) return json({ error: 'No message.' }, 400);

    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
      body: JSON.stringify({ model: 'openai/gpt-oss-120b', messages: groqMessages, max_tokens: 4000 }),
      signal: AbortSignal.timeout(50000),
    });
    const d = await r.json();
    if (!r.ok || !d.choices?.[0]) {
      console.error('Groq error:', JSON.stringify(d));
      return json({
        error: d.error?.message || 'Groq service error',
        reply: 'Sorry Irfan, I ran into an issue connecting to the AI server. Please try again! 🌙',
        nextStep: 'Retry',
      }, r.status || 502);
    }
    return json({
      reply: d.choices[0].message.content,
      nextStep: 'Continue',
    });
  } catch (err) {
    console.error('Function exception:', err);
    return json({
      error: 'Server error',
      reply: 'Sorry Irfan, an unexpected server error occurred. Please try again! 🌙',
      nextStep: 'Retry',
    }, 500);
  }
};

export const config = {
  path: '/api/chat',
  method: 'POST',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};