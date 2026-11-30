const { put, list, del } = require('@vercel/blob');

// Versioned storage: every save writes a NEW file (data/v<ts>.json) and reads
// pick the newest by uploadedAt. (Overwriting one fixed URL left the public
// CDN cache serving stale content to the function's own fetch.)
const PREFIX = 'data/v';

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

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    return res.status(200).json({ tools: await readTools() });
  }
  if (req.method === 'POST') {
    if (!process.env.ADMIN_KEY) return res.status(503).json({ error: 'ADMIN_KEY not set' });
    if (req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return res.status(401).json({ error: 'Wrong admin key' });
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    if (body && body.verify) return res.status(200).json({ ok: true });
    const clean = (Array.isArray(body && body.tools) ? body.tools : []).slice(0, 200).map(t => ({
      id: String(t.id || ('tool-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7))),
      name: String(t.name || '').slice(0, 60),
      desc: String(t.desc || '').slice(0, 160),
      cat: String(t.cat || 'Tools').slice(0, 30),
      emoji: String(t.emoji || '🧰').slice(0, 8),
      img: /^https?:\/\//i.test(String(t.img || '')) ? String(t.img).slice(0, 500) : '',
      url: /^https?:\/\//i.test(String(t.url || '')) ? String(t.url).slice(0, 1000) : '',
      addedAt: Number(t.addedAt) || Date.now()
    })).filter(t => t.name && t.url);
    await put(PREFIX + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ tools: clean }), { access: 'public', addRandomSuffix: false, contentType: 'application/json' });
    // prune old versions, keep the newest 3
    try {
      const { blobs } = await list({ prefix: PREFIX });
      if (blobs && blobs.length > 3) {
        const sorted = blobs.slice().sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
        const stale = sorted.slice(3).map(b => b.url);
        if (stale.length) await del(stale);
      }
    } catch (e) {}
    return res.status(200).json({ ok: true, count: clean.length });
  }
  return res.status(405).json({ error: 'Method not allowed' });
};
