// Anthropic Messages API 어댑터 (L1: Haiku / L2: Sonnet)
import type { CompleteRequest } from './provider';

export async function anthropicComplete(req: CompleteRequest): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: req.signal,
    headers: { 'content-type': 'application/json', 'x-api-key': req.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: req.model, max_tokens: req.tier === 'L2' ? 1400 : 700, system: req.system, messages: [{ role: 'user', content: req.user }] }),
  });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
  if (!text) throw new Error('Anthropic 응답에 텍스트가 없음');
  return text;
}
