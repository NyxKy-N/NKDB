// Optional, single-tenant private backup service for the static application.
const { createServer } = require('node:http');
const fs = require('node:fs/promises');
const { join, resolve, extname } = require('node:path');
const { timingSafeEqual, randomUUID, createHash, createHmac } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const workspace = require('./workspace.cjs');
const root = resolve(process.env.WEB_ROOT || '/srv/deepdb'),
  data = resolve(process.env.NKDB_DATA_ROOT || process.env.DATA_ROOT || '/data');
if (process.env.NKDB_DATA_ROOT && process.env.DATA_ROOT && data !== resolve(process.env.DATA_ROOT))
  throw Error('Conflicting data roots. Verify the mounted volume before continuing.');
const token = process.env.NKDB_TOKEN || process.env.DEEPDB_TOKEN;
if (token && token.length < 24) throw Error('Use a token with at least 24 characters');
const dav = require('./webdav.cjs')(process.env);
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
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm',
};
const cache = new Map();
const roomWrites = new Map();
async function serialized(req, res, id) {
  if (!['POST','PUT','DELETE'].includes(req.method)) return api(req, res, id);
  const previous = roomWrites.get(id) || Promise.resolve();
  const task = previous.catch(() => {}).then(() => api(req, res, id));
  roomWrites.set(id, task);
  try {
    await task;
  } finally {
    if (roomWrites.get(id) === task) roomWrites.delete(id);
  }
}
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
  if (id === null) {
    const secret = process.env.TURN_SECRET,
      host = process.env.TURN_HOST;
    if (req.method !== 'GET' || !secret || secret.length < 32 || !host || !/^[a-z0-9.-]+$/i.test(host))
      return res.writeHead(503).end();
    const username = Math.floor(Date.now() / 1000) + 3600 + ':' + randomUUID();
    const credential = createHmac('sha1', secret).update(username).digest('base64');
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({
        username,
        credential,
        urls: [
          'turn:' + host + ':3478?transport=udp',
          'turn:' + host + ':3478?transport=tcp',
          'turns:' + host + ':443?transport=tcp',
        ],
      }),
    );
  }
  res.setHeader('X-NKDB-Sync','1');
  const space = req.headers['x-nkdb-space'] === '1' ? workspace(id) : null;
  if (req.headers['x-nkdb-space'] !== undefined && !space) return res.writeHead(400).end();
  if (space) {
    res.setHeader('X-NKDB-Space', '1');
    if (['PUT', 'POST'].includes(req.method) && !space.accepts(req.headers))
      return res.writeHead(428).end();
  }
  if(req.method==='DELETE'){
    // Only checkpoints are removable. Never allow deletion of a workspace
    // or an index, even if an old project happens to use this name.
    if(!/^nkdbv_[a-f0-9]{32}$/.test(id))return res.writeHead(405).end();
    const tag=req.headers['if-match'];
    if(!/^"[^"]+"$/.test(tag||''))return res.writeHead(428).end();
    if(dav)return dav(req,res,id);
    const dir=join(data,id);
    const files=(await fs.readdir(dir)).filter(n=>n.endsWith('.json')).sort();
    if(!files.length)return res.writeHead(404).end();
    if(files.length!==1||tag!=='"'+files[0]+'"')return res.writeHead(412).end();
    const file=join(dir,files[0]);
    if(JSON.parse(await fs.readFile(file,'utf8')).versionId!==id)return res.writeHead(409).end();
    await fs.unlink(file);
    await fs.rmdir(dir).catch(()=>{});
    return res.writeHead(204).end();
  }
  if (dav && !id && req.method !== 'GET') return res.writeHead(405).end();
  if (dav && req.method === 'GET') return dav(req, res, id, undefined, space);
  const dir = space ? join(data, '.workspaces', id) : join(data, id);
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
    res.setHeader('ETag', '"' + files[0] + '"');
    if (req.headers['if-none-match'] === res.getHeader('ETag')) return res.writeHead(304).end();
    if (req.headers['if-match'] && req.headers['if-match'] !== res.getHeader('ETag')) return res.writeHead(412).end();
    const bytes = await fs.readFile(join(dir, files[0]));
    if (space) {
      if (bytes.length > space.limit) return res.writeHead(413).end();
      space.parse(bytes);
    }
    res.end(bytes);
    return;
  }
  if (req.method !== 'POST' && !(dav && req.method === 'PUT')) {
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
    if (size > (space?.limit ?? 32 * 1024 * 1024)) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(buf);
  }
  const body = Buffer.concat(chunks);
  let next;
  try {
    if (space) next = space.parse(body);
    else {
      const o = JSON.parse(body);
      const plain = o.format === 'deepDB/2' && typeof o.data === 'object' && !Array.isArray(o.data);
      if (!o.data || (!plain && !Array.isArray(o.iv))) throw Error();
    }
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (dav) return dav(req, res, id, body, space, next);
  await fs.mkdir(dir, { recursive: true });
  const existing = (await fs.readdir(dir)).filter(n => n.endsWith('.json')).sort();
  const current = existing.at(-1);
  if (
    ((req.headers['if-none-match'] === '*' && current) ||
      (req.headers['if-match'] && (!current || req.headers['if-match'] !== '"' + current + '"')))
  )
    return res.writeHead(412).end();
  if (space && current && !space.follows(space.parse(await fs.readFile(join(dir, current))), next))
    return res.writeHead(409).end();
  const ts = Math.max(Date.now(), (parseInt(current, 10) || 0) + 1);
  const name = ts + '-' + randomUUID();
  const path = join(dir, name);
  const staged = path + '.tmp';
  try {
    await fs.writeFile(staged, body, { mode: 0o600, flag: 'wx', flush: true });
    await fs.rename(staged, path + '.json');
  } catch (error) {
    if (error.code !== 'EEXIST') await fs.rm(staged, { force: true }).catch(() => {});
    if (error.code === 'ENOSPC' || error.code === 'EDQUOT') return res.writeHead(507).end();
    throw error;
  }
  res.setHeader('ETag', '"' + name + '.json"');
  // Prune from the pre-write list. A cleanup error must not turn a committed
  // revision into an apparent failure and cause a stale retry.
  await Promise.allSettled(existing.slice(0, -19).map(n => fs.rm(join(dir, n), { force: true })));
  res.writeHead(201).end();
}
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/api/turn') return await api(req, res, null);
    if (dav && path === '/api/projects/') return await api(req, res, '');
    const match = path.match(/^\/api\/projects\/([\w-]{1,120})$/);
    if (match) return await serialized(req, res, match[1]);
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    if (!/^\/(index\.html|sw\.js|webmanifest\.json|README\.md|assets\/[\w./-]+)?$/.test(path) || path.includes('..'))
      return res.writeHead(404).end();
    const file = path === '/' ? '/index.html' : path;
    const type = mime[extname(file)] || 'application/octet-stream';
    const zip =
      /text|javascript|json|svg/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const key = file + zip;
    if (!cache.has(key)) {
      const bytes = await fs.readFile(join(root, file));
      const raw = dav && file === '/assets/js/studio.js'
        ? Buffer.from(require('./private-server.cjs')(bytes.toString()))
        : bytes,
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
