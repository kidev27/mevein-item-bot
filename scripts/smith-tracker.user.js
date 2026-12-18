// ==UserScript==
// @name         Mevein smith tracker (staging)
// @description  Logs every blacksmith upgrade you make and shows the observed success rates. Only watches; sends nothing.
// @match        https://staging.mevein.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// How it works: the game sends {t:"upgrade", charm, wisdom} when you press Upgrade and the server
// answers {t:"smith", ok}. The anvil panel shows the item (with its +) and which smith you are at.
// A failed try counts as "broke" when the item is gone from the anvil afterwards.
// Tries are kept in this browser (localStorage). Export saves them as JSONL for `npm run smith -- rates`.
(() => {
  const KEY = 'smithTracker';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
  const save = list => localStorage.setItem(KEY, JSON.stringify(list));
  const text = id => document.getElementById(id)?.textContent ?? '';
  let pending = null;

  // The item name as the anvil shows it: "Name +7", with no suffix at +0.
  const readAnvil = () => {
    const name = text('smith-name').trim();
    const match = name.match(/^(.*?) \+(\d+)$/);
    return match ? { base: match[1], plus: Number(match[2]) } : { base: name, plus: 0 };
  };
  // Only the Spire and Guild smiths add a note; town smiths and Hadrin have none.
  const readSmith = () => {
    const note = text('smith-note');
    return note.startsWith('Half the materials') ? 'spire' : note.startsWith('Cheaper gold') ? 'guild' : 'town';
  };

  function sent(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg?.t !== 'upgrade') return;
    const anvil = readAnvil();
    pending = { plus: anvil.plus, base: anvil.base, charm: !!msg.charm, wisdom: !!msg.wisdom, smith: readSmith() };
  }

  function received(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const list = msg?.t === 'b' && Array.isArray(msg.m) ? msg.m : [msg];
    const result = list.find(m => m?.t === 'smith');
    if (!result || !pending) return;
    const tried = pending; pending = null;
    const log = outcome => {
      const all = load();
      all.push({ plus: tried.plus, outcome, charm: tried.charm, wisdom: tried.wisdom, smith: tried.smith, at: new Date().toISOString() });
      save(all); draw();
    };
    if (result.ok) return log('ok');
    // Wait for the anvil to redraw: a broken item is no longer on it.
    setTimeout(() => log(readAnvil().base === tried.base ? 'fail' : 'broke'), 800);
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
         <div>${all.length} tries · last: +${last.plus} ${last.outcome}${pending ? ' · waiting…' : ''}</div>`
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
    panel.innerHTML = `<div style="display:flex;gap:6px;align-items:center"><b style="flex:1;cursor:pointer" data-a="toggle">Smith rates</b>
      <button data-a="export">Export</button><button data-a="undo">Undo</button><button data-a="clear">Clear</button></div><div data-body></div>
      <style>#smith-tracker button{all:unset;cursor:pointer;padding:1px 7px;border-radius:4px;background:#3a3f4b !important;color:#eee !important;font:11px/16px system-ui,sans-serif}#smith-tracker button:hover{background:#4d5463 !important}[data-body] table{border-collapse:collapse;margin-top:4px;color:inherit;font:inherit}[data-body] td,[data-body] th{padding:1px 5px;text-align:right;white-space:nowrap}[data-body] td:first-child{text-align:left}</style>`;
    body = panel.querySelector('[data-body]');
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
