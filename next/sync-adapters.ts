// Pluggable Cloud Sync Adapter Registry for NKDB.
// Supports WebDAV, Private Server, S3-Compatible (WebCrypto AWS SigV4),
// Git Repositories (GitHub / GitLab Contents REST API), and Generic REST / KV backends.
// Zero Node-only dependencies — uses standard Fetch & WebCrypto APIs only.

export type SyncCredentials = {
  url: string
  auth?: string
  token?: string
  headers?: Record<string, string>
  // S3-compatible fields
  accessKeyId?: string
  secretAccessKey?: string
  sessionToken?: string
  region?: string
  service?: string
  bucket?: string
  prefix?: string
  // Git repository fields
  gitProvider?: 'github' | 'gitlab'
  owner?: string
  repo?: string
  projectId?: string
  branch?: string
  commitMessage?: string
}

export type SyncGetResult = {
  body: string
  etag?: string | null
  sha?: string | null
  status: number
}

export type SyncPutResult = {
  etag?: string | null
  sha?: string | null
  status: number
}

export type SyncTestResult = {
  ok: boolean
  status: number
  message?: string
}

export interface SyncAdapter {
  readonly id: string
  readonly label: string
  get(path: string, creds: SyncCredentials, match?: string): Promise<SyncGetResult>
  put(path: string, body: string, creds: SyncCredentials, match?: string): Promise<SyncPutResult>
  remove(path: string, creds: SyncCredentials, match?: string): Promise<void>
  test(creds: SyncCredentials): Promise<SyncTestResult>
}

export type SyncHttpError = Error & { status: number }

const utf8 = new TextEncoder()
const decoder = new TextDecoder('utf-8')

function httpError(status: number, message?: string): SyncHttpError {
  return Object.assign(new Error(message || `Sync HTTP ${status}`), { status })
}

const SYNC_TIMEOUT_MS = 30000

function assertSafeSyncUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw httpError(400, 'Invalid sync URL')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw httpError(400, 'Unsupported sync URL protocol: ' + parsed.protocol)
  }
  return raw
}

function encodePathSegments(path: string): string {
  return path
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg))
    .join('/')
}

function joinUrl(base: string, path: string): string {
  assertSafeSyncUrl(base)
  const cleanBase = base.replace(/\/+$/, '')
  const cleanPath = encodePathSegments(path)
  return cleanPath ? `${cleanBase}/${cleanPath}` : cleanBase + '/'
}

function safeFetch(url: string, init: RequestInit): Promise<Response> {
  assertSafeSyncUrl(url)
  const signal =
    init.signal ??
    (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(SYNC_TIMEOUT_MS)
      : undefined)
  return fetch(url, {
    ...init,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    ...(signal ? { signal } : {})
  })
}

function stripQuotes(v?: string | null): string {
  if (!v) return ''
  return v.trim().replace(/^W\//i, '').replace(/^"(.*)"$/, '$1')
}

function authHeader(creds: SyncCredentials): string | undefined {
  if (creds.auth?.trim()) return creds.auth.trim()
  if (creds.token?.trim()) return `Bearer ${creds.token.trim()}`
  return undefined
}

function encodeBase64Utf8(text: string): string {
  const bytes = utf8.encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 24576) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 24576))
  }
  return btoa(binary)
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return decoder.decode(bytes)
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? utf8.encode(data) : data
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy)
  return toHex(digest)
}

async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(key.byteLength)
  keyCopy.set(key)
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const msgCopy = utf8.encode(message)
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, msgCopy)
  return new Uint8Array(sig)
}

