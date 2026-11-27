import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './fake-d1.mjs';
import * as G from './groceries.js';
import { BadRequest, NotFound } from './model.js';

const S = { stores: [{ name: 'Kroger', tab: true }, { name: 'Costco', tab: true }, { name: "Trader Joe's", tab: false }] };
const fresh = () => { G._reset(); return fakeD1(); };

test('add, list by store, unknown store rejected, Other for none', async () => {
  const db = fresh();
  await G.addItem(db, S, '  Milk   2% ', 'Kroger');
  await G.addItem(db, S, 'Paper towels', 'Costco');
  await G.addItem(db, S, 'Batteries', null);
  await assert.rejects(G.addItem(db, S, 'x', 'Walmart'), BadRequest);
  await assert.rejects(G.addItem(db, S, '   ', 'Kroger'), BadRequest);
  const r = await G.shopping(db, S);
  assert.deepEqual(r.items.map((i) => [i.name, i.store]), [['Milk 2%', 'Kroger'], ['Paper towels', 'Costco'], ['Batteries', 'Other']]);
  assert.deepEqual(r.got, []);
});

test('tick moves to got (24 h), untick puts back, old ticks are purged after a week', async () => {
  const db = fresh();
  const a = await G.addItem(db, S, 'Eggs', 'Kroger');
  await G.setItem(db, S, a.id, true);
  let r = await G.shopping(db, S);
  assert.equal(r.items.length, 0);
  assert.equal(r.got[0].name, 'Eggs');
  await G.setItem(db, S, a.id, false);
  r = await G.shopping(db, S);
  assert.equal(r.items[0].name, 'Eggs');
  await G.setItem(db, S, a.id, true);
  assert.equal((await G.shopping(db, S, Date.now() + 2 * 864e5)).got.length, 0); // out of the drawer
  assert.equal(db._sql.prepare('SELECT COUNT(*) c FROM items').get().c, 1); // but kept
  await G.shopping(db, S, Date.now() + 8 * 864e5);
  assert.equal(db._sql.prepare('SELECT COUNT(*) c FROM items').get().c, 0);
});

test('adding a duplicate returns the one already there; re-adding a ticked item revives it', async () => {
  const db = fresh();
  const a = await G.addItem(db, S, 'Bananas', 'Kroger');
  const b = await G.addItem(db, S, 'bananas', 'Kroger');
  assert.equal(b.id, a.id);
  assert.equal(b.existing, true);
  const c = await G.addItem(db, S, 'Bananas', 'Costco'); // another store is another item
  assert.notEqual(c.id, a.id);
  await G.setItem(db, S, a.id, true);
  const d = await G.addItem(db, S, 'Bananas', 'Kroger');
  assert.equal(d.id, a.id);
  const r = await G.shopping(db, S);
  assert.equal(r.items.filter((i) => i.name === 'Bananas').length, 2);
  assert.equal(r.got.length, 0);
});

test('edit: rename, move store, note; bad ids and fields refused', async () => {
  const db = fresh();
  const a = await G.addItem(db, S, 'Cheese', 'Kroger');
  await G.updateItem(db, S, a.id, { name: 'Shredded cheese', store: 'Costco', note: 'Mexican blend' });
  let r = await G.shopping(db, S);
  assert.deepEqual(r.items[0], { id: a.id, name: 'Shredded cheese', note: 'Mexican blend', store: 'Costco' });
  await G.updateItem(db, S, a.id, { store: null });
  r = await G.shopping(db, S);
  assert.equal(r.items[0].store, 'Other');
  await assert.rejects(G.updateItem(db, S, a.id, { done: 'yes' }), BadRequest);
  await assert.rejects(G.updateItem(db, S, "x' OR 1=1 --", { done: true }), BadRequest);
  await assert.rejects(G.updateItem(db, S, 'nope', { done: true }), NotFound);
  await G.deleteItem(db, a.id);
  assert.equal((await G.shopping(db, S)).items.length, 0);
});

test('a store removed from settings shows as Other instead of vanishing', async () => {
  const db = fresh();
  await G.addItem(db, S, 'Dumplings', "Trader Joe's");
  const r = await G.shopping(db, { stores: [{ name: 'Kroger' }] });
  assert.equal(r.items[0].store, 'Other');
});

test('import a pasted shared note: bullets, checkboxes, store headings, done lines, dupes', async () => {
  const db = fresh();
  await G.addItem(db, S, 'Milk', 'Kroger');
  const note = [
    'Grocery list', 'Groceries:', '- Bread', '• Apples', '', 'Kroger:', '☐ Milk', '◯ Yogurt', '- [x] Coffee', '✓ Lettuce',
    '## Costco', '1. Paper towels', '2) Olive oil', 'Trader joes', 'Dumplings', 'Random heading:', 'Tape',
  ].join('\n');
  assert.deepEqual(G.parseList(S, note, null).map((x) => [x.name, x.store]), [
    ['Bread', null], ['Apples', null], ['Milk', 'Kroger'], ['Yogurt', 'Kroger'],
    ['Paper towels', 'Costco'], ['Olive oil', 'Costco'], ['Dumplings', "Trader Joe's"], ['Tape', null],
  ]);
  const r = await G.importItems(db, S, note, null);
  assert.deepEqual(r, { added: 7, skipped: 1 });
  const list = await G.shopping(db, S);
  assert.deepEqual(list.items.map((i) => i.name), ['Milk', 'Bread', 'Apples', 'Yogurt', 'Paper towels', 'Olive oil', 'Dumplings', 'Tape']);
  await assert.rejects(G.importItems(db, S, '\n\n', null), BadRequest);
});

test('clear removes ticked items only', async () => {
  const db = fresh();
  const a = await G.addItem(db, S, 'A', null);
  await G.addItem(db, S, 'B', null);
  await G.setItem(db, S, a.id, true);
  assert.deepEqual(await G.clearGot(db), { cleared: 1 });
  const r = await G.shopping(db, S);
  assert.deepEqual([r.items.length, r.got.length], [1, 0]);
});

test('seed fills an empty local database once', async () => {
  const db = fresh();
  await G.seed(db, S);
  await G.seed(db, S);
  const r = await G.shopping(db, S);
  assert.equal(r.items.length + r.got.length, 14);
});
