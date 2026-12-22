const { SaxesParser } = require('saxes');
const limit = 32 * 1024 * 1024;

async function read(response, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > max) throw Error('Oversized upstream response');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Keep strong validators opaque. A proxy's weak tag cannot authorize a write.
function strongTag(raw) {
  return typeof raw === 'string' && /^"[\x21\x23-\x7e]{1,512}"$/.test(raw) ? raw : null;
}
function extractPropTag(xml) {
  let found = '';
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  parser.on('doctype', () => { throw Error('Unsupported document'); });
  parser.on('opentag', tag => {
    stack.push(tag.uri === 'DAV:' ? tag.local : '?');
    if (stack.length > 32) throw Error('Invalid depth');
  });
  const onText = value => {
    if (stack.join('/') === 'multistatus/response/propstat/prop/getetag') found += value;
  };
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.on('closetag', () => { stack.pop(); });
  parser.write(xml).close();
  return strongTag(found.trim());
}

// Accept only direct DAV children, never use returned hrefs for network requests.
function files(xml, folder) {
  const names = new Set();
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  let href, status, collection, root;
  parser.on('doctype', () => { throw Error('Unsupported document'); });
  parser.on('opentag', tag => {
    stack.push(tag.uri === 'DAV:' ? tag.local : '?');
    if (stack.length > 32) throw Error('Invalid depth');
    if (stack.length === 1) root = stack[0];
    if (stack.length === 2) {
      href = status = '';
      collection = false;
    }
    if (stack.join('/') === 'multistatus/response/propstat/prop/resourcetype/collection') collection = true;
  });
  const text = value => {
    if (stack.length !== 3 || stack[1] !== 'response') return;
    if (stack[2] === 'href') href += value;
    if (stack[2] === 'status') status += value;
  };
  parser.on('text', text);
  parser.on('cdata', text);
  parser.on('closetag', () => {
    if (stack.length === 2 && stack[1] === 'response' && href && !collection &&
        (!status || /^HTTP\/\S+ 2\d\d\b/.test(status.trim()))) {
      try {
        const path = new URL(href.trim(), folder).pathname;
        const split = path.lastIndexOf('/') + 1;
        const name = decodeURIComponent(path.slice(split));
        if (decodeURIComponent(path.slice(0, split)) === decodeURIComponent(folder.pathname) &&
            /^[\w-]{1,120}\.json$/.test(name)) names.add(name);
      } catch { /* Skip malformed hrefs. */ }
    }
    stack.pop();
  });
  parser.write(xml).close();
  if (root !== 'multistatus') throw Error('Invalid DAV response');
  return [...names].sort();
}