function awsEncodeUriSegment(seg: string): string {
  return encodeURIComponent(seg).replace(
    /[!'()*]/g,
    c => '%' + c.charCodeAt(0).toString(16).toUpperCase()
  )
}

function canonicalUriOf(pathname: string): string {
  if (!pathname || pathname === '/') return '/'
  return pathname
    .split('/')
    .map(seg => {
      let decoded = seg
      try {
        decoded = decodeURIComponent(seg)
      } catch {
        decoded = seg
      }
      return awsEncodeUriSegment(decoded)
    })
    .join('/')
}

function canonicalQueryOf(searchParams: URLSearchParams): string {
  const pairs: [string, string][] = []
  searchParams.forEach((value, key) => {
    pairs.push([awsEncodeUriSegment(key), awsEncodeUriSegment(value)])
  })
  pairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
  return pairs.map(([k, v]) => `${k}=${v}`).join('&')
}

export type AwsV4SignInput = {
  method: string
  url: string
  region: string
  service?: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  body?: string
  headers?: Record<string, string>
  now?: Date
}

export type AwsV4SignedHeaders = {
  headers: Record<string, string>
  canonicalRequest: string
  stringToSign: string
  credentialScope: string
  signedHeaders: string
  signature: string
}

export async function signAwsV4(input: AwsV4SignInput): Promise<AwsV4SignedHeaders> {
  const parsed = new URL(input.url)
  const method = input.method.toUpperCase()
  const region = input.region || 'us-east-1'
  const service = input.service || 's3'
  const now = input.now ?? new Date()
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const amzDate = iso.slice(0, 15) + 'Z'
  const dateStamp = iso.slice(0, 8)
  const payloadHash = await sha256Hex(input.body ?? '')

  const lowerHeaders = new Map<string, string>()
  for (const [k, v] of Object.entries(input.headers || {})) {
    lowerHeaders.set(k.toLowerCase(), v.trim().replace(/\s+/g, ' '))
  }
  lowerHeaders.set('host', parsed.host)
  lowerHeaders.set('x-amz-content-sha256', payloadHash)
  lowerHeaders.set('x-amz-date', amzDate)
  if (input.sessionToken) {
    lowerHeaders.set('x-amz-security-token', input.sessionToken)
  }

  const sortedNames = [...lowerHeaders.keys()].sort()
  const canonicalHeaders = sortedNames.map(k => `${k}:${lowerHeaders.get(k)}\n`).join('')
  const signedHeaders = sortedNames.join(';')
  const canonicalRequest = [
    method,
    canonicalUriOf(parsed.pathname),
    canonicalQueryOf(parsed.searchParams),
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n')

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest)
  ].join('\n')

  const kDate = await hmacSha256(utf8.encode('AWS4' + input.secretAccessKey), dateStamp)
  const kRegion = await hmacSha256(kDate, region)
  const kService = await hmacSha256(kRegion, service)
  const kSigning = await hmacSha256(kService, 'aws4_request')
  const signature = toHex(await hmacSha256(kSigning, stringToSign))

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`

  const headers: Record<string, string> = {
    ...(input.headers || {}),
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization
  }
  if (input.sessionToken) headers['x-amz-security-token'] = input.sessionToken

  return { headers, canonicalRequest, stringToSign, credentialScope, signedHeaders, signature }
}

// 1. WebDAV Adapter
export const webdavAdapter: SyncAdapter = {
  id: 'dav',
  label: 'WebDAV',
  async get(path, creds, match) {
    const headers: Record<string, string> = { ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'GET',
      headers
    })
    if (!res.ok) throw httpError(res.status)
    return { body: await res.text(), etag: res.headers.get('etag'), status: res.status }
  },
  async put(path, body, creds, match) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(creds.headers || {})
    }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    else headers['If-None-Match'] = '*'
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'PUT',
      headers,
      body
    })
    if (!res.ok) throw httpError(res.status)
    return { etag: res.headers.get('etag'), status: res.status }
  },
  async remove(path, creds, match) {
    const headers: Record<string, string> = { ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'DELETE',
      headers
    })
    if (!res.ok && res.status !== 404) throw httpError(res.status)
  },
  async test(creds) {
    const headers: Record<string, string> = { ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    const res = await safeFetch(creds.url, {
      method: 'OPTIONS',
      headers
    })
    return { ok: res.ok, status: res.status, message: res.ok ? 'WebDAV reachable' : `HTTP ${res.status}` }
  }
}

// 2. NKDB Private Server Adapter
export const privateServerAdapter: SyncAdapter = {
  id: 'private',
  label: 'NKDB Private Server',
  async get(path, creds, match) {
    const headers: Record<string, string> = { 'X-NKDB-Space': '1', ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'GET',
      headers
    })
    if (!res.ok) throw httpError(res.status)
    if (res.headers.get('X-NKDB-Sync') !== '1') throw httpError(428, 'Missing X-NKDB-Sync header')
    return { body: await res.text(), etag: res.headers.get('etag'), status: res.status }
  },
  async put(path, body, creds, match) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-NKDB-Space': '1',
      ...(creds.headers || {})
    }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    else headers['If-None-Match'] = '*'
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'POST',
      headers,
      body
    })
    if (!res.ok) throw httpError(res.status)
    if (res.headers.get('X-NKDB-Sync') !== '1') throw httpError(428, 'Missing X-NKDB-Sync header')
    return { etag: res.headers.get('etag'), status: res.status }
  },
  async remove(path, creds, match) {
    const headers: Record<string, string> = { 'X-NKDB-Space': '1', ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'DELETE',
      headers
    })
    if (!res.ok && res.status !== 404) throw httpError(res.status)
  },
  async test(creds) {
    const headers: Record<string, string> = { 'X-NKDB-Space': '1', ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    const res = await safeFetch(creds.url, {
      method: 'GET',
      headers
    })
    const syncHeader = res.headers.get('X-NKDB-Sync') === '1'
    return {
      ok: (res.ok || res.status === 404) && syncHeader,
      status: res.status,
      message: syncHeader ? 'Private server ready' : 'Missing X-NKDB-Sync header'
    }
  }
}

// 3. S3-Compatible Object Storage Adapter (SigV4 + presigned prefix support)
function s3ObjectUrl(creds: SyncCredentials, path: string): string {
  const parts = [creds.bucket, creds.prefix, path]
    .filter((p): p is string => !!p && !!p.trim())
    .map(p => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
  return joinUrl(creds.url, parts.join('/'))
}

async function s3Headers(
  method: string,
  url: string,
  creds: SyncCredentials,
  body?: string,
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const baseHeaders: Record<string, string> = { ...(creds.headers || {}), ...extra }
  if (creds.accessKeyId && creds.secretAccessKey) {
    const signed = await signAwsV4({
      method,
      url,
      region: creds.region || 'us-east-1',
      service: creds.service || 's3',
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
      sessionToken: creds.sessionToken,
      body,
      headers: baseHeaders
    })
    return signed.headers
  }
  const auth = authHeader(creds)
  if (auth) baseHeaders.Authorization = auth
  return baseHeaders
}

export const s3CompatibleAdapter: SyncAdapter = {
  id: 's3',
  label: 'S3-Compatible Storage',
  async get(path, creds, match) {
    const url = s3ObjectUrl(creds, path)
    const extra: Record<string, string> = {}
    if (match) extra['If-Match'] = match
    const headers = await s3Headers('GET', url, creds, '', extra)
    const res = await safeFetch(url, { method: 'GET', headers })
    if (!res.ok) throw httpError(res.status)
    return { body: await res.text(), etag: res.headers.get('etag'), status: res.status }
  },
  async put(path, body, creds, match) {
    const url = s3ObjectUrl(creds, path)
    const extra: Record<string, string> = { 'Content-Type': 'application/json' }
    if (match) extra['If-Match'] = match
    else extra['If-None-Match'] = '*'
    const headers = await s3Headers('PUT', url, creds, body, extra)
    const res = await safeFetch(url, { method: 'PUT', headers, body })
    if (!res.ok) throw httpError(res.status)
    return { etag: res.headers.get('etag'), status: res.status }
  },
  async remove(path, creds, match) {
    const url = s3ObjectUrl(creds, path)
    const extra: Record<string, string> = {}
    if (match) extra['If-Match'] = match
    const headers = await s3Headers('DELETE', url, creds, '', extra)
    const res = await safeFetch(url, { method: 'DELETE', headers })
    if (!res.ok && res.status !== 404) throw httpError(res.status)
  },
  async test(creds) {
    const url = s3ObjectUrl(creds, '')
    const headers = await s3Headers('HEAD', url, creds, '')
    const res = await safeFetch(url, { method: 'HEAD', headers })
    return { ok: res.ok, status: res.status, message: res.ok ? 'S3 bucket reachable' : `HTTP ${res.status}` }
  }
}

// 4. Git Repository Adapter (GitHub & GitLab Contents REST API with base64 + SHA locking)
function gitBaseHeaders(creds: SyncCredentials): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(creds.headers || {})
  }
  const provider = creds.gitProvider || 'github'
  if (provider === 'gitlab') {
    if (creds.token) headers['PRIVATE-TOKEN'] = creds.token
    else if (creds.auth) headers.Authorization = creds.auth
  } else {
    headers.Accept = 'application/vnd.github+json'
    if (creds.token) headers.Authorization = `Bearer ${creds.token}`
    else if (creds.auth) headers.Authorization = creds.auth
  }
  return headers
}

function githubContentsUrl(creds: SyncCredentials, path: string): string {
  const apiBase = (creds.url || 'https://api.github.com').replace(/\/+$/, '')
  const owner = encodeURIComponent(creds.owner || '')
  const repo = encodeURIComponent(creds.repo || '')
  const cleanPath = path
    .replace(/^\/+/, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/')
  const ref = creds.branch ? `?ref=${encodeURIComponent(creds.branch)}` : ''
  return `${apiBase}/repos/${owner}/${repo}/contents/${cleanPath}${ref}`
}

function gitlabFileUrl(creds: SyncCredentials, path: string, includeRef = false): string {
  const apiBase = (creds.url || 'https://gitlab.com/api/v4').replace(/\/+$/, '')
  const projectId = encodeURIComponent(creds.projectId || `${creds.owner || ''}/${creds.repo || ''}`)
  const encodedPath = encodeURIComponent(path.replace(/^\/+/, ''))
  const ref = includeRef ? `?ref=${encodeURIComponent(creds.branch || 'main')}` : ''
  return `${apiBase}/projects/${projectId}/repository/files/${encodedPath}${ref}`
}

export const gitRepoAdapter: SyncAdapter = {
  id: 'git',
  label: 'Git Repository (GitHub / GitLab)',
  async get(path, creds, _match) {
    const provider = creds.gitProvider || 'github'
    const headers = gitBaseHeaders(creds)
    const url = provider === 'gitlab' ? gitlabFileUrl(creds, path, true) : githubContentsUrl(creds, path)
    const res = await safeFetch(url, { method: 'GET', headers })
    if (!res.ok) throw httpError(res.status)
    const payload = (await res.json()) as {
      content?: string
      encoding?: string
      size?: number
      sha?: string
      blob_id?: string
      last_commit_id?: string
    }
    if (payload.encoding === 'none' || (typeof payload.size === 'number' && payload.size > 0 && !payload.content)) {
      throw httpError(413, 'File exceeds Git Contents API inline size limit')
    }
    if (typeof payload.content !== 'string') throw httpError(422, 'Missing base64 file content')
    const sha = provider === 'gitlab' ? payload.last_commit_id || payload.blob_id || null : payload.sha || null
    const etag = sha ? `"${sha}"` : res.headers.get('etag')
    return { body: decodeBase64Utf8(payload.content), sha, etag, status: res.status }
  },
  async put(path, body, creds, match) {
    const provider = creds.gitProvider || 'github'
    const headers = { ...gitBaseHeaders(creds), 'Content-Type': 'application/json' }
    const content = encodeBase64Utf8(body)
    const message = creds.commitMessage || `Update ${path}`
    const shaLock = stripQuotes(match)

    if (provider === 'gitlab') {
      const url = gitlabFileUrl(creds, path, false)
      const method = shaLock ? 'PUT' : 'POST'
      const payload: Record<string, string> = {
        branch: creds.branch || 'main',
        content,
        encoding: 'base64',
        commit_message: message
      }
      if (shaLock) payload.last_commit_id = shaLock
      const res = await safeFetch(url, {
        method,
        headers,
        body: JSON.stringify(payload)
      })
      if (!res.ok) throw httpError(res.status)
      const json = (await res.json().catch(() => ({}))) as { file_path?: string; branch?: string; commit_id?: string }
      const nextSha = json.commit_id || null
      return { sha: nextSha, etag: nextSha ? `"${stripQuotes(nextSha)}"` : null, status: res.status }
    }

    // GitHub Contents API
    const url = githubContentsUrl({ ...creds, branch: undefined }, path)
    const payload: Record<string, string> = {
      message,
      content
    }
    if (creds.branch) payload.branch = creds.branch
    if (shaLock) payload.sha = shaLock
    const res = await safeFetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload)
    })
    if (!res.ok) throw httpError(res.status)
    const json = (await res.json().catch(() => ({}))) as { content?: { sha?: string } }
    const nextSha = json.content?.sha || null
    const etag = nextSha ? `"${nextSha}"` : res.headers.get('etag')
    return { sha: nextSha, etag, status: res.status }
  },
  async remove(path, creds, match) {
    const provider = creds.gitProvider || 'github'
    const headers = { ...gitBaseHeaders(creds), 'Content-Type': 'application/json' }
    const shaLock = stripQuotes(match)
    const message = creds.commitMessage || `Delete ${path}`

    if (provider === 'gitlab') {
      const url = gitlabFileUrl(creds, path, false)
      const payload: Record<string, string> = {
        branch: creds.branch || 'main',
        commit_message: message
      }
      if (shaLock) payload.last_commit_id = shaLock
      const res = await safeFetch(url, {
        method: 'DELETE',
        headers,
        body: JSON.stringify(payload)
      })
      if (!res.ok && res.status !== 404) throw httpError(res.status)
      return
    }

    const url = githubContentsUrl({ ...creds, branch: undefined }, path)
    const payload: Record<string, string> = { message, sha: shaLock }
    if (creds.branch) payload.branch = creds.branch
    const res = await safeFetch(url, {
      method: 'DELETE',
      headers,
      body: JSON.stringify(payload)
    })
    if (!res.ok && res.status !== 404) throw httpError(res.status)
  },
  async test(creds) {
    const provider = creds.gitProvider || 'github'
    const headers = gitBaseHeaders(creds)
    const url =
      provider === 'gitlab'
        ? `${(creds.url || 'https://gitlab.com/api/v4').replace(/\/+$/, '')}/projects/${encodeURIComponent(creds.projectId || `${creds.owner || ''}/${creds.repo || ''}`)}`
        : `${(creds.url || 'https://api.github.com').replace(/\/+$/, '')}/repos/${encodeURIComponent(creds.owner || '')}/${encodeURIComponent(creds.repo || '')}`
    const res = await safeFetch(url, { method: 'GET', headers })
    return {
      ok: res.ok,
      status: res.status,
      message: res.ok ? `${provider} repository reachable` : `HTTP ${res.status}`
    }
  }
}

// 5. Generic REST / KV Storage Adapter (e.g. Cloudflare Worker / Supabase Storage REST)
export const genericRestAdapter: SyncAdapter = {
  id: 'rest',
  label: 'Generic REST / KV Storage',
  async get(path, creds, match) {
    const headers: Record<string, string> = { Accept: 'application/json', ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'GET',
      headers
    })
    if (!res.ok) throw httpError(res.status)
    return { body: await res.text(), etag: res.headers.get('etag'), status: res.status }
  },
  async put(path, body, creds, match) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(creds.headers || {})
    }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (!match || match === '*') headers['If-None-Match'] = '*'
    else headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'PUT',
      headers,
      body
    })
    if (!res.ok) throw httpError(res.status)
    return { etag: res.headers.get('etag'), status: res.status }
  },
  async remove(path, creds, match) {
    const headers: Record<string, string> = { ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    if (match) headers['If-Match'] = match
    const res = await safeFetch(joinUrl(creds.url, path), {
      method: 'DELETE',
      headers
    })
    if (!res.ok && res.status !== 404) throw httpError(res.status)
  },
  async test(creds) {
    const headers: Record<string, string> = { ...(creds.headers || {}) }
    const auth = authHeader(creds)
    if (auth) headers.Authorization = auth
    const res = await safeFetch(creds.url, {
      method: 'HEAD',
      headers
    })
    return { ok: res.ok, status: res.status, message: res.ok ? 'REST endpoint reachable' : `HTTP ${res.status}` }
  }
}

// Adapter Registry
const registry = new Map<string, SyncAdapter>()

export function registerSyncAdapter(adapter: SyncAdapter): void {
  if (!adapter || !adapter.id?.trim()) throw new Error('Invalid sync adapter')
  registry.set(adapter.id, adapter)
}

export function unregisterSyncAdapter(id: string): boolean {
  return registry.delete(id)
}

export function getSyncAdapter(id: string): SyncAdapter | undefined {
  return registry.get(id)
}

export function listSyncAdapters(): SyncAdapter[] {
  return [...registry.values()]
}

// Pre-register built-in adapters
registerSyncAdapter(webdavAdapter)
registerSyncAdapter(privateServerAdapter)
registerSyncAdapter(s3CompatibleAdapter)
registerSyncAdapter(gitRepoAdapter)
registerSyncAdapter(genericRestAdapter)
