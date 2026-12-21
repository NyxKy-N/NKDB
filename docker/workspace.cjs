// The workspace protocol is opt-in. A legacy project whose name begins with
// nkdbw_ or nkdbp_ must never occupy the same storage key as an index or part.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const strong = value => typeof value === 'string' && /^"[\x21\x23-\x7e]{1,512}"$/.test(value);

function validIndex(data) {
  if (!Array.isArray(data.items) || data.items.length > 5000) return false;
  const ids = new Set(), revisions = new Set();
  for (const item of data.items) {
    if (!object(item) || !uuid(item.id) || !uuid(item.rev) || !strong(item.tag) ||
        ids.has(item.id) || revisions.has(item.rev) ||
        (item.deleted !== undefined && typeof item.deleted !== 'boolean')) return false;
    ids.add(item.id);
    revisions.add(item.rev);
  }
  return true;
}

function validPart(data, id) {
  const p = data.project;
  return uuid(data.id) && uuid(data.rev) && id === 'nkdbp_' + data.rev && object(p) && p.format === 'deepDB/2' &&
    typeof p.name === 'string' && p.name.trim().length > 0 && object(p.data) &&
    typeof p.database === 'string' && Array.isArray(p.history) && p.history.length <= 30 && object(p.meta);
}

function workspace(id) {
  const manifest = /^nkdbw_[\w-]{1,90}$/.test(id);
  if (!manifest && !/^nkdbp_[a-f0-9]{32}$/.test(id)) return null;
  return {
    manifest,
    file: id + (manifest ? '.nkspace' : '.nkpart'),
    limit: (manifest ? 2 : 32) * 1024 * 1024,
    accepts(headers) {
      const create = headers['if-none-match'], replace = headers['if-match'];
      return (create === '*' && replace === undefined) ||
        (manifest && create === undefined && strong(replace));
    },
    parse(bytes) {
      const envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      const data = envelope?.data;
      if (!object(data) || !uuid(data.uid) ||
          !(manifest ? envelope.format === 'NKDB/workspace1' && validIndex(data)
            : envelope.format === 'NKDB/part1' && validPart(data, id))) throw Error('Invalid workspace');
      return data;
    },
    // Missing references must be tombstoned explicitly. An interrupted or
    // partial client may never replace the whole workspace with its subset.
    follows(previous, next) {
      const ids = new Set(next.items.map(item => item.id));
      return previous.uid === next.uid && previous.items.every(item => ids.has(item.id));
    },
  };
}
module.exports = workspace;
