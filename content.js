// Runs inside Gmail. ALL Gmail-DOM guesswork lives in detect(); if Google changes
// its markup, that's the only function to fix.
function detect() {
  const found = new Map();
  const add = el => {
    const a = el.getAttribute('email')?.toLowerCase();
    if (a) found.set(a, el.getAttribute('name') || a);
  };
  // Inbox list: rows whose checkbox is ticked.
  document.querySelectorAll('tr.zA').forEach(tr => {
    if (tr.querySelector('div[role="checkbox"]')?.getAttribute('aria-checked') === 'true')
      tr.querySelectorAll('span[email]').forEach(add);
  });
  // Otherwise: the open conversation's senders.
  if (!found.size) document.querySelectorAll('span.gD[email]').forEach(add);
  return found;
}

const el = (tag, cls, html) => Object.assign(document.createElement(tag), { className: cls, ...(html != null && { innerHTML: html }) });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fab = el('button', 'isw-fab', '🧹 Sweep');
const panel = el('div', 'isw-panel isw-hidden');
panel.innerHTML = `
  <div class="isw-head"><b>Inbox Sweep</b><button class="isw-x" title="Close">×</button></div>
  <div class="isw-hint">Tick emails in your list, or open one. Senders show up here.</div>
  <div class="isw-senders"></div>
  <label class="isw-opt"><input type="checkbox" class="isw-domain"> Whole domain (everyone @ that company)</label>
  <input class="isw-subject" placeholder="Only if subject contains… (optional)">
  <button class="isw-btn isw-red" data-a="both">Trash all + auto-delete future</button>
  <button class="isw-btn" data-a="block">Auto-delete future only</button>
  <button class="isw-btn" data-a="trash">Trash existing only</button>
  <button class="isw-link">Open full dashboard</button>
  <div class="isw-status"></div>`;
document.body.append(fab, panel);

const $ = s => panel.querySelector(s);
const off = new Set(); let sig = '';

function refresh() {
  const found = detect(), next = [...found.keys()].join('|');
  if (next === sig) return; sig = next;
  $('.isw-senders').innerHTML = [...found].map(([a, n]) =>
    `<label class="isw-s"><input type="checkbox" value="${esc(a)}" ${off.has(a) ? '' : 'checked'}><span><b>${esc(n)}</b><br><small>${esc(a)}</small></span></label>`).join('')
    || '<div class="isw-none">Nothing selected yet</div>';
}

fab.onclick = () => { panel.classList.toggle('isw-hidden'); sig = ''; refresh(); };
$('.isw-x').onclick = () => panel.classList.add('isw-hidden');
$('.isw-link').onclick = () => chrome.runtime.sendMessage({ type: 'open' });
$('.isw-senders').onchange = e => e.target.checked ? off.delete(e.target.value) : off.add(e.target.value);
setInterval(() => !panel.classList.contains('isw-hidden') && refresh(), 800);

panel.addEventListener('click', async e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const froms = [...panel.querySelectorAll('.isw-s input:checked')].map(i => i.value);
  const st = $('.isw-status');
  if (!froms.length) { st.textContent = 'Pick at least one sender.'; return; }
  const a = b.dataset.a, domain = $('.isw-domain').checked, subject = $('.isw-subject').value.trim();
  const what = a === 'block' ? 'auto-delete future mail from' : a === 'trash' ? 'trash all existing mail from' : 'trash ALL mail from, and auto-delete future mail from';
  if (!confirm(`${what}:\n\n${froms.map(f => domain ? '@' + f.split('@')[1] : f).join('\n')}${subject ? `\n\n(only when subject contains "${subject}")` : ''}\n\nTrash is recoverable for 30 days.`)) return;
  panel.querySelectorAll('button').forEach(x => x.disabled = true); st.textContent = 'Working…';
  chrome.runtime.sendMessage({ type: 'sweep', froms, subject, domain, trash: a !== 'block', block: a !== 'trash' }, r => {
    panel.querySelectorAll('button').forEach(x => x.disabled = false);
    if (chrome.runtime.lastError || !r || r.error) { st.textContent = 'Failed: ' + (chrome.runtime.lastError?.message || r?.error || 'no response'); return; }
    st.textContent = `Done · trashed ${r.trashed} · ${r.blocked} rule(s)` + (r.skipped.length ? ` · skipped ${r.skipped.join(', ')} (your own address/domain)` : '');
    document.querySelector('div[aria-label="Refresh"]')?.click();
  });
});
