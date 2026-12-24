// An imitation of the few parts of Google Drive and Sheets the app uses, kept in memory.
// It is strict: an unknown request or a mistake in a request is an error, and a failed batch changes nothing.
export class FakeGoogle {
  constructor() { this.files = new Map(); this.n = 0; this.fail = null; this.log = []; }

  request = async (url, body, method = body ? 'POST' : 'GET') => {
    const u = new URL(url), path = u.pathname;
    this.log.push(`${method} ${path}`);
    if (this.before) await this.before(method, path);
    if (this.fail === 'before') throw new Error('offline');
    const out = structuredClone(this.answer(u, path, body, method));
    if (this.fail === 'after' && method === 'POST') throw new Error('answer lost'); // applied, but the app never hears it
    return out;
  };

  answer(u, path, body, method) {
    let m;
    if (path === '/drive/v3/files' && method === 'GET') return { files: [...this.files.values()].filter((f) => !f.trashed && f.props?.mycoins).map((f) => ({ id: f.id, name: f.name })) };
    if (path === '/drive/v3/files' && method === 'POST') {
      const id = `sheet${++this.n}`;
      this.files.set(id, { id, name: body.name, props: body.appProperties, tabs: new Map([[0, { title: 'Sheet1', rows: [] }]]) });
      return { id };
    }
    if ((m = path.match(/^\/drive\/v3\/files\/(\w+)$/))) return { trashed: !!this.files.get(m[1]).trashed };
    if ((m = path.match(/^\/v4\/spreadsheets\/(\w+)$/))) return { sheets: [...this.files.get(m[1]).tabs].map(([sheetId, t]) => ({ properties: { sheetId, title: t.title } })) };
    if ((m = path.match(/^\/v4\/spreadsheets\/(\w+)\/values:batchGet$/))) {
      const f = this.files.get(m[1]);
      return { valueRanges: u.searchParams.getAll('ranges').map((r) => {
        const t = [...f.tabs.values()].find((x) => `'${x.title}'` === r);
        if (!t) throw new Error(`no range ${r}`);
        // Like the real one: empty cells at the end of a row, and empty rows at the end, are left out.
        const values = t.rows.map((row) => { const v = Array.from(row, (c) => c ?? ''); while (v.length && v.at(-1) === '') v.pop(); return v; });
        while (values.length && !values.at(-1).length) values.pop();
        return values.length ? { range: r, values } : { range: r };
      }) };
    }
    if ((m = path.match(/^\/v4\/spreadsheets\/(\w+):batchUpdate$/))) {
      const f = this.files.get(m[1]), tabs = structuredClone(f.tabs);
      const val = (c) => { const v = c.userEnteredValue; if (!v) return ''; if ('numberValue' in v) { if (!Number.isFinite(v.numberValue)) throw new Error('bad number'); return v.numberValue; } if (typeof v.stringValue !== 'string') throw new Error('bad value'); return v.stringValue; };
      const tab = (id) => { const t = tabs.get(id); if (!t) throw new Error(`no tab ${id}`); return t; };
      for (const r of body.requests) {
        if (r.addSheet) { const p = r.addSheet.properties; if (tabs.has(p.sheetId)) throw new Error('tab exists'); tabs.set(p.sheetId, { title: p.title, rows: [] }); }
        else if (r.deleteSheet) tabs.delete(r.deleteSheet.sheetId);
        else if (r.updateCells) {
          const { sheetId, rowIndex, columnIndex } = r.updateCells.start, t = tab(sheetId);
          r.updateCells.rows.forEach((row, i) => row.values.forEach((c, k) => { while (t.rows.length <= rowIndex + i) t.rows.push([]); t.rows[rowIndex + i][columnIndex + k] = val(c); }));
        } else if (r.appendCells) {
          const t = tab(r.appendCells.sheetId);
          while (t.rows.length && !t.rows.at(-1).some((v) => v !== '' && v != null)) t.rows.pop();
          t.rows.push(...r.appendCells.rows.map((row) => row.values.map(val)));
        } else throw new Error(`unknown request ${Object.keys(r)}`);
      }
      f.tabs = tabs;
      return {};
    }
    throw new Error(`unknown address ${method} ${path}`);
  }

  tab(title, file = 'sheet1') { return [...this.files.get(file).tabs.values()].find((t) => t.title === title); }
  /** Changes a cell the way a person would in the Sheet. */
  type(title, find, column, value) {
    const t = this.tab(title), row = t.rows.find((r, i) => i && r.includes(find));
    row[t.rows[0].indexOf(column)] = value;
  }
}
