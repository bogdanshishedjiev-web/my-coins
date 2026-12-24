// Runs SQL away from the screen, on a throw-away copy of the records. Nothing here can reach the real ones.
importScripts('../vendor/sql-wasm.js');

let db;
const ready = initSqlJs({ locateFile: (f) => new URL(`../vendor/${f}`, self.location.href).href });

const TABLES = {
  records: 'id TEXT, date TEXT, year INTEGER, month TEXT, weekday TEXT, type TEXT, category TEXT, account TEXT, from_coin TEXT, to_coin TEXT, amount REAL, original_amount REAL, original_currency TEXT, tags TEXT, note TEXT',
  record_tags: 'record_id TEXT, tag TEXT',
  coins: 'name TEXT, kind TEXT, currency TEXT, balance REAL, limit_amount REAL, hidden INTEGER',
};

onmessage = async ({ data }) => {
  try {
    const SQL = await ready;
    if (data.tables) {
      db?.close();
      db = new SQL.Database();
      for (const [name, cols] of Object.entries(TABLES)) {
        db.run(`CREATE TABLE ${name} (${cols})`);
        const add = db.prepare(`INSERT INTO ${name} VALUES (${cols.split(',').map(() => '?').join(',')})`);
        db.run('BEGIN');
        for (const row of data.tables[name]) add.run(row);
        db.run('COMMIT');
        add.free();
      }
      // Upper and lower case are treated the same for every alphabet, not only the English one.
      db.create_function('lower', (s) => (s == null ? null : String(s).toLowerCase()));
      db.create_function('upper', (s) => (s == null ? null : String(s).toUpperCase()));
      db.run('PRAGMA query_only = ON');
    }
    if (data.sql === undefined) return postMessage({ id: data.id, ok: true });
    const st = db.prepare(data.sql);
    const cols = st.getColumnNames(), rows = [];
    let more = false;
    while (st.step()) {
      if (rows.length >= 5000) { more = true; break; }
      rows.push(st.get());
    }
    st.free();
    postMessage({ id: data.id, cols, rows, more });
  } catch (e) {
    postMessage({ id: data.id, error: String(e.message ?? e) });
  }
};
