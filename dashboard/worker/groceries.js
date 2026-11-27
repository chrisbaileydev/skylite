// The family grocery list, kept in Cloudflare D1 (binding DB) instead of Todoist. Answers in the
// shapes the panel already draws:
//   { items: [{ id, name, note, store }], got: [{ id, name, store, at }] }
// items in the order added, got = ticked in the last 24 h (newest first). A store is one of the
// names in settings.stores; anything else, or none, shows as "Other". Ticked items are deleted
// for good a week after they were ticked.
import { BadRequest, NotFound, norm } from './model.js';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const GOT_FOR = 864e5, KEEP_FOR = 7 * 864e5;
const MAX_ITEMS = 500, MAX_IMPORT = 200;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    store TEXT,
    added_at TEXT NOT NULL,
    done_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS items_done ON items(done_at)',
];

// The table is made on first use (once per isolate), so a deploy needs no migration step.
let ready = null;
function schema(db) {
  if (!ready) ready = db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready = null; throw e; });
  return ready;
}
export function _reset() { ready = null; }

// eslint-disable-next-line no-control-regex
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const storeName = (S, s) => (s && S.stores.find((x) => x.name === s) ? s : 'Other');
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

function storeArg(S, store) {
  if (store == null || store === '' || store === 'Other') return null;
  const s = S.stores.find((x) => x.name === store);
  if (!s) throw new BadRequest('store');
  return s.name;
}
function nameArg(name) {
  const n = clean(name, 200);
  if (!n || n.length > 120) throw new BadRequest('name');
  return n;
}

export async function shopping(db, S, now = Date.now()) {
  await schema(db);
  await db.prepare('DELETE FROM items WHERE done_at IS NOT NULL AND done_at < ?').bind(new Date(now - KEEP_FOR).toISOString()).run();
  const { results } = await db.prepare('SELECT id, name, note, store, added_at, done_at FROM items ORDER BY added_at, rowid').all();
  const since = new Date(now - GOT_FOR).toISOString();
  return {
    items: results.filter((r) => !r.done_at).map((r) => ({ id: r.id, name: r.name, note: r.note || '', store: storeName(S, r.store) })),
    got: results.filter((r) => r.done_at && r.done_at >= since)
      .sort((a, b) => b.done_at.localeCompare(a.done_at))
      .map((r) => ({ id: r.id, name: r.name, store: storeName(S, r.store), at: r.done_at })),
  };
}

async function own(db, id) {
  if (!ID.test(id)) throw new BadRequest('id');
  await schema(db);
  const row = await db.prepare('SELECT id, name, note, store, done_at FROM items WHERE id = ?').bind(id).first();
  if (!row) throw new NotFound('item');
  return row;
}

// Tick / untick (the panel's one write), and from phones: rename, move to a store, edit the note.
export async function updateItem(db, S, id, b) {
  const row = await own(db, id);
  const set = [], args = [];
  if (b.done !== undefined) {
    if (typeof b.done !== 'boolean') throw new BadRequest('done');
    if (b.done && !row.done_at) { set.push('done_at = ?'); args.push(new Date().toISOString()); }
    if (!b.done && row.done_at) set.push('done_at = NULL');
  }
  if (b.name !== undefined) { set.push('name = ?'); args.push(nameArg(b.name)); }
  if (b.store !== undefined) { set.push('store = ?'); args.push(storeArg(S, b.store)); }
  if (b.note !== undefined) { set.push('note = ?'); args.push(clean(b.note, 200)); }
  if (set.length) await db.prepare('UPDATE items SET ' + set.join(', ') + ' WHERE id = ?').bind(...args, id).run();
}
export const setItem = (db, S, id, done) => updateItem(db, S, id, { done });

export async function deleteItem(db, id) {
  await own(db, id);
  await db.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
}

async function room(db, n) {
  const { c } = await db.prepare('SELECT COUNT(*) AS c FROM items WHERE done_at IS NULL').first();
  if (c + n > MAX_ITEMS) throw new BadRequest('full');
}

