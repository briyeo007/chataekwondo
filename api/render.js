// 방문자 페이지 렌더링 (vercel.json routes 에서 연결). 본체는 _lib/render-page.js
import { renderRoute } from './_lib/render-page.js';

export default async function handler(req, res) {
  const q = new URL(req.url, 'http://x').searchParams;
  const r = await renderRoute({ page: q.get('page'), post: q.get('post'), info: q.get('info') });
  res.statusCode = r.status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', r.cache);
  res.setHeader('X-CMS', r.mode);
  res.end(r.html);
}
