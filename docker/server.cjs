// Optional, single-tenant private backup service for the static application.
const { createServer } = require('node:http');
const fs = require('node:fs/promises');
const { join, resolve, extname } = require('node:path');
const { timingSafeEqual, randomUUID, createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const root = resolve(process.env.WEB_ROOT || '/srv/deepdb'),
  data = resolve(process.env.DATA_ROOT || '/data');
const token = process.env.DEEPDB_TOKEN;
if (token && token.length < 24) throw Error('Use a token with at least 24 characters');
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
};
const cache = new Map();
async function api(req, res, id) {
  res.setHeader('Cache-Control', 'no-store');
  if (!token) {
    res.writeHead(503).end();
    return;
  }
  const a = Buffer.from(req.headers.authorization || ''),
    b = Buffer.from('Bearer ' + token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    res.writeHead(401).end();
    return;
  }
  const dir = join(data, id);
  if (req.method === 'GET') {
    const files = (await fs.readdir(dir))
      .filter((n) => n.endsWith('.json'))
      .sort()
      .reverse();
    if (!files.length) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(await fs.readFile(join(dir, files[0])));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405).end();
    return;
  }
  if (!req.headers['content-type']?.startsWith('application/json')) {
    res.writeHead(415).end();
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const buf of req) {
    size += buf.length;
    if (size > 32 * 1024 * 1024) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(buf);
  }
  const body = Buffer.concat(chunks);
  try {
    const o = JSON.parse(body);
    if (!o.data || (!Array.isArray(o.iv) && o.format !== 'deepDB/2')) throw Error();
  } catch {
    res.writeHead(400).end();
    return;
  }
  await fs.mkdir(dir, { recursive: true });
  const path = join(dir, Date.now() + '-' + randomUUID());
  await fs.writeFile(path + '.tmp', body, { mode: 0o600 });
  await fs.rename(path + '.tmp', path + '.json');
  const files = (await fs.readdir(dir))
    .filter((n) => n.endsWith('.json'))
    .sort()
    .reverse();
  await Promise.all(files.slice(20).map((n) => fs.rm(join(dir, n), { force: true })));
  res.writeHead(201).end();
}
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const match = path.match(/^\/api\/projects\/([\w-]{1,120})$/);
    if (match) return await api(req, res, match[1]);
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    if (!/^\/(index\.html|sw\.js|webmanifest\.json|assets\/[\w./-]+)?$/.test(path) || path.includes('..'))
      return res.writeHead(404).end();
    const file = path === '/' ? '/index.html' : path;
    const type = mime[extname(file)] || 'application/octet-stream';
    const zip =
      /text|javascript|json|svg/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const key = file + zip;
    if (!cache.has(key)) {
      const raw = await fs.readFile(join(root, file)),
        body = zip ? gzipSync(raw) : raw;
      cache.set(key, { body, tag: '"' + createHash('sha256').update(body).digest('hex') + '"' });
    }
    const { body, tag } = cache.get(key);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', tag);
    res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match'] === tag) return res.writeHead(304).end();
    if (zip) res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? '404' : 500).end();
  }
}).listen(Number(process.env.PORT || 8080), process.env.BIND || '0.0.0.0');
