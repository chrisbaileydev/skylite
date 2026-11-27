// Groceries on phones (/list): the same list the frame shows, grouped by store. Add, tick, edit,
// move between stores, paste in a list. Reads /api/shopping every 15 s and when the app comes back
// to the front, so ticks made on the frame or another phone show up quickly.
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
const EVERY = 15e3;

const S = { stores: [], items: [], got: [], filter: 'All', addStore: null, showGot: false, fresh: null, auth: false, offline: false };
const busy = new Set(); // ids with a write in flight: a refresh doesn't flip them back

// ------------------------------------------------------------ remembered on this phone only
const local = {
  get(k) { try { return localStorage.getItem('groceries.' + k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem('groceries.' + k); else localStorage.setItem('groceries.' + k, v); } catch { /* private mode */ } },
};

// ------------------------------------------------------------ network
async function api(method, path, body) {
  const opts = { method, redirect: 'manual', credentials: 'same-origin', headers: {} };
  if (body) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, opts); } catch { setNet({ offline: true }); throw { offline: true }; }
  if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403) { setNet({ auth: true }); throw { auth: true }; }
  setNet({});
  if (!r.ok) throw { status: r.status };
  return r.json();
}
function setNet({ auth = false, offline = false }) {
  if (S.auth === auth && S.offline === offline) return;
  S.auth = auth; S.offline = offline;
  const el = $('#status');
  el.classList.toggle('is-bad', auth || offline);
  el.textContent = auth ? 'Sign in needed · tap to reload' : offline ? 'Offline · showing the last copy' : 'Shared list';
}
$('#status').addEventListener('click', () => { if (S.auth) location.reload(); });

async function refresh() {
  try {
    const j = await api('GET', '/api/shopping');
    // Keep what this phone just changed until its write lands.
    const mine = (list) => list.filter((i) => busy.has(i.id));
    const keepItems = mine(S.items), keepGot = mine(S.got);
    S.items = j.items.filter((i) => !busy.has(i.id)).concat(keepItems);
    S.got = j.got.filter((i) => !busy.has(i.id)).concat(keepGot);
    paint();
  } catch { /* status line says why */ }
}

// ------------------------------------------------------------ stores
const store = (name) => S.stores.find((s) => s.name === name);
const colorVars = (name) => { const s = store(name); return s && s.color ? `--sc:${s.color};--si:${s.ink || '#FFFFFF'}` : ''; };
function groups(list) {
  const names = S.stores.map((s) => s.name).concat(['Other']);
  return names.map((n) => [n, list.filter((i) => i.store === n)]).filter((g) => g[1].length);
}
function shown(list) { return S.filter === 'All' ? list : list.filter((i) => i.store === S.filter); }

// ------------------------------------------------------------ paint
function row(i, done) {
  return `<div class="row${done ? ' is-done' : ''}${S.fresh === i.id ? ' is-new' : ''}" data-id="${esc(i.id)}">` +
    `<button class="tick" data-tick="${esc(i.id)}" aria-label="${done ? 'Put back ' : 'Got '}${esc(i.name)}"><span class="box">${CHECK}</span></button>` +
    `<button class="name" data-edit="${esc(i.id)}"><b>${esc(i.name)}</b>${i.note ? `<small>${esc(i.note)}</small>` : ''}</button>` +
    (done && S.filter === 'All' && i.store !== 'Other' ? `<span class="tag" style="${colorVars(i.store)}">${esc(i.store)}</span>` : '') +
    '</div>';
}

function paint() {
  const all = S.items;
  if (S.filter !== 'All' && !all.some((i) => i.store === S.filter) && !S.stores.some((s) => s.name === S.filter) && S.filter !== 'Other') S.filter = 'All';
  $('#count').innerHTML = `<span class="num">${all.length}</span>to get`;

  const chips = [['All', all.length]].concat(groups(all).map((g) => [g[0], g[1].length]));
  if (S.filter !== 'All' && !chips.some((c) => c[0] === S.filter)) chips.push([S.filter, 0]);
  $('#chips').innerHTML = chips.map(([n, c]) =>
    `<button class="chip${S.filter === n ? ' is-on' : ''}" data-filter="${esc(n)}">${esc(n)} <span class="num">${c}</span></button>`).join('');

  const list = shown(all), got = shown(S.got);
  let html = '';
  if (!list.length) {
    html = all.length || S.filter !== 'All'
      ? `<div class="empty"><div class="serif">Nothing for ${esc(S.filter)}.</div><p>Add something below, or pick another store.</p></div>`
      : '<div class="empty"><div class="serif">All stocked up.<br><i>Nothing left to buy.</i></div><p>Add something below, or bring over your old list.</p><button data-import>Paste a list</button></div>';
  } else if (S.filter === 'All') {
    html = groups(list).map(([n, items]) =>
      `<div class="group-h" style="${colorVars(n)}"><span class="dot"></span><b>${esc(n)}</b><span class="num">${items.length}</span></div>` +
      items.map((i) => row(i, false)).join('')).join('');
  } else {
    html = list.map((i) => row(i, false)).join('');
  }
  if (got.length) {
    html += `<section class="got"><button class="got-h" data-got><span>Got it (${got.length})</span><span>${S.showGot ? 'Hide' : 'Last 24 hours'}</span></button>` +
      (S.showGot ? got.map((i) => row(i, true)).join('') + '<button class="got-clear" data-clear>Clear ticked items</button>' : '') + '</section>';
  }
  $('#list').innerHTML = html;
  S.fresh = null;
  paintAddStore();
}

