'use strict';

const { test, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { EventEmitter } = require('node:events');
delete process.env.GMP_API_ORIGIN;
const { createServer } = require('../server.cjs');
const lookup = require('../api/lookup.js');
const server = createServer();
const request = global.fetch;
const email = { mode: 'email', value: 'player+games@example.invalid' };
const order = { mode: 'order', value: 'gpa.1234-5678-9012-34567..2' };
let base, upstream, response;

before(async () => {
  upstream = mock.method(global, 'fetch', async () => response());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => { server.close(); mock.restoreAll(); });

function send(body, headers = {}) {
  return request(base + '/api/lookup', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

test('only serves public assets and POST requests', async () => {
  for (const route of ['/', '/scene.js', '/validator.js', '/assets/gmp.svg', '/naagin.css']) {
    assert.equal((await request(base + route)).status, 200);
  }
  for (const route of ['/api/lookup.js', '/.env', '/server.cjs', '/vercel.json']) {
    assert.equal((await request(base + route)).status, 404);
  }
  const result = await request(base + '/api/lookup');
  assert.equal(result.status, 405);
  assert.equal(result.headers.get('allow'), 'POST');
});

test('rejects invalid input locally without contacting the provider', async () => {
  for (const data of ['{', {}, { ...email, value: 'bad' }, { ...order, value: 'GPA.12-34/56' },
    { ...email, value: 'x/y@example.invalid' }, { ...order, url: 'https://example.invalid' },
    { mode: '__proto__', value: 'test' }]) {
    assert.equal((await send(data)).status, 400);
  }
  assert.equal((await send(email, { origin: 'https://example.invalid' })).status, 403);
  assert.equal((await send(order, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await send(email, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await send('x'.repeat(3000))).status, 413);
  assert.equal(upstream.mock.callCount(), 0);
});

test('checks both premium states without leaking unrelated fields', async () => {
  for (const flag of [true, false, '0', '1']) {
    response = () => Response.json({ code: 200, data: { premium: flag, privateInfo: 'hidden' } });
    const result = await send(email);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await result.json(), { premium: flag === true || flag === '1' });
    const [url, options] = upstream.mock.calls.at(-1).arguments;
    assert.equal(url.href, 'https://check.ggmousepro.in/api/v3/users/is_premium/player%2Bgames%40example.invalid');
    assert.equal(options.redirect, 'error');
  }
});

test('finds renewal orders, preserves zeroes and returns only displayed fields', async () => {
  const details = { userEmail: email.value, daysContain: '0', purchaseDate: '2026-03-02',
    userSubscriptionExpireTime: '2026-04-01' };
  const receipt = { ...details, daysContain: 0, privateInfo: 'hidden' };
  for (const shape of [receipt, { data: receipt }]) {
    response = () => Response.json(shape);
    const result = await send(order);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), details);
    assert.equal(upstream.mock.calls.at(-1).arguments[0].pathname, '/api/v3/orders/GPA.1234-5678-9012-34567..2');
  }
});

test('handles API errors and never converts failures into an inactive account', async () => {
  for (const [code, expected] of [[400, 404], [404, 404], [403, 403], [429, 429], [503, 502], [504, 504]]) {
    response = () => new Response('private error details', { status: code });
    const result = await send(order);
    assert.equal(result.status, expected);
    const data = await result.json();
    assert.ok(data.error);
    if (expected === 404) assert.equal(data.error, 'order_not_found');
    assert.doesNotMatch(JSON.stringify(data), /private/);
  }
  for (const invalid of [{}, { data: { premium: null } }, { code: 403, data: { premium: false } }]) {
    response = () => Response.json(invalid);
    assert.equal((await send(email)).status, 502);
  }
  response = () => { throw new Error('network failure'); };
  assert.equal((await send(email)).status, 502);
});

test('accepts a pre-parsed request body on Vercel', async () => {
  response = () => Response.json({ data: { premium: true } });
  const res = Object.assign(new EventEmitter(), {
    setHeader() {}, end(body) { this.result = JSON.parse(body); }
  });
  await lookup({ method: 'POST', headers: { 'content-type': 'application/json' },
    socket: { remoteAddress: '192.0.2.1' }, body: email }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.result, { premium: true });
});

test('applies a bounded per-client request limit', async () => {
  response = () => Response.json({ data: { premium: false } });
  let result;
  for (let n = 0; n <= 30; n++) {
    result = await send(email);
    if (result.status === 429) break;
    assert.equal(result.status, 200);
  }
  assert.equal(result.status, 429);
  assert.ok(Number(result.headers.get('retry-after')) > 0);
});
