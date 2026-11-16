// 少年沙盘 · DeepSeek ASR 代理（multipart 透传，≤9MiB）
export const config = { runtime: 'edge' };

const ALLOW = ['https://www.remifei.cn', 'https://remifei.cn'];
function allowed(req) {
  const o = (req.headers.get('origin') || '').replace(/\/$/, '');
  const ref = req.headers.get('referer') || '';
  if (ALLOW.indexOf(o) >= 0) return true;
  return ALLOW.some(a => ref.indexOf(a) === 0);
}

export default async function handler(req) {
  if (!allowed(req)) return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const key = process.env.DEEPSEEK_KEY;
  if (!key) return new Response(JSON.stringify({ error: 'server key not configured' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  const len = Number(req.headers.get('content-length') || 0);
  if (len > 9 * 1024 * 1024) return new Response('payload too large', { status: 413 }); // DeepSeek 上限 8MiB
  const ct = req.headers.get('content-type') || 'application/octet-stream'; // 必须原样透传 multipart boundary
  const buf = await req.arrayBuffer();
  const r = await fetch('https://api.deepseek.com/v1/tools/asr', {
    method: 'POST',
    headers: { 'Content-Type': ct, Authorization: 'Bearer ' + key },
    body: buf
  });
  const h = new Headers();
  const rct = r.headers.get('content-type');
  if (rct) h.set('content-type', rct);
  return new Response(r.body, { status: r.status, headers: h });
}
