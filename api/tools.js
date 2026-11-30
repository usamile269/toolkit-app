const { put, list } = require('@vercel/blob');

// Tools + site settings storage on Vercel Blob.
// Each save writes a NEW versioned file data/v<timestamp>.json holding
// { tools: [...], settings: {...} } — reads pick the newest version and fall
// back to older ones, so a just-written version that is not visible yet never
// makes the site look empty.
const PREFIX = 'data/v';

const isUrl = s => /^https?:\/\//i.test(String(s || ''));

function cleanTools(arr) {
  return (Array.isArray(arr) ? arr : []).slice(0, 200).map(t => ({
    id: String(t.id || ('tool-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7))),
    name: String(t.name || '').slice(0, 60),
    desc: String(t.desc || '').slice(0, 160),
    cat: String(t.cat || 'Tools').slice(0, 30),
    emoji: String(t.emoji || '🧰').slice(0, 8),
    img: isUrl(t.img) ? String(t.img).slice(0, 500) : '',
    url: isUrl(t.url) ? String(t.url).slice(0, 1000) : '',
    addedAt: Number(t.addedAt) || Date.now()
  })).filter(t => t.name && t.url);
}

function cleanSettings(s) {
  s = s || {};
  const u = v => isUrl(v) ? String(v).slice(0, 1000) : '';
  return {
    bgVideo: u(s.bgVideo),
    bgImage: u(s.bgImage),
    whatsapp: u(s.whatsapp),
    telegram: u(s.telegram)
  };
}

async function readAll() {
  try {
    const { blobs } = await list({ prefix: PREFIX });
    if (blobs && blobs.length) {
      const sorted = blobs.slice().sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
      for (const b of sorted.slice(0, 3)) {
        try {
          const r = await fetch(b.url, { cache: 'no-store' });
          if (r.ok) {
            const d = await r.json();
            return {
              tools: cleanTools(d.tools),
              settings: cleanSettings(d.settings)
            };
          }
        } catch (e) {}
      }
    }
    return { tools: [], settings: cleanSettings(null) };
  } catch (e) {
    return { tools: [], settings: cleanSettings(null) };
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    const data = await readAll();
    return res.status(200).json(data);
  }
  if (req.method === 'POST') {
    const adminKey = process.env.ADMIN_KEY;
    if (!adminKey) return res.status(500).json({ error: 'ADMIN_KEY is not set on the server' });
    if (req.headers['x-admin-key'] !== adminKey) return res.status(401).json({ error: 'Unauthorized' });
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    body = body || {};
    if (body.verify) return res.status(200).json({ ok: true });
    const current = await readAll();
    const next = {
      tools: Array.isArray(body.tools) ? cleanTools(body.tools) : current.tools,
      settings: body.settings ? cleanSettings(body.settings) : current.settings
    };
    await put(PREFIX + Date.now() + '.json', JSON.stringify(next), {
      access: 'public',
      contentType: 'application/json',
      addRandomSuffix: false
    });
    return res.status(200).json({ ok: true, count: next.tools.length });
  }
  return res.status(405).json({ error: 'Method not allowed' });
};
