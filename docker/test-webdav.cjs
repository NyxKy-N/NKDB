// Run from the repository with node docker/test-webdav.cjs, or pipe into node in /srv.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { resolve, join } = require('node:path');
const storage = require('./webdav.cjs');
const tmp = fs.mkdtempSync(join(require('node:os').tmpdir(), 'dav-'));
const root = process.env.NKDB_TEST_WEB_ROOT ? resolve(process.env.NKDB_TEST_WEB_ROOT) : fs.existsSync('deepdb/index.html') ? resolve('deepdb') : resolve('.');
const token = require('node:crypto').randomUUID();
const project = '{"format":"deepDB/2","name":"test","data":{}}';
const davPath = '/remote.php/dav/files/me/NK%20DB/';
let exists = false, calls = 0, child, davPort;
const items = new Map(), versions = new Map();
const dav = http.createServer(async (req, res) => {
  calls++;
  assert.equal(req.headers.authorization, 'Basic ' + Buffer.from('me:app-password').toString('base64'));
  assert(req.url.startsWith(davPath));
  const name = req.url.slice(davPath.length);
  if (req.method === 'MKCOL') {
    exists = true;
    return res.writeHead(201).end();
  }
  if (!exists) return res.writeHead(409).end();
  if (name === 'racing.json' && req.method === 'GET') {
    return res.writeHead(200, {ETag:'W/"v1-gzip"'}).end(req.headers['if-match'] ? project.replace('test','new') : project);
  }
  if (name === 'racing.json' && req.method === 'PROPFIND') {
    return res.writeHead(207).end('<multistatus xmlns="DAV:"><response><propstat><prop><getetag>"v2"</getetag></prop></propstat></response></multistatus>');
  }
  if (name === 'weak_nkdbi.json') {
    const rawTag = '"v' + (versions.get(name) || 0) + '"';
    if (req.method === 'GET') {
      return items.has(name)
        ? res.writeHead(200, { ETag: 'W/' + rawTag.slice(0, -1) + '-gzip"' }).end(items.get(name))
        : res.writeHead(404).end();
    }
    if (req.method === 'PROPFIND') {
      assert.equal(req.headers.depth, '0');
      return res.writeHead(207).end('<d:multistatus xmlns:d="DAV:"><d:response><d:href>' + davPath + name + '</d:href><d:propstat><d:prop><d:getetag>' + rawTag + '</d:getetag></d:prop></d:propstat></d:response></d:multistatus>');
    }
    if (req.method === 'PUT') {
      if ((req.headers['if-none-match'] === '*' && items.has(name)) ||
          (req.headers['if-match'] && req.headers['if-match'] !== rawTag)) return res.writeHead(412).end();
      let body = '';
      for await (const chunk of req.setEncoding('utf8')) body += chunk;
      items.set(name, body);
      versions.set(name, (versions.get(name) || 0) + 1);
      return res.writeHead(204, { ETag: 'W/"v' + versions.get(name) + '"' }).end();
    }
  }
  if (req.method === 'PROPFIND') {
    assert.equal(req.headers.depth, '1');
    const names = [...items.keys(), 'ignore.txt', 'sub/bad.json', 'test%2Fbad.json'];
    return res.writeHead(207).end('<d:multistatus xmlns:d="DAV:">' +
      names.map(n => '<d:response><d:href>' + davPath + n + '</d:href></d:response>').join('') +
      '<d:response><d:href>' + davPath + 'dir.json</d:href><d:propstat><d:prop><d:resourcetype>' +
      '<d:collection/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>');
  }
  if (name === 'redirect.json') return res.writeHead(302, { Location: '/unsafe' }).end();
  if (name === 'invalid.json') return res.end('<html>login</html>');
  if (name === 'denied.json') return res.writeHead(401).end('private upstream text');
  const etag='"v'+(versions.get(name)||0)+'"';
  if(req.method==='GET' && req.headers['if-none-match']===etag)return res.writeHead(304).end();
  if (req.method === 'GET') return items.has(name)
    ? res.writeHead(200, { ETag: etag }).end(items.get(name)) : res.writeHead(404).end();
  if(req.method==='DELETE'){
    if(req.headers['if-match']!==etag)return res.writeHead(412).end();
    items.delete(name);return res.writeHead(204).end();
  }
  assert.equal(req.method, 'PUT');
  if ((req.headers['if-none-match'] === '*' && items.has(name)) ||
      (req.headers['if-match'] && req.headers['if-match'] !== etag)) return res.writeHead(412).end();
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) body += chunk;
  items.set(name, body);
  versions.set(name,(versions.get(name)||0)+1);
  if(name==='missing.json')return res.writeHead(204).end();
  res.writeHead(204, { ETag: '"v'+versions.get(name)+'"' }).end();
});
async function start(driver) {
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  probe.close();
  await once(probe, 'close');
  child = spawn(process.execPath, [resolve(__dirname, 'server.cjs')], {stdio:'inherit', env:{
    ...process.env, WEB_ROOT: root, DATA_ROOT: tmp, NKDB_DATA_ROOT: tmp, NKDB_TOKEN: token,
    BIND:'127.0.0.1', PORT:String(port), NKDB_STORAGE_DRIVER:driver,
    WEBDAV_URL:'http://127.0.0.1:' + davPort + '/remote.php/dav/files/me',
    WEBDAV_FOLDER:'/NK DB', WEBDAV_USER:'me', WEBDAV_TOKEN:'app-password',
  }});
  const base = 'http://127.0.0.1:' + port;
  for (let i=0;i<80;i++) {
    if (await fetch(base).then(r=>r.ok,()=>false)) return base;
    await new Promise(r=>setTimeout(r,50));
  }
  throw Error('Server did not start');
}
async function stop() {
  if (child && child.exitCode === null && !child.signalCode) {
    child.kill();
    await once(child, 'exit');
  }
}
async function workspaceRoundTrip(request, dav) {
  const headers = { 'X-NKDB-Space': '1' };
  const workspace = 'nkdbw_school', uid = 'a'.repeat(32), id = 'b'.repeat(32), rev = 'c'.repeat(32);
  const part = 'nkdbp_' + rev;
  const data = { uid, id, rev, project: { ...JSON.parse(project), database: '', history: [], meta: {} } };
  const payload = JSON.stringify({ format: 'NKDB/part1', data });
  const index = (items, key = uid) => JSON.stringify({ format: 'NKDB/workspace1', data: { uid: key, items } });
  const create = { 'If-None-Match': '*' };
  const write = (target, body, conditions = create) =>
    request(target, 'POST', body, { ...headers, ...conditions });
  const read = (target, conditions) => request(target, 'GET', undefined, { ...headers, ...conditions });
  const previous = dav && await (await request()).json();
  assert.equal((await write('office', payload)).status, 400);
  assert.equal((await write('nkdbp_' + uid, payload)).status, 400);
  assert.equal((await write(part, project)).status, 400);
  assert.equal((await write(part, payload, {})).status, 428);
  const stored = await write(part, payload);
  assert.equal(stored.status, 201);
  const entry = { id, rev, tag: stored.headers.get('etag') };
  const partTag = { 'If-Match': entry.tag };
  assert.equal((await write(part, payload)).status, 412);
  assert.equal((await write(part, payload, partTag)).status, 428);
  assert.equal((await request(part, 'DELETE', undefined, { ...headers, ...partTag })).status, 405);
  assert.equal(await (await read(part, partTag)).text(), payload);
  assert.equal((await read(part, { 'If-Match': '"stale"' })).status, 412);
  assert.equal((await write(workspace, index([entry, entry]))).status, 400);
  assert.equal((await write(workspace, index([{ ...entry, tag: 'W/"weak"' }]))).status, 400);
  assert.equal((await write(workspace, index([entry]), { 'If-Match': '*' })).status, 428);
  const head = await write(workspace, index([entry]));
  assert.equal(head.status, 201);
  assert.equal(head.headers.get('X-NKDB-Space'), '1');
  const match = { 'If-Match': head.headers.get('etag') };
  assert.equal((await write(workspace, index([entry]))).status, 412);
  assert.equal((await write(workspace, index([]), match)).status, 409);
  assert.equal((await write(workspace, index([entry], rev), match)).status, 409);
  assert.equal(await (await read(workspace, match)).text(), index([entry]));
  const deleted = index([{ ...entry, deleted: true }]);
  const pair = await Promise.all([write(workspace, deleted, match), write(workspace, deleted, match)]);
  assert.deepEqual(pair.map(r => r.status).sort(), [201, 412]);
  assert.equal(await (await read(workspace)).text(), deleted);
  assert.equal((await read(workspace, match)).status, 412);
  if (dav) assert.deepEqual(await (await request()).json(), previous);
  // An old single project can have this exact name without occupying our key.
  assert.equal((await request(workspace, 'POST', project, create)).status, 201);
  assert.equal(await (await request(workspace)).text(), project);
  assert.equal(await (await read(workspace)).text(), deleted);
}
async function run() {
  assert.throws(()=>storage({ WEBDAV_URL:'http://example.test' }));
  assert.throws(()=>storage({ NKDB_STORAGE_DRIVER:'typo' }));
  assert.equal(storage({}),null);
  dav.listen(0,'127.0.0.1');
  await once(dav,'listening');
  davPort = dav.address().port;
  let base = await start('webdav');
  const request = (id='',method='GET',body,headers={})=>fetch(base+'/api/projects/'+id,{
    method,body,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...headers}
  });
  assert.equal((await fetch(base+'/api/projects/')).status,401);
  assert.equal((await request('bad','POST','{}')).status,400);
  assert.equal((await request('office','DELETE',undefined,{'If-Match':'"v1"'})).status,405);
  assert.equal((await request('nkdbv_'+'f'.repeat(32),'DELETE')).status,428);
  assert.equal((await request('bad%2Fpath')).status,404);
  assert.equal(calls,0);
  assert.deepEqual(await (await request()).json(),[]);
  assert.equal((await request('absent')).status,404);
  assert.equal((await request('sample','POST',project)).status,201);
  assert.equal(items.get('sample.json'),project);
  assert.deepEqual(await (await request()).json(),['sample.json']);
  const result = await request('sample');
  assert.equal(result.headers.get('etag'),'"v1"');
  assert.equal(await result.text(),project);
  // This fake DAV host ignores If-Match for GET. Never pass a newer
  // revision to a user who explicitly chose the older version.
  assert.equal((await request('sample','GET',undefined,{'If-Match':'"old"'})).status,412);
  assert.equal((await request('sample','GET',undefined,{'If-Match':'"v1"'})).status,200);
  const malformed=JSON.stringify({format:'deepDB/2',data:[]});
  assert.equal((await request('sample','POST',malformed,{'If-Match':'"v1"'})).status,400);
  assert.equal(items.get('sample.json'),project);
  assert.equal((await request('sample','PUT',project,{'If-Match':'"old"'})).status,412);
  assert.equal((await request('sample','PUT',project,{'If-Match':'"v1"'})).status,201);
  assert.equal((await request('sample','PUT',project,{'If-None-Match':'*'})).status,412);
  assert.equal((await request('missing','POST',project,{'If-None-Match':'*'})).headers.get('etag'),'"v1"');
  // Nextcloud/proxy weak + gzip ETag handling on shared index updates
  assert.equal((await request('racing')).status, 412);
  assert.equal((await request('sample','PUT',project,{'If-Match':'W/"v2"'})).status,412);
  const weakCreate = await request('weak_nkdbi','POST',project,{'If-None-Match':'*'});
  assert.equal(weakCreate.status, 201);
  assert.equal(weakCreate.headers.get('etag'), '"v1"');
  const weakGet = await request('weak_nkdbi');
  assert.equal(weakGet.status, 200);
  assert.equal(weakGet.headers.get('etag'), '"v1"');
  const weakUpdate = await request('weak_nkdbi','POST',project,{'If-Match': weakGet.headers.get('etag')});
  assert.equal(weakUpdate.status, 201);
  assert.equal(weakUpdate.headers.get('etag'), '"v2"');
  const weakBadMatch = await request('weak_nkdbi','POST',project,{'If-Match': '"v1"'});
  assert.equal(weakBadMatch.status, 412);
  for (const id of ['redirect','invalid','denied']) {
    const err = await request(id);
    assert.equal(err.status,502);
    assert.equal(await err.text(),'');
  }
  const js = await (await fetch(base+'/assets/js/studio.js')).text();
  const split = js.includes('WS.mountStudio');
  if (split) assert(js.includes('const dockerDAV = true;'));
  const client = split ? await (await fetch(base+'/assets/js/next.js')).text() : js;
  // The DAV actions may be bundled with the studio shell or the split client.
  assert(js.includes('davList') || client.includes('davList'));
  assert(!client.includes('app-password') && !js.includes('app-password'));
  new Function(js);
  assert.deepEqual(fs.readdirSync(tmp),[]);
  if (process.argv.includes('--browser')) {
    console.log(JSON.stringify({base,token}));
    await once(process.stdin,'data');
  }
  await workspaceRoundTrip(request, true);
  dav.close();
  dav.closeAllConnections();
  assert.equal((await request('offline','POST',project)).status,502);
  assert.deepEqual(fs.readdirSync(tmp),[]);
  await stop();
  base = await start('local');
  const before = calls;
  assert.equal((await request('local','POST',project)).status,201);
  assert.equal(await (await request('local')).text(),project);
  assert.equal(await (await fetch(base+'/assets/js/studio.js')).text(),fs.readFileSync(join(root,'assets/js/studio.js'),'utf8'));
  const tag=(await request('local')).headers.get('etag');
  assert.equal((await request('local','POST',malformed,{'If-Match':tag})).status,400);
  assert.equal((await request('local')).headers.get('etag'),tag);
  assert.equal((await request('local','GET',undefined,{'If-None-Match':tag})).status,304);
  const writes=await Promise.all([1,2].map(()=>request('local','POST',project,{'If-Match':tag})));
  assert.deepEqual(writes.map(r=>r.status).sort(),[201,412]);
  assert.equal((await request('local','POST',project,{'If-None-Match':'*'})).status,412);
  // Simulate an undeletable stale entry without changing filesystem permissions.
  fs.mkdirSync(join(tmp,'local','000-stale.json'));
  for (let i=0;i<20;i++) {
    const saved=await request('local','POST',project);
    assert.equal(saved.status,201);
    assert.equal(saved.headers.get('etag'),(await request('local')).headers.get('etag'));
  }
  assert.equal(fs.readdirSync(join(tmp,'local'),{withFileTypes:true}).filter(x=>x.isFile()).length,20);
  if(process.argv.includes('--local-browser')){
    console.log(JSON.stringify({base,token}));
    await once(process.stdin,'data');
  }
  await workspaceRoundTrip(request, false);
  assert.equal(calls,before);
  console.log('PASS Docker WebDAV and local storage');
}
run().catch(e=>{ console.error(e); process.exitCode=1; }).finally(async()=>{
  await stop();
  dav.close();
  dav.closeAllConnections();
  fs.rmSync(tmp,{recursive:true,force:true});
});
