importScripts('api.js');

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: 'app.html' }));

// Free-mail domains: never allow "block whole domain" on these.
const FREE = ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com'];

async function sweep({ froms, subject, trash, block, domain }) {
  token = await getToken(true);
  const me = (await api('/profile')).emailAddress.toLowerCase();
  const myDomain = me.split('@')[1];
  let trashed = 0, blocked = 0; const skipped = [];
  for (const addr of froms) {
    const from = domain ? '@' + addr.split('@')[1] : addr;
    if (addr === me || (domain && (from.slice(1) === myDomain || FREE.includes(from.slice(1))))) { skipped.push(addr); continue; }
    const q = [`from:(${from})`, subject && `subject:("${subject.replace(/"/g, '')}")`].filter(Boolean).join(' ');
    if (trash) trashed += await trashQuery(q);
    if (block) {
      try { await createFilter({ from, ...(subject && { subject }) }); blocked++; }
      catch (e) { if (!/already exists/i.test(e.message)) throw e; }
    }
  }
  return { trashed, blocked, skipped };
}

chrome.runtime.onMessage.addListener((m, _s, send) => {
  if (m.type === 'open') return chrome.tabs.create({ url: 'app.html' });
  if (m.type !== 'sweep') return;
  sweep(m).then(send, e => send({ error: e.message }));
  return true;
});