function defaultAddStore() {
  if (S.filter !== 'All' && S.filter !== 'Other') return S.filter;
  if (S.filter === 'Other') return null;
  const last = local.get('store');
  return last && store(last) ? last : null;
}
function paintAddStore() {
  const b = $('#addStore'), n = S.addStore;
  b.textContent = n || 'Any store';
  b.setAttribute('style', n ? colorVars(n) : '');
  $('#addInput').placeholder = n ? `Add to ${n}` : 'Add an item';
}

// ------------------------------------------------------------ toast
let toastTimer;
function toast(html, { undo, bad, ms = 4000 } = {}) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.className = 'toast is-in' + (bad ? ' is-bad' : '');
  t.innerHTML = `<span>${html}</span>` + (undo ? '<button>Undo</button>' : '');
  if (undo) t.querySelector('button').onclick = () => { t.className = 'toast'; undo(); };
  toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
}
const failed = (what) => toast(S.offline ? `You're offline, so that wasn't ${what}.` : S.auth ? 'Sign in again to save changes.' : `That wasn't ${what}. Try again in a moment.`, { bad: true });

// ------------------------------------------------------------ writes
async function tick(id, done) {
  const from = done ? S.items : S.got, i = from.find((x) => x.id === id);
  if (!i || busy.has(id)) return;
  busy.add(id);
  const el = document.querySelector(`.row[data-id="${CSS.escape(id)}"]`);
  if (el) { el.classList.toggle('is-done', done); el.classList.add('is-going'); }
  await new Promise((r) => setTimeout(r, 220));
  move(i, done);
  paint();
  if (done) toast(`Got <b>${esc(i.name)}</b>`, { undo: () => tick(id, false) });
  try { await api('POST', '/api/shopping/' + encodeURIComponent(id), { done }); } catch {
    move(i, !done); paint(); failed('saved');
  }
  busy.delete(id);
}
function move(i, done) {
  S.items = S.items.filter((x) => x.id !== i.id);
  S.got = S.got.filter((x) => x.id !== i.id);
  if (done) S.got.unshift({ ...i, at: new Date().toISOString() });
  else S.items.push(i);
}

async function add(name) {
  name = name.replace(/\s+/g, ' ').trim();
  if (!name) return;
  const s = S.addStore;
  const dupe = S.items.find((i) => norm(i.name) === norm(name) && i.store === (s || 'Other'));
  if (dupe) { S.fresh = dupe.id; paint(); toast(`<b>${esc(dupe.name)}</b> is already on the list`); return true; }
  try {
    const j = await api('POST', '/api/shopping', { name, store: s });
    S.got = S.got.filter((x) => x.id !== j.item.id);
    if (!S.items.some((x) => x.id === j.item.id)) S.items.push(j.item);
    S.fresh = j.item.id;
    if (s) local.set('store', s);
    paint();
    return true;
  } catch { failed('added'); return false; }
}

// ------------------------------------------------------------ sheets
function sheet(html, mount) {
  const layer = $('#sheet');
  layer.innerHTML = `<div class="scrim"></div><div class="sheet">${html}</div>`;
  layer.classList.add('is-open');
  const close = () => { layer.classList.remove('is-open'); layer.innerHTML = ''; };
  layer.querySelector('.scrim').onclick = close;
  mount(layer.querySelector('.sheet'), close);
}
function storePicker(current) {
  return '<div class="pick">' + S.stores.map((s) => s.name).concat(['Other']).map((n) =>
    `<button type="button" data-pick="${esc(n)}" class="${(current || 'Other') === n ? 'is-on' : ''}" style="${colorVars(n)}">${esc(n)}</button>`).join('') + '</div>';
}
function bindPicker(el, onPick) {
  el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
    el.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('is-on', x === b));
    onPick(b.dataset.pick === 'Other' ? null : b.dataset.pick);
  }));
}

