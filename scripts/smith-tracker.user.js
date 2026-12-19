// ==UserScript==
// @name         Mevein smith tracker (staging)
// @version      1.4
// @description  Logs every blacksmith upgrade you make and shows the observed success rates. Only watches; sends nothing.
// @match        https://staging.mevein.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Versions: 1.0 first tracker · 1.1 readable buttons · 1.2 right + when clicking fast (queue + inventory updates) · 1.3 button colours set on the buttons themselves
// · 1.4 skip clicks the server never answers (on a +9 item, or still unanswered after 3 s)

// How it works: the game sends {t:"upgrade", ref, charm, wisdom} when you press Upgrade and the server
// answers {t:"smith", ok}, in order. The server's {t:"inv"} updates hold the item's +.
// Clicks can outrun the replies, so the script keeps the tries in flight in a queue and works out each
// item's + itself: from the last inventory update while nothing is in flight, then step by step from
// each result (+1 on success; -1 on a failure from the drop threshold up).
// A failed try counts as "broke" when the item is gone from its slot afterwards.
// Tries are kept in this browser (localStorage). Export saves them as JSONL for `npm run smith -- rates`.
(() => {
  // Keep in step with @version above; the panel shows it.
  const VERSION = '1.4';
  const KEY = 'smithTracker';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
  const save = list => localStorage.setItem(KEY, JSON.stringify(list));
  const text = id => document.getElementById(id)?.textContent ?? '';
  const queue = [];        // tries sent, waiting for their result, oldest first
  const known = new Map(); // ref -> { id, plus } as the server will have it after the tries in flight
  let inv = null;          // the last inventory update: { bag, eq }
  let skipped = 0;         // clicks not counted: the server never answered them
  const MAX_PLUS = 9, NO_ANSWER_MS = 3000;

  // Forget what is in flight and read the + from the server again.
  function resync(dropped) {
    skipped += dropped;
    queue.length = 0;
    known.clear();
  }
  // A click with no answer for 3 s never will get one (the server ignored it).
  setInterval(() => {
    const stale = queue.filter(q => performance.now() - q.sentAt > NO_ANSWER_MS).length;
    if (stale && stale === queue.length) { resync(stale); draw(); }
  }, 1000);

  const invItem = ref => (typeof ref === 'number' ? inv?.bag?.[ref] : inv?.eq?.[ref]) ?? null;
  // Fallback when no inventory update was seen yet: the anvil shows "Name +7", with no suffix at +0.
  const anvilPlus = () => Number(text('smith-name').trim().match(/ \+(\d+)$/)?.[1] ?? 0);
  // The anvil note gives this server's thresholds: "Failing at +3+ drops it a level; from +5 it can break."
  const rules = () => {
    const note = text('smith-note');
    return { dropFrom: Number(note.match(/at \+(\d+)\+/)?.[1] ?? 3), breakFrom: Number(note.match(/from \+(\d+)/)?.[1] ?? 7) };
  };
  // Only the Spire and Guild smiths add a note; town smiths and Hadrin have none.
  const readSmith = () => {
    const note = text('smith-note');
    return note.startsWith('Half the materials') ? 'spire' : note.startsWith('Cheaper gold') ? 'guild' : 'town';
  };

  function sent(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg?.t !== 'upgrade') return;
    if (!known.has(msg.ref)) {
      const item = invItem(msg.ref);
      known.set(msg.ref, { id: item?.id, plus: item ? item.plus ?? 0 : anvilPlus() });
    }
    // At +9 the server ignores the click (the button greys out only once the anvil redraws).
    if (known.get(msg.ref).plus >= MAX_PLUS) { skipped++; draw(); return; }
    queue.push({ ref: msg.ref, charm: !!msg.charm, wisdom: !!msg.wisdom, smith: readSmith(), sentAt: performance.now() });
    draw();
  }

  function log(tried, plus, outcome) {
    const all = load();
    all.push({ plus, outcome, charm: tried.charm, wisdom: tried.wisdom, smith: tried.smith, at: new Date().toISOString() });
    save(all); draw();
  }

  function received(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const list = msg?.t === 'b' && Array.isArray(msg.m) ? msg.m : [msg];
    for (const m of list) {
      if (m?.t === 'inv') {
        inv = { bag: m.bag, eq: m.eq };
        if (queue.length === 0) known.clear(); // settled: read the + from the server again next time
      }
      if (m?.t !== 'smith') continue;
      // Clicks that reached an item already at +9 got no answer: this result is for the next one.
      let tried;
      while ((tried = queue.shift()) && (known.get(tried.ref)?.plus ?? 0) >= MAX_PLUS) skipped++;
      if (!tried) continue; // a result for a try sent before the script started
      const state = known.get(tried.ref) ?? { plus: anvilPlus() };
      const plus = state.plus, { dropFrom, breakFrom } = rules();
      // Out of step (a click got no answer): drop what is in flight rather than log a wrong +.
      if (plus < 0 || plus >= MAX_PLUS) { resync(queue.length + 1); draw(); continue; }
      if (m.ok) { state.plus = plus + 1; log(tried, plus, 'ok'); continue; }
      if (plus >= dropFrom) state.plus = plus - 1;
      if (plus < breakFrom || tried.wisdom) { log(tried, plus, 'fail'); continue; }
      // It may have broken: look at its slot once the inventory update is in (logged a moment later).
      setTimeout(() => {
        const now = invItem(tried.ref);
        log(tried, plus, now && (!state.id || now.id === state.id) ? 'fail' : 'broke');
      }, 800);
    }
  }

  // Watch the game's socket without changing what it sends or gets.
  const Native = window.WebSocket;
  const nativeSend = Native.prototype.send;
  Native.prototype.send = function (data) { if (typeof data === 'string') sent(data); return nativeSend.call(this, data); };
  window.WebSocket = new Proxy(Native, {
    construct(target, args) {
      const ws = new target(...args);
      if (String(args[0]).endsWith('/ws')) ws.addEventListener('message', e => received(String(e.data)));
      return ws;
    },
  });

  // 95% Wilson score interval, the same as src/smith-rates.ts.
  function wilson(ok, n, z = 1.96) {
    if (!n) return [0, 1];
    const p = ok / n, z2 = z * z, d = 1 + z2 / n;
    const mid = (p + z2 / (2 * n)) / d, half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / d;
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
  }
  const pct = n => `${(n * 100).toFixed(1)}%`;

  let panel, body, open = true;
  function draw() {
    if (!body) return;
    const all = load(), groups = new Map();
    for (const a of all) {
      const key = `${a.plus}|${a.charm}`;
      const g = groups.get(key) ?? { plus: a.plus, charm: a.charm, n: 0, ok: 0, broke: 0 };
      g.n++; if (a.outcome === 'ok') g.ok++; if (a.outcome === 'broke') g.broke++;
      groups.set(key, g);
    }
    const rows = [...groups.values()].sort((a, b) => a.plus - b.plus || a.charm - b.charm).map(g => {
      const [lo, hi] = wilson(g.ok, g.n);
      return `<tr><td>+${g.plus}→+${g.plus + 1}</td><td>${g.charm ? '✓' : ''}</td><td>${g.ok}/${g.n}</td><td>${pct(g.ok / g.n)}</td><td>${pct(lo)}–${pct(hi)}</td><td>${g.broke || ''}</td></tr>`;
    }).join('');
    const last = all.at(-1);
    body.innerHTML = all.length
      ? `<table><tr><th>Step</th><th>Bless</th><th>OK</th><th>Rate</th><th>95% range</th><th>Broke</th></tr>${rows}</table>
         <div>${all.length} tries · last: +${last.plus} ${last.outcome}${queue.length ? ` · ${queue.length} waiting` : ''}${skipped ? ` · ${skipped} unanswered skipped` : ''}</div>`
      : '<div>Upgrade at a blacksmith: every try is logged here.</div>';
  }

  function exportJsonl() {
    const blob = new Blob([load().map(a => JSON.stringify(a)).join('\n') + '\n'], { type: 'application/x-ndjson' });
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'smith-tracker.jsonl' });
    link.click(); URL.revokeObjectURL(link.href);
  }

  function mount() {
    panel = document.createElement('div');
    panel.id = 'smith-tracker';
    panel.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147483001;background:rgba(15,15,20,.9);color:#eee;font:12px/1.4 system-ui,sans-serif;padding:6px 8px;border-radius:6px;max-width:360px';
    panel.innerHTML = `<div style="display:flex;gap:6px;align-items:center"><b style="flex:1;cursor:pointer" data-a="toggle">Smith rates <span style="opacity:.6;font-weight:400">v${VERSION}</span></b>
      <button data-a="export">Export</button><button data-a="undo">Undo</button><button data-a="clear">Clear</button></div><div data-body></div>
      <style>#smith-tracker button{all:unset;cursor:pointer;padding:1px 7px;border-radius:4px;background:#3a3f4b !important;color:#eee !important;font:11px/16px system-ui,sans-serif}#smith-tracker button:hover{background:#4d5463 !important}[data-body] table{border-collapse:collapse;margin-top:4px;color:inherit;font:inherit}[data-body] td,[data-body] th{padding:1px 5px;text-align:right;white-space:nowrap}[data-body] td:first-child{text-align:left}</style>`;
    body = panel.querySelector('[data-body]');
    // Inline !important styles win over any game stylesheet.
    const look = { all: 'unset', cursor: 'pointer', padding: '1px 7px', 'border-radius': '4px', background: '#3a3f4b', color: '#eee', font: '11px/16px system-ui,sans-serif' };
    for (const button of panel.querySelectorAll('button')) for (const [k, v] of Object.entries(look)) button.style.setProperty(k, v, 'important');
    panel.addEventListener('click', e => {
      const a = e.target.dataset?.a;
      if (a === 'toggle') { open = !open; body.style.display = open ? '' : 'none'; }
      if (a === 'export') exportJsonl();
      if (a === 'undo') { const all = load(); all.pop(); save(all); draw(); }
      if (a === 'clear' && confirm('Delete every logged try?')) { save([]); draw(); }
    });
    // Keep keys typed in the panel from moving the character.
    panel.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(panel);
    draw();
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
