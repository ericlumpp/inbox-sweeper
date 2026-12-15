// Shared by the dashboard (app.html) and the service worker (background.js).
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let token;

const getToken = interactive => new Promise((res, rej) =>
  chrome.identity.getAuthToken({ interactive }, t => {
    const tok = typeof t === 'string' ? t : t?.token;
    chrome.runtime.lastError || !tok ? rej(new Error(chrome.runtime.lastError?.message || 'No token')) : res(tok);
  }));

async function api(path, opt = {}) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(API + path, { ...opt, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
    if (r.status === 401) {
      await new Promise(res => chrome.identity.removeCachedAuthToken({ token }, res));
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
