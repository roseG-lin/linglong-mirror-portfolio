// 少年沙盘 · DeepSeek 代理（chat completions，含流式透传）
// 主 Key 存 Vercel 环境变量 DEEPSEEK_KEY，源码/前端零暴露
// 只允许 remifei.cn 自己的页面调用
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
  const body = await req.text();
  if (body.length > 256 * 1024) return new Response('payload too large', { status: 413 });
  const r = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body
  });
  const h = new Headers();
  const ct = r.headers.get('content-type');
  if (ct) h.set('content-type', ct);
  return new Response(r.body, { status: r.status, headers: h });
}