// Adding something already on the list (same name, same store) doesn't make a second copy, and
// adding something ticked in the last day puts that one back.
export async function addItem(db, S, name, store) {
  const n = nameArg(name), s = storeArg(S, store);
  await schema(db);
  const { results } = await db.prepare('SELECT id, name, note, store, done_at FROM items').all();
  const same = results.filter((r) => norm(r.name) === norm(n) && (r.store || null) === s);
  const open = same.find((r) => !r.done_at);
  if (open) return { id: open.id, name: open.name, note: open.note || '', store: storeName(S, s), existing: true };
  const back = same.filter((r) => r.done_at).sort((a, b) => b.done_at.localeCompare(a.done_at))[0];
  if (back) {
    await db.prepare('UPDATE items SET done_at = NULL, added_at = ? WHERE id = ?').bind(new Date().toISOString(), back.id).run();
    return { id: back.id, name: back.name, note: back.note || '', store: storeName(S, s) };
  }
  await room(db, 1);
  const id = newId();
  await db.prepare('INSERT INTO items (id, name, note, store, added_at) VALUES (?, ?, ?, ?, ?)').bind(id, n, '', s, new Date().toISOString()).run();
  return { id, name: n, note: '', store: storeName(S, s) };
}

// Pasted text (a shared note, say) to items. One item per line; bullets, checkboxes and
// numbering are dropped, lines already checked off are skipped, and a line that is just a
// store's name ("Costco:" or "## Kroger") puts the lines under it in that store.
export function parseList(S, text, store) {
  const out = [];
  let cur = store;
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (/^([-*•]\s*)?(\[[xX✓]\]|☑|✅|✓|✔)/.test(line)) continue;
    line = line.replace(/^#+\s*/, '').replace(/^([-*•◦▪]|\d+[.)])\s*/, '').replace(/^(\[\s?\]|☐|◯|○)\s*/, '').trim();
    const head = line.replace(/:$/, '').trim();
    if (/^(groceries|grocery list|shopping|shopping list|list|to buy)$/i.test(head)) { cur = store; continue; } // the note's own title
    const s = S.stores.find((x) => norm(x.name) === norm(head));
    if (s) { cur = s.name; continue; }
    if (/:$/.test(line)) { cur = store; continue; } // a heading that isn't a store: back to the default
    const name = clean(line, 200);
    if (name && name.length <= 120) out.push({ name, store: cur || null });
  }
  return out;
}

export async function importItems(db, S, text, store) {
  const s = storeArg(S, store);
  const list = parseList(S, text, s);
  if (!list.length) throw new BadRequest('empty');
  if (list.length > MAX_IMPORT) throw new BadRequest('too many');
  await schema(db);
  const { results } = await db.prepare('SELECT name, store FROM items WHERE done_at IS NULL').all();
  const have = new Set(results.map((r) => norm(r.name) + '|' + (r.store || '')));
  const fresh = list.filter((x) => { const k = norm(x.name) + '|' + (x.store || ''); return !have.has(k) && have.add(k); });
  await room(db, fresh.length);
  const t0 = Date.now();
  // Same order as the text: added_at a millisecond apart.
  if (fresh.length) {
    await db.batch(fresh.map((x, i) => db.prepare('INSERT INTO items (id, name, note, store, added_at) VALUES (?, ?, ?, ?, ?)')
      .bind(newId(), x.name, '', x.store, new Date(t0 + i).toISOString())));
  }
  return { added: fresh.length, skipped: list.length - fresh.length };
}

// "Clear" on phones: drop everything ticked, now instead of in a week.
export async function clearGot(db) {
  await schema(db);
  const r = await db.prepare('DELETE FROM items WHERE done_at IS NOT NULL').run();
  return { cleared: r.meta?.changes ?? 0 };
}

// Sample list for local mock runs (MOCK=1), only when the local database is empty.
export async function seed(db, S) {
  await schema(db);
  const { c } = await db.prepare('SELECT COUNT(*) AS c FROM items').first();
  if (c) return;
  const tabs = S.stores.filter((x) => x.tab).map((x) => x.name);
  // [name, which tab store (or none), note, ticked]
  const rows = [
    ['Bananas', 0], ['Baby spinach', 0], ['Milk', 0, '2%, gallon'], ['Greek yogurt', 0], ['Chicken thighs', 0],
    ['Paper towels', 1], ['Coffee beans', 1, 'Kirkland Colombian'], ['Olive oil', 1],
    ['Eggs', 2, 'Two dozen'], ['Tortillas', 2],
    ['Batteries (AA)', null], ['Birthday card', null],
    ['Shredded cheese', 0, '', 1], ['Apples', 2, '', 1],
  ];
  const t0 = Date.now() - 3600e3;
  await db.batch(rows.map(([n, i, note = '', done = 0], k) => db.prepare('INSERT INTO items (id, name, note, store, added_at, done_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(newId(), n, note, i == null ? null : tabs[i % Math.max(1, tabs.length)] || null, new Date(t0 + k * 1000).toISOString(), done ? new Date(t0 + 1800e3).toISOString() : null)));
}
