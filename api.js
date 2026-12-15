// Shared by the dashboard (app.html) and the service worker (background.js).
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let token;

const getToken = async interactive => { const r = await chrome.identity.getAuthToken({ interactive }); return r.token ?? r; };

async function api(path, opt = {}) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(API + path, { ...opt, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
    if (r.status === 401) {
      await chrome.identity.removeCachedAuthToken({ token });
      token = await getToken(true); continue;
    }
    if (r.status === 429 || r.status === 403) {
      const body = await r.clone().text();
      // Per-minute quota: wait out the window instead of hammering.
      if (r.status === 429 || /quota|rate/i.test(body)) { self.onThrottle?.(); await sleep(20000); continue; }
    }
    if (!r.ok) throw new Error((await r.text()).slice(0, 300));
    return r.status === 204 ? null : r.json();
  }
  throw new Error('Gmail kept refusing the request. Try again in a minute.');
}

async function trashQuery(q) {
  let ids = [], pt = '';
  do {
    const r = await api(`/messages?maxResults=500&q=${encodeURIComponent(q + ' -in:trash')}${pt ? '&pageToken=' + pt : ''}`);
    ids.push(...(r.messages || []).map(m => m.id)); pt = r.nextPageToken;
  } while (pt);
  for (let i = 0; i < ids.length; i += 1000)
    await api('/messages/batchModify', { method: 'POST', body: JSON.stringify({ ids: ids.slice(i, i + 1000), addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] }) });
  return ids.length;
}

const createFilter = criteria => api('/settings/filters', { method: 'POST', body: JSON.stringify({ criteria, action: { addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] } }) });

const query = (from, subject) => [from && `from:(${from})`, subject && `subject:("${subject.replace(/"/g, '')}")`].filter(Boolean).join(' ');

// Never allow "block a whole domain" on these (or on your own domain).
const FREE = ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com'];

// The ONE place mail gets trashed or blocked, used by the dashboard and the Gmail button alike.
// froms: sender addresses (or '@domain'); empty + subject = subject-only rule.
async function sweep({ froms, subject = '', trash, block, domain }) {
  if (!froms.length && !subject) throw new Error('Nothing to match.'); // an empty query would match ALL mail
  token = await getToken(true);
  const me = (await api('/profile')).emailAddress.toLowerCase(), myDomain = me.split('@')[1];
  let trashed = 0, blocked = 0; const skipped = [];
  for (const addr of froms.length ? froms : ['']) {
    const from = domain ? '@' + addr.split('@')[1] : addr;
    const wide = from.startsWith('@') ? from.slice(1).toLowerCase() : '';
    if (addr.toLowerCase() === me || [myDomain, ...FREE].includes(wide)) { skipped.push(addr); continue; }
    if (trash) trashed += await trashQuery(query(from, subject));
    if (block) {
      try { await createFilter({ ...(from && { from }), ...(subject && { subject }) }); blocked++; }
      catch (e) { if (!/already exists/i.test(e.message)) throw e; }
    }
  }
  return { trashed, blocked, skipped };
}
