const engine = initSqlJs();
const quote = (s) => '"' + String(s).replaceAll('"', '""') + '"';
self.onmessage = async ({ data: { bytes, sql, mode, table, rows } }) => {
  let db;
  try {
    const lib = await engine;
    db = new lib.Database(bytes?.length ? new Uint8Array(bytes) : undefined);
    db.run('PRAGMA foreign_keys=ON');
    const read = (s) => {
      const r = db.exec(s)[0];
      return r ? r.values.map((v) => Object.fromEntries(r.columns.map((k, i) => [k, v[i]]))) : [];
    };
    const schema = () =>
      read(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      ).map(({ name }) => ({
        name,
        fields: read('PRAGMA table_info(' + quote(name) + ')'),
        refs: read('PRAGMA foreign_key_list(' + quote(name) + ')'),
        unique: read('PRAGMA index_list(' + quote(name) + ')')
          .filter((i) => i.unique)
          .map((i) => read('PRAGMA index_info(' + quote(i.name) + ')').map((c) => c.name)),
      }));
    let result = [];
    if (mode === 'csv') {
      const [head, ...records] = rows;
      db.run('CREATE TABLE ' + quote(table) + ' (' + head.map(quote).join(',') + ')');
      for (const v of records)
        db.run('INSERT INTO ' + quote(table) + ' VALUES (' + head.map(() => '?').join(',') + ')', v);
    } else if (mode === 'steps') {
      for (const q of sql) result.push(db.exec(q)[0] || { columns: [], values: [] });
    } else if (sql) {
      for (const stmt of db.iterateStatements(sql)) {
        const columns = stmt.getColumnNames(),
          values = [];
        while (stmt.step()) if (values.length < 10000) values.push(stmt.get());
        if (columns.length) result.push({ columns, values });
      }
    }
    self.postMessage({ schema: schema(), result, bytes: db.export() });
  } catch (e) {
    self.postMessage({ error: e.message });
  } finally {
    db?.close();
  }
};
