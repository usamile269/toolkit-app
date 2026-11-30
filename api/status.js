const { list } = require('@vercel/blob');

// Online-status checker: reads the stored tool list and pings every tool URL
// from the server (browser-side checks would hit CORS). A reachable server
// counts as online, even on a 404 — offline means DNS/connection/timeout or a
// 5xx. Results are cached in memory for 5 minutes.
const PREFIX = 'data/v';
let cache = { at: 0, data: null };

async function readTools() {
  try {
    const { blobs } = await list({ prefix: PREFIX });
    if (blobs && blobs.length) {
      const sorted = blobs.slice().sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
      for (const b of sorted.slice(0, 3)) {
        try {
          const r = await fetch(b.url, { cache: 'no-store' });
          if (r.ok) {
            const d = await r.json();
            return Array.isArray(d.tools) ? d.tools : [];
          }
        } catch (e) {}
      }
    }
    return [];
  } catch (e) { return []; }
}

async function check(url) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 5000);
  const headers = { 'User-Agent': 'Mozilla/5.0 (ToolkitApp status check)' };
  try {
    let r = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ctrl.signal, headers });
    if (r.status === 405 || r.status === 501) {
      r = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl.signal, headers });
    }
    return r.status < 500;
  } catch (e) {
    return false;
  } finally { clearTimeout(to); }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (cache.data && (Date.now() - cache.at) < 5 * 60 * 1000) {
    return res.status(200).json(cache.data);
  }
  const tools = await readTools();
  const urls = [...new Set(tools.map(t => t.url).filter(Boolean))].slice(0, 60);
  const status = {};
  await Promise.all(urls.map(async u => { status[u] = await check(u); }));
  cache = { at: Date.now(), data: { status, checkedAt: new Date().toISOString() } };
  return res.status(200).json(cache.data);
};