function editSheet(id) {
  const i = S.items.find((x) => x.id === id) || S.got.find((x) => x.id === id);
  if (!i) return;
  let st = i.store === 'Other' ? null : i.store;
  sheet(`<h2>Edit item</h2>
    <label class="field"><span class="label">Item</span><input id="eName" maxlength="120" value="${esc(i.name)}"></label>
    <label class="field"><span class="label">Note</span><input id="eNote" maxlength="200" placeholder="Brand, size, how many…" value="${esc(i.note || '')}"></label>
    <div class="field"><span class="label">Store</span>${storePicker(st)}</div>
    <div class="actions"><button class="btn btn--bad" id="eDel">Delete</button><button class="btn btn--main" id="eSave">Save</button></div>`, (el, close) => {
    bindPicker(el, (s) => { st = s; });
    el.querySelector('#eSave').onclick = async () => {
      const name = el.querySelector('#eName').value.trim(), note = el.querySelector('#eNote').value.trim();
      if (!name) return el.querySelector('#eName').focus();
      try {
        await api('POST', '/api/shopping/' + encodeURIComponent(id), { name, note, store: st });
        Object.assign(i, { name, note, store: st || 'Other' });
        close(); paint();
      } catch { failed('saved'); }
    };
    el.querySelector('#eDel').onclick = async () => {
      try {
        await api('POST', '/api/shopping/' + encodeURIComponent(id) + '/delete', {});
        S.items = S.items.filter((x) => x.id !== id); S.got = S.got.filter((x) => x.id !== id);
        close(); paint(); toast(`Deleted <b>${esc(i.name)}</b>`);
      } catch { failed('deleted'); }
    };
  });
}

function addStoreSheet() {
  sheet('<h2>Add to which store?</h2>' + storePicker(S.addStore) + '<p class="hint" style="margin-top:14px">New items go here until you pick another.</p>', (el, close) => {
    bindPicker(el, (s) => { S.addStore = s; local.set('store', s); paintAddStore(); close(); $('#addInput').focus(); });
  });
}

function importSheet() {
  let st = null;
  const names = S.stores.map((s) => s.name);
  sheet(`<h2>Paste a list</h2>
    <p class="hint">Copy your shared note and paste it here. One item per line. A line with just a store's name (like "${esc(names[0] || 'Kroger')}:") puts the items under it in that store. Lines already checked off are skipped.</p>
    <label class="field"><textarea id="iText" placeholder="Milk&#10;Eggs&#10;${esc(names[1] || 'Costco')}:&#10;Paper towels"></textarea></label>
    <div class="field"><span class="label">Items with no store heading go to</span>${storePicker(null)}</div>
    <div class="actions"><button class="btn" id="iCancel">Cancel</button><button class="btn btn--main" id="iGo">Add them</button></div>`, (el, close) => {
    bindPicker(el, (s) => { st = s; });
    el.querySelector('#iCancel').onclick = close;
    el.querySelector('#iGo').onclick = async () => {
      const text = el.querySelector('#iText').value;
      if (!text.trim()) return el.querySelector('#iText').focus();
      try {
        const r = await api('POST', '/api/shopping/import', { text, store: st });
        close(); await refresh();
        toast(`Added <b>${r.added}</b> item${r.added === 1 ? '' : 's'}` + (r.skipped ? `, ${r.skipped} already on the list` : ''), { ms: 5000 });
      } catch (e) { toast(e && e.status === 400 ? 'That list is too long or empty. Try a shorter piece.' : 'That list wasn\'t added. Try again.', { bad: true }); }
    };
    setTimeout(() => el.querySelector('#iText').focus(), 50);
  });
}

async function clearGot() {
  try {
    await api('POST', '/api/shopping/clear', {});
    S.got = []; S.showGot = false; paint();
  } catch { failed('cleared'); }
}

function menuSheet() {
  sheet(`<h2>Groceries</h2><div class="menu">
    <button data-m="import">Paste a list<small>Bring over a shared note or any list</small></button>
    <button data-m="clear">Clear ticked items<small>They also clear themselves after a week</small></button>
    <button data-m="home">Put this on your home screen<small>In Safari: Share, then Add to Home Screen</small></button>
    </div>`, (el, close) => {
    el.querySelector('[data-m="import"]').onclick = () => { close(); importSheet(); };
    el.querySelector('[data-m="clear"]').onclick = () => { close(); clearGot(); };
    el.querySelector('[data-m="home"]').onclick = close;
  });
}

// ------------------------------------------------------------ events
$('#list').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tick]');
  if (t) return tick(t.dataset.tick, !t.closest('.row').classList.contains('is-done'));
  const ed = e.target.closest('[data-edit]');
  if (ed) return editSheet(ed.dataset.edit);
  if (e.target.closest('[data-got]')) { S.showGot = !S.showGot; return paint(); }
  if (e.target.closest('[data-clear]')) return clearGot();
  if (e.target.closest('[data-import]')) return importSheet();
});
$('#chips').addEventListener('click', (e) => {
  const c = e.target.closest('[data-filter]');
  if (!c) return;
  S.filter = c.dataset.filter;
  S.addStore = defaultAddStore();
  paint();
  window.scrollTo({ top: 0 });
});
$('#addStore').addEventListener('click', addStoreSheet);
$('#moreBtn').addEventListener('click', menuSheet);
$('#addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#addInput');
  if (await add(input.value)) input.value = '';
  input.focus(); // keep the keyboard up for the next item
});

// Sticky store headings sit under the sticky header.
const setHead = () => document.documentElement.style.setProperty('--head-h', $('.top').offsetHeight + 'px');
window.addEventListener('resize', setHead);

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, EVERY);

(async function start() {
  setHead();
  try {
    const c = await api('GET', '/api/config');
    S.stores = c.stores || [];
  } catch { /* status line says why */ }
  S.addStore = defaultAddStore();
  await refresh();
  setHead();
})();
