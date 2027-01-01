// OpenAI Chat Completions 어댑터 (L1: 4o-mini / L2: 4o)
import type { CompleteRequest } from './provider';

export async function openaiComplete(req: CompleteRequest): Promise<string> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal: req.signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${req.apiKey}` },
    body: JSON.stringify({
      model: req.model, response_format: { type: 'json_object' }, temperature: 0.8, max_tokens: req.tier === 'L2' ? 1400 : 700,
      messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? '';
  if (!text) throw new Error('OpenAI 응답에 텍스트가 없음');
  return text;
}
