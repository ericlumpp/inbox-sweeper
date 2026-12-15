// Run: node smoke-test.js   (no Chrome needed; mocks chrome + fetch and exercises sweep())
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const calls = [];
const res = j => ({ ok: true, status: 200, json: async () => j, clone() { return this; }, text: async () => JSON.stringify(j) });
const ctx = {
  assert, calls, setTimeout, console,
  chrome: { identity: { getAuthToken: async () => ({ token: 't' }), removeCachedAuthToken: async () => {} } },
  fetch: async (url, opt = {}) => {
    calls.push({ url, body: opt.body && JSON.parse(opt.body) });
    if (url.endsWith('/profile')) return res({ emailAddress: 'me@corp.com' });
    if (url.endsWith('/messages/batchModify') || url.endsWith('/settings/filters')) return res({});
    if (url.includes('/messages?')) return res({ messages: [{ id: '1' }, { id: '2' }] });
    throw new Error('unexpected ' + url);
  },
};
ctx.self = ctx; vm.createContext(ctx);

async function test() {
  const filters = () => calls.filter(c => c.url.endsWith('/settings/filters')).map(c => c.body.criteria);
  const reset = () => { calls.length = 0; };
  assert.equal(query('a@b.com', 'x"y'), 'from:(a@b.com) subject:("xy")');

  let r = await sweep({ froms: ['me@corp.com', 'a@shop.com'], trash: true, block: true });
  assert.deepEqual(r, { trashed: 2, blocked: 1, skipped: ['me@corp.com'] }, 'own address skipped');
  assert.deepEqual(filters(), [{ from: 'a@shop.com' }]); reset();

  r = await sweep({ froms: ['x@gmail.com'], domain: true, trash: true, block: true });
  assert.deepEqual(r.skipped, ['x@gmail.com'], 'free-mail domain refused');
  assert.equal(calls.filter(c => !c.url.endsWith('/profile')).length, 0, 'nothing touched'); reset();

  r = await sweep({ froms: ['x@corp.com'], domain: true, block: true });
  assert.deepEqual(r.skipped, ['x@corp.com'], 'own domain refused'); reset();

  r = await sweep({ froms: ['@gmail.com'], block: true });
  assert.deepEqual(r.skipped, ['@gmail.com'], 'typed @gmail.com refused'); reset();

  r = await sweep({ froms: [], subject: 'flash sale', block: true });
  assert.equal(r.blocked, 1); assert.deepEqual(filters(), [{ subject: 'flash sale' }], 'subject-only rule has no from'); reset();

  await assert.rejects(sweep({ froms: [], trash: true }), /Nothing to match/, 'empty query must never trash everything');
  console.log('ok: all sweep() checks passed');
}
vm.runInContext(fs.readFileSync('api.js', 'utf8') + `\n;(${test})().catch(e => { console.error(e); process.exit(1); });`, ctx);
