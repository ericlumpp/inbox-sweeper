const $ = s => document.querySelector(s);
let groups = new Map();
self.onThrottle = () => { $('#progress').textContent = 'Gmail rate limit reached, pausing 20s then continuing…'; };

// Email text is untrusted: always escape before putting it in HTML.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3500);
}

// ---------- scanning ----------
const parseFrom = h => {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(h || '');
  const addr = (m ? m[2] : h || '').trim().toLowerCase();
  return { addr, name: (m && m[1].trim()) || addr };
};
const parseUnsub = h => {
  const links = [...(h || '').matchAll(/<([^>]+)>/g)].map(m => m[1]);
  return links.find(l => /^https:/i.test(l)) || links.find(l => /^mailto:/i.test(l)) || '';
};

async function scan() {
  const btn = $('#scanBtn'); btn.disabled = true; groups = new Map(); $('#list').innerHTML = '';
  try {
    const q = $('#scope').value, limit = +$('#limit').value;
    let ids = [], pt = '';
    do {
      $('#progress').textContent = `Listing messages… ${ids.length}`;
      const r = await api(`/messages?maxResults=500&q=${encodeURIComponent(q)}${pt ? '&pageToken=' + pt : ''}`);
      ids.push(...(r.messages || [])); pt = r.nextPageToken;
    } while (pt && ids.length < limit);
    ids = ids.slice(0, limit);

    let i = 0, done = 0;
    const worker = async () => {
      while (i < ids.length) {
        const { id } = ids[i++];
        try {
          const m = await api(`/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=List-Unsubscribe&metadataHeaders=List-Unsubscribe-Post`);
          const h = n => m.payload.headers.find(x => x.name.toLowerCase() === n)?.value;
          const { addr, name } = parseFrom(h('from'));
          const g = groups.get(addr) || { addr, name, count: 0, subject: h('subject') || '(no subject)', unsub: '' };
          g.count++;
          if (!g.unsub) { // RFC 8058 one-click senders (LinkedIn etc.) expect a POST, not a page visit
            g.unsub = parseUnsub(h('list-unsubscribe'));
            g.oneClick = /one-click/i.test(h('list-unsubscribe-post') || '') && g.unsub.startsWith('https:');
          }
          groups.set(addr, g);
        } catch (e) { console.warn(id, e); }
        await sleep(100); // stay under Gmail's per-minute quota
        if (++done % 25 === 0) { $('#progress').textContent = `Reading messages… ${done}/${ids.length}`; render(); }
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    $('#progress').textContent = `Scanned ${ids.length} messages from ${groups.size} senders.`;
    render();
  } catch (e) { toast('Scan failed: ' + e.message); }
  btn.disabled = false;
}

function render() {
  const f = $('#search').value.toLowerCase();
  const rows = [...groups.values()].filter(g => !f || g.addr.includes(f) || g.name.toLowerCase().includes(f)).sort((a, b) => b.count - a.count).slice(0, 300);
  $('#list').innerHTML = rows.map(g => `
    <div class="row" data-addr="${esc(g.addr)}">
      <div class="av">${esc((g.name[0] || '?').toUpperCase())}</div>
      <div class="info"><div class="name">${esc(g.name)}</div><div class="sub">${esc(g.addr)} · ${esc(g.subject)}</div></div>
      <div class="count">${g.count}</div>
      <div class="acts">
        ${!g.unsub ? '' : g.oneClick ? '<button class="btn" data-act="unsub">Unsubscribe</button>'
          : `<a class="btn" target="_blank" rel="noopener" href="${esc(g.unsub)}">Unsubscribe</a>`}
        <button class="btn danger" data-act="trash">Trash all</button>
        <button class="btn danger" data-act="block">Trash + block</button>
      </div>
    </div>`).join('') || '<p class="muted">Nothing here yet. Hit Scan.</p>';
}

// ---------- actions ----------
$('#list').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const row = b.closest('.row'), addr = row.dataset.addr, block = b.dataset.act === 'block';
  if (b.dataset.act === 'unsub') { // no cookies, response is opaque: we can send it but not verify it
    const g = groups.get(addr);
    fetch(g.unsub, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })
      .then(() => toast(`Unsubscribe request sent to ${g.name}. It can take a few days; use Trash + block if mail keeps coming.`),
        err => toast('Unsubscribe failed: ' + err.message));
    return;
  }
  if (!confirm(`Move ALL email from ${addr} to Trash${block ? ' and auto-delete anything new they send' : ''}?\n\nTrash is recoverable for 30 days.`)) return;
  row.querySelectorAll('button').forEach(x => x.disabled = true);
  try {
    const r = await sweep({ froms: [addr], trash: true, block });
    if (r.skipped.length) toast(`Skipped ${addr}: that's your own address.`);
    else { groups.delete(addr); render(); toast(`Trashed ${r.trashed} emails from ${addr}${block ? ' · rule created' : ''}`); }
  } catch (err) { toast('Failed: ' + err.message); }
  row.querySelectorAll('button').forEach(x => x.disabled = false);
});

// ---------- rules ----------
async function loadRules() {
  try {
    const { filter = [] } = await api('/settings/filters');
    $('#ruleList').innerHTML = filter.map(f => {
      const a = f.action || {};
      const desc = Object.entries(f.criteria || {}).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'Custom rule';
      const trash = (a.addLabelIds || []).includes('TRASH');
      return `<div class="row" data-id="${esc(f.id)}"><div class="info"><div class="name">${trash ? '<span class="tag">AUTO-DELETE</span>' : ''}${esc(desc)}</div></div><button class="btn danger" data-del>Remove</button></div>`;
    }).join('') || '<p class="muted">No rules yet.</p>';
  } catch (e) { toast('Could not load rules: ' + e.message); }
}

$('#addRule').onclick = async () => {
  const from = $('#rFrom').value.trim(), subject = $('#rSubject').value.trim(), trash = $('#rExisting').checked;
  if (!from && !subject) return toast('Add a sender or a subject.');
  if (trash && !confirm('Also move all matching mail already in Gmail to Trash?\n\nTrash is recoverable for 30 days.')) return;
  try {
    const r = await sweep({ froms: from ? [from] : [], subject, trash, block: true });
    if (r.skipped.length) return toast(`Refused: ${r.skipped[0]} is your own address or a free-mail domain.`);
    $('#rFrom').value = $('#rSubject').value = '';
    toast((r.blocked ? 'Rule created' : 'Rule already exists') + (r.trashed ? ` · trashed ${r.trashed} existing emails` : '')); loadRules();
  } catch (e) { toast('Failed: ' + e.message); }
};

$('#ruleList').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b || !confirm('Remove this rule? Future mail will land in your inbox again.')) return;
  try { await api('/settings/filters/' + b.closest('.row').dataset.id, { method: 'DELETE' }); toast('Rule removed'); loadRules(); }
  catch (err) { toast('Failed: ' + err.message); }
});

// ---------- shell ----------
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
  $('#senders').classList.toggle('hidden', t.dataset.tab !== 'senders');
  $('#rules').classList.toggle('hidden', t.dataset.tab !== 'rules');
  if (t.dataset.tab === 'rules') loadRules();
});
$('#search').oninput = render;
$('#scanBtn').onclick = scan;

async function start(interactive) {
  try {
    token = await getToken(interactive);
    const p = await api('/profile');
    $('#who').textContent = p.emailAddress;
    $('#signin').classList.add('hidden'); $('#senders').classList.remove('hidden');
  } catch (e) { if (interactive) toast('Sign-in failed: ' + e.message); }
}
$('#signinBtn').onclick = () => start(true);
start(false);