module.exports = function storage(env) {
  const { WEBDAV_URL: url, WEBDAV_USER: user, WEBDAV_TOKEN: password } = env;
  const driver = env.NKDB_STORAGE_DRIVER || (url || user || password ? 'webdav' : 'local');
  if (driver === 'local') return null;
  if (driver !== 'webdav' || !url || !user || !password || user.includes(':') ||
      !(env.NKDB_TOKEN || env.DEEPDB_TOKEN)) throw Error('Invalid storage driver or incomplete WebDAV configuration');
  let base;
  try { base = new URL(url); } catch { throw Error('Invalid WEBDAV_URL'); }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash)
    throw Error('Use an HTTP(S) WebDAV base without credentials, query or fragment');
  base.pathname = base.pathname.replace(/\/?$/, '/');
  const dirs = (env.WEBDAV_FOLDER || '/NKDB').split('/').filter(Boolean);
  if (dirs.length > 16 || dirs.some(d => d === '.' || d === '..' || /[\\%\x00-\x1f]/.test(d)))
    throw Error('Invalid WEBDAV_FOLDER');
  const folders = [];
  let folder = base;
  for (const dir of dirs) {
    folder = new URL(encodeURIComponent(dir) + '/', folder);
    folders.push(folder);
  }
  const authorization = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  return async function webdav(req, res, id, body, space, next) {
    const signal = AbortSignal.timeout(30000);
    const send = (target, method, headers, payload) => fetch(target, {
      method, headers: { authorization, 'accept-encoding': 'identity', ...headers }, body: payload, signal, redirect: 'manual',
    });
    const propfindTag = async target => {
      try {
        const pf = await send(target, 'PROPFIND', {
          Depth: '0', 'Content-Type': 'application/xml',
        }, '<propfind xmlns="DAV:"><prop><getetag/></prop></propfind>');
        if (pf.status !== 207) { await pf.body?.cancel(); return null; }
        const xml = new TextDecoder('utf-8', { fatal: true }).decode(await read(pf, 262144));
        return extractPropTag(xml);
      } catch { return null; }
    };
    // A concurrent PUT may land between GET and PROPFIND. Prove the
    // authoritative tag still describes the bytes we are about to return.
    const verifiedTag = async (target, raw, bytes) => {
      const strong = strongTag(raw);
      if (strong && !/-(?:gzip|br|deflate)"$/i.test(strong)) return strong;
      const dav = await propfindTag(target);
      if (!dav || dav === strong) return strong;
      const check = await send(target, 'GET', { 'If-Match': dav });
      if (check.status !== 200) { await check.body?.cancel(); return false; }
      if (!(await read(check, space?.limit ?? limit)).equals(bytes)) return false;
      return dav;
    };
    try {
      const headers = {};
      for (const k of ['if-match', 'if-none-match']) {
        if (id && req.headers[k]) {
          const val = req.headers[k];
          if (k === 'if-match' && /^W\//i.test(val)) return res.writeHead(412).end();
          headers[k] = val;
        }
      }
      if(req.method==='DELETE'){
        const target=new URL(id+'.json',folder);
        const current=await send(target,'GET',{'If-Match':headers['if-match']});
        if(current.status===404){await current.body?.cancel();return res.writeHead(404).end();}
        if(current.status!==200){await current.body?.cancel();return res.writeHead(412).end();}
        const data = await read(current, limit);
        if (await verifiedTag(target,current.headers.get('etag'),data) !== headers['if-match'])
          return res.writeHead(412).end();
        if(JSON.parse(data).versionId!==id)return res.writeHead(409).end();
        const deleted=await send(target,'DELETE',{'If-Match':headers['if-match']});
        await deleted.body?.cancel();
        return res.writeHead([200,204].includes(deleted.status)?204:
          [404,412,423].includes(deleted.status)?deleted.status:502).end();
      }
      const file = new URL(space?.file ?? id + '.json', folder);
      if (space?.manifest && body) {
        // Keep the validator on PUT even after this read. Another instance
        // might have published between reading the index and writing it.
        const tag = headers['if-match'];
        const prior = await send(file, 'GET', tag ? { 'If-Match': tag } : {});
        if (prior.status === 200) {
          const data = await read(prior, space.limit);
          if (!tag || await verifiedTag(file,prior.headers.get('etag'),data) !== tag)
            return res.writeHead(412).end();
          if (!space.follows(space.parse(data), next))
            return res.writeHead(409).end();
        } else {
          await prior.body?.cancel();
          if (![404, 409].includes(prior.status))
            return res.writeHead([412, 423, 429].includes(prior.status) ? prior.status : 502).end();
          if (tag) return res.writeHead(412).end();
        }
      }
      const request = () => !id
        ? send(folder, 'PROPFIND', { Depth: '1', 'Content-Type': 'application/xml' },
            '<propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>')
        : body ? send(file, 'PUT', { ...headers, 'Content-Type': 'application/json' }, body)
          : send(file, 'GET', headers);
      let r = await request();
      if (folders.length && (body || !id) && [404, 409].includes(r.status)) {
        await r.body?.cancel();
        for (const dir of folders) {
          const mk = await send(dir, 'MKCOL');
          await mk.body?.cancel();
          if (![201, 405].includes(mk.status)) throw Error('Cannot create folder');
        }
        r = await request();
      }
      if (!id && r.status === 207) {
        const xml = new TextDecoder('utf-8', { fatal: true }).decode(await read(r, 8 * 1024 * 1024));
        const list = files(xml, folder).filter(n=>!/^nkdb(?:v_[a-f0-9]{32}|i_[\w-]+)\.json$/.test(n));
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify(list));
      }
      if (id && (body ? [200, 201, 204].includes(r.status) : r.status === 200)) {
        const expected = headers['if-match'];
        const rawTag = r.headers.get('etag');
        let data;
        if (body) await r.body?.cancel();
        else {
          data = await read(r, space?.limit ?? limit);
          if (space) space.parse(data);
          else {
            const project = JSON.parse(data);
            if (!project?.data || (project.format !== 'deepDB/2' && !Array.isArray(project.iv)))
              throw Error('Invalid project');
          }
          res.setHeader('Content-Type', 'application/json');
        }
        let tag = body ? strongTag(rawTag) : await verifiedTag(file, rawTag, data);
        if (tag === false || (!body && expected && expected !== '*' && tag !== expected))
          return res.writeHead(412).end();
        // A server can omit the validator on PUT. Only adopt a subsequent
        // validator when the exact bytes we sent are still current.
        if (body && !tag && (headers['if-match'] || headers['if-none-match'])) {
          const check = await send(file, 'GET', {});
          if (check.status !== 200) {
            await check.body?.cancel();
            return res.writeHead(412).end();
          }
          if (!(await read(check, space?.limit ?? limit)).equals(body))
            return res.writeHead(412).end();
          tag = await verifiedTag(file, check.headers.get('etag'), body);
          if (tag === false) return res.writeHead(412).end();
        }
        if (space && !/^"[\x21\x23-\x7e]{1,512}"$/.test(tag || '')) return res.writeHead(428).end();
        if (tag) res.setHeader('ETag', tag);
        return res.writeHead(body ? 201 : 200).end(data);
      }
      await r.body?.cancel();
      return res.writeHead([404, 409, 412, 413, 423, 429, 507].includes(r.status) ? r.status :
        r.status === 304 && id && !body ? 304 : 502).end();
    } catch {
      return res.writeHead(signal.aborted ? 504 : 502).end();
    }
  };
};
