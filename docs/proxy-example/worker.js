/**
 * Optional Personal Serverless Proxy Example (Cloudflare Worker / Node Edge).
 * Keeps your Gemini or Claude API keys in server-side environment variables
 * instead of browser storage. Not required for offline ChessMentor functionality.
 */
export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const { provider, system, facts } = await request.json();
    let text = '';

    if (provider === 'gemini') {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: JSON.stringify(facts) }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        },
      );
      const data = await resp.json();
      text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } else if (provider === 'claude') {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 600,
          system,
          messages: [{ role: 'user', content: JSON.stringify(facts) }],
        }),
      });
      const data = await resp.json();
      text = data?.content?.find((c) => c.type === 'text')?.text ?? '';
    }

    return new Response(JSON.stringify({ text }), {
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  },
};
