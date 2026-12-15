importScripts('api.js');

const openDashboard = () => chrome.tabs.create({ url: 'app.html' });
chrome.action.onClicked.addListener(openDashboard);

chrome.runtime.onMessage.addListener((m, _s, send) => {
  if (m.type === 'open') { openDashboard(); return; }
  if (m.type !== 'sweep') return;
  sweep(m).then(send, e => send({ error: e.message }));
  return true;
});
