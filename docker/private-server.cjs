// Enable first-party WebDAV listing and the same-origin Docker endpoint only.
module.exports = function privateServer(source) {
  const marker = 'const dockerDAV = false; // Docker capability';
  if (source.split(marker).length !== 2) throw Error('Private Server integration needs review');
  return source.replace(marker, 'const dockerDAV = true;');
};
