// Run with: node --test worker/test/*.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64url, encrypt, unb64url, vapidHeader } from '../src/webpush.js';
import worker, { bookingMessage, isPushEndpoint } from '../src/index.js';

const EC = { name: 'ECDH', namedCurve: 'P-256' };
const jwk = (pub, d) => ({ kty: 'EC', crv: 'P-256', x: b64url(unb64url(pub).slice(1, 33)), y: b64url(unb64url(pub).slice(33)), ...(d && { d }) });

test('encryption matches the worked example in RFC 8291', async () => {
  const asPublic = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const keys = {
    publicKey: await crypto.subtle.importKey('jwk', jwk(asPublic), EC, true, []),
    privateKey: await crypto.subtle.importKey('jwk', jwk(asPublic, 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), EC, true, ['deriveBits']),
  };
  const out = await encrypt(
    'When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    'BTBZMqHH6r4Tts7J_aSIgg',
    { keys, salt: unb64url('DGv6ra1nlYgDCS1FRnbzlw') }
  );
  assert.equal(b64url(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { pair, publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d };
}

test('VAPID header is signed with the right key for the right service', async () => {
  const { pair, publicKey, privateKey } = await vapidKeys();
  const header = await vapidHeader('https://web.push.apple.com/abc', { publicKey, privateKey, subject: 'https://example.com/' });
  const [, head, claims, sig, k] = header.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/);
  assert.equal(k, publicKey);
  assert.equal(JSON.parse(atob(claims.replace(/-/g, '+').replace(/_/g, '/'))).aud, 'https://web.push.apple.com');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, unb64url(sig), new TextEncoder().encode(`${head}.${claims}`)));
});

const BOOKING = { patientName: 'Sinta Rahayu', date: '2026-12-28', start: '15:00', treatment: 'Konsultasi Implan', doctorName: '' };

test('message text', () => {
  assert.deepEqual(bookingMessage('new', BOOKING, 'b1', 'id'), {
    title: 'Booking baru', body: 'Sinta Rahayu · Sen, 28 Des, 15.00\nKonsultasi Implan', tag: 'booking-b1', url: 'booking?date=2026-12-28&open=b1',
  });
  const en = bookingMessage('cancelled', { ...BOOKING, doctorName: 'drg. Laras' }, 'b1', 'en');
  assert.equal(`${en.title} | ${en.body}`, 'Booking cancelled | Sinta Rahayu · Mon, 28 Dec, 15:00\nKonsultasi Implan · drg. Laras');
});

test('only real push services', () => {
  for (const ok of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://wns2-sg2p.notify.windows.com/w']) assert.ok(isPushEndpoint(ok));
  for (const no of ['http://web.push.apple.com/x', 'https://evil.com/', 'https://web.push.apple.com.evil.com/', 'https://evil.com/?fcm.googleapis.com', 'nope']) assert.ok(!isPushEndpoint(no));
});

// Firestore and the push services, faked. Staff token = "s.t.a"; u2 is deactivated; the phone behind d4 is gone.
async function setup() {
  const { publicKey, privateKey } = await vapidKeys();
  const wrap = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) });
  const devices = {};
  const phoneKeys = {};
  for (const [id, userId, host, lang] of [['d1', 'u1', 'web.push.apple.com', 'id'], ['d2', 'u2', 'web.push.apple.com', 'id'], ['d3', 'u3', 'fcm.googleapis.com', 'en'], ['d4', 'u3', 'fcm.googleapis.com', 'id'], ['d5', 'u1', 'evil.example', 'id']]) {
    const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
    phoneKeys[id] = pair;
    devices[id] = { userId, endpoint: `https://${host}/${id}`, p256dh: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: b64url(new Uint8Array(16)), lang };
  }
  const pushed = [];
  const name = (id) => `projects/p/databases/(default)/documents/pushSubscriptions/${id}`;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === 'firestore.googleapis.com') {
      if (init.headers.Authorization !== 'Bearer s.t.a') return new Response('{}', { status: 403 });
      const path = u.pathname.split('/documents/')[1];
      if (path === 'bookings/b1') return Response.json({ name: 'x/b1', ...wrap({ ...BOOKING, duration: 60 }) });
      if (path === 'pushSubscriptions') return Response.json({ documents: Object.entries(devices).map(([id, d]) => ({ name: name(id), ...wrap(d) })) });
      const id = path.split('/')[1];
      if (!path.startsWith('pushSubscriptions/') || !devices[id]) return new Response('{}', { status: 404 });
      if (init.method === 'DELETE') { delete devices[id]; return Response.json({}); }
      return devices[id].userId === 'u2' ? new Response('{}', { status: 403 }) : Response.json({ name: name(id), ...wrap(devices[id]) });
    }
    pushed.push({ url: String(url), init });
    return new Response(null, { status: u.pathname === '/d4' ? 410 : 201 });
  };
  const env = { PROJECT_ID: 'p', ALLOWED_ORIGINS: 'https://app.example', VAPID_SUBJECT: 'https://app.example/', VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey };
  const call = (body, { token = 's.t.a', method = 'POST', origin = 'https://app.example' } = {}) =>
    worker.fetch(new Request('https://worker.example/', { method, headers: { Origin: origin, ...(token && { Authorization: `Bearer ${token}` }) }, ...(method === 'POST' && { body: JSON.stringify(body) }) }), env);
  return { call, pushed, devices };
}

test('sends to active staff only, skips the sender, forgets dead phones', async () => {
  const { call, pushed, devices } = await setup();
  const res = await call({ kind: 'new', bookingId: 'b1', device: 'd1' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 1, removed: 1, failed: 1 }); // d3 sent, d4 gone, d5 not a push service
  assert.deepEqual(pushed.map((p) => p.url).sort(), ['https://fcm.googleapis.com/d3', 'https://fcm.googleapis.com/d4']);
  assert.ok(!devices.d4 && devices.d3 && devices.d2);
  assert.equal(pushed[0].init.headers['Content-Encoding'], 'aes128gcm');
});

test('test notification goes to that one device', async () => {
  const { call, pushed } = await setup();
  assert.deepEqual(await (await call({ kind: 'test', device: 'd1' })).json(), { sent: 1, removed: 0, failed: 0 });
  assert.deepEqual(pushed.map((p) => p.url), ['https://web.push.apple.com/d1']);
});

test('refuses strangers and bad requests', async () => {
  const { call, pushed } = await setup();
  assert.equal((await call({ kind: 'new', bookingId: 'b1' }, { token: '' })).status, 401);
  assert.equal((await call({ kind: 'new', bookingId: 'b1' }, { token: 'x.y.z' })).status, 403);
  assert.equal((await call({ kind: 'new', bookingId: '../users/u1' })).status, 400);
  assert.equal((await call({ kind: 'toString', bookingId: 'b1' })).status, 400);
  assert.equal((await call({ kind: 'test' })).status, 400);
  assert.equal((await call({ kind: 'new', bookingId: 'missing' })).status, 404);
  assert.equal((await call(null, { method: 'GET' })).status, 405);
  const other = await call(null, { method: 'OPTIONS', origin: 'https://evil.example' });
  assert.equal(other.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(pushed.length, 0);
});
