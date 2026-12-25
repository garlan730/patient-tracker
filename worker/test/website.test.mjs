// Bookings from the public booking page. Run with: node --test worker/test/*.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b64url } from '../src/webpush.js';
import { findDoctor, localPhone, readRequest, toBooking } from '../src/website.js';
import worker from '../src/index.js';

const NOW = Date.parse('2026-12-26T10:00:00Z'); // 18:00 at the clinic
const GOOD = { name: 'Rina Tes', phone: '+6281234567890', doctorKey: 'rezki', doctorName: 'drg. Rezki Wahyuni Syamsuddin', date: '2027-01-23', time: '18:30', plan: 'kontrol behel' };
const DOCTORS = [{ id: 'a', name: 'drg. Rezki Wahyuni S., Sp.Pros' }, { id: 'b', name: 'drg. Andi Arigoh Asjad' }, { id: 'c', name: 'dr. Gunara Pratama Putra' }, { id: 'd', name: 'drg. Diana Putri' }];

test('phone numbers are written the way staff write them', () => {
  assert.equal(localPhone('+6281234567890'), '0812-3456-7890');
  assert.equal(localPhone('6281234567890'), '0812-3456-7890');
  assert.equal(localPhone('081234567890'), '0812-3456-7890');
  assert.equal(localPhone('0812345678'), '0812-3456-78');
  assert.equal(localPhone('+60123456789'), '+60123456789');
});

test('only a complete, sensible booking gets through', () => {
  assert.ok(readRequest(GOOD, NOW));
  assert.ok(readRequest({ ...GOOD, date: '2026-12-26' }, NOW), 'today');
  assert.ok(readRequest({ ...GOOD, date: '2027-07-31' }, NOW), 'the last month the page offers');
  const bad = {
    'no name': { name: '  ' }, 'name not text': { name: { a: 1 } }, 'phone in words': { phone: 'abc' }, 'short phone': { phone: '0812' },
    yesterday: { date: '2026-12-25' }, 'far future': { date: '2028-01-01' }, 'no such day': { date: '2027-02-30' }, 'odd date': { date: '23-01-2027' },
    'date list': { date: ['2027-01-23'] }, 'no such time': { time: '25:00' }, 'at night': { time: '03:00' }, 'no time': { time: undefined },
  };
  for (const [why, patch] of Object.entries(bad)) assert.equal(readRequest({ ...GOOD, ...patch }, NOW), null, why);
  for (const junk of [null, 'x', 5, [], {}]) assert.equal(readRequest(junk, NOW), null);
});

test('after midnight at the clinic, the day before is over', () => {
  const now = Date.parse('2026-12-26T16:30:00Z'); // 27 Dec, 00:30 WITA
  assert.equal(readRequest({ ...GOOD, date: '2026-12-26' }, now), null);
  assert.ok(readRequest({ ...GOOD, date: '2026-12-27' }, now));
});

test('doctors are matched by one distinctive word', () => {
  assert.equal(findDoctor('rezki', DOCTORS).id, 'a');
  assert.equal(findDoctor('gunara', DOCTORS).id, 'c');
  assert.equal(findDoctor('ian', DOCTORS), null, 'not inside "Diana"');
  assert.equal(findDoctor('andi', [...DOCTORS, { id: 'e', name: 'dr. Andi Gunara' }]), null, 'two doctors: leave it open');
  assert.equal(findDoctor('', DOCTORS), null);
});

test('calendar entry', () => {
  const b = toBooking(readRequest(GOOD, NOW), DOCTORS, 'web1', NOW);
  assert.deepEqual([b.patientName, b.phone, b.date, b.start, b.duration], ['Rina Tes', '0812-3456-7890', '2027-01-23', '18:30', 60]);
  assert.deepEqual([b.doctorId, b.doctorName, b.treatment, b.status, b.createdById], ['a', DOCTORS[0].name, 'kontrol behel', 'scheduled', 'web1']);
  const unknown = toBooking(readRequest({ ...GOOD, doctorKey: 'akbar', doctorName: 'drg. Andi Akbar', plan: '' }, NOW), DOCTORS, 'web1', NOW);
  assert.deepEqual([unknown.doctorId, unknown.doctorName, unknown.treatment], ['', 'drg. Andi Akbar', 'Kunjungan']);
  const none = toBooking(readRequest({ ...GOOD, doctorKey: '', doctorName: '' }, NOW), DOCTORS, 'web1', NOW);
  assert.deepEqual([none.doctorId, none.doctorName], ['', '']);
  const long = toBooking(readRequest({ ...GOOD, name: 'x'.repeat(500), plan: 'a\nb'.repeat(200) }, NOW), DOCTORS, 'web1', NOW);
  assert.ok(long.patientName.length === 80 && long.treatment.length <= 100 && !/\n/.test(long.treatment));
});

// Everything faked: sign-in, Firestore and one staff phone. `calls` records what the Worker asked for.
async function setup({ allowed = 100, signIn = 200, refuseFirst = false } = {}) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const phone = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const s = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { stringValue: v }])) });
  const device = { name: 'x/d1', ...s({ userId: 'u1', endpoint: 'https://fcm.googleapis.com/d1', p256dh: b64url(await crypto.subtle.exportKey('raw', phone.publicKey)), auth: b64url(new Uint8Array(16)), lang: 'id' }) };
  const calls = [];
  const saved = [];
  let refuse = refuseFirst;
  let signIns = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === 'identitytoolkit.googleapis.com') {
      signIns += 1;
      calls.push(`sign-in ${JSON.parse(init.body).email}`);
      return signIn === 200 ? Response.json({ idToken: `t.${signIns}.x`, localId: 'web1', expiresIn: '3600' }) : new Response('{}', { status: signIn });
    }
    if (u.hostname === 'fcm.googleapis.com') { calls.push('push'); return new Response(null, { status: 201 }); }
    const path = u.pathname.split('/documents/')[1];
    calls.push(`${init.method || 'GET'} ${path}`);
    if (refuse) { refuse = false; return new Response('{}', { status: 401 }); }
    if (path === 'doctors') return Response.json({ documents: DOCTORS.map((d) => ({ name: `x/${d.id}`, ...s({ name: d.name }) })) });
    if (path === 'bookings' && init.method === 'POST') { saved.push(JSON.parse(init.body).fields); return Response.json({ name: 'x/new1' }); }
    if (path === 'pushSubscriptions') return Response.json({ documents: [device] });
    if (path === 'pushSubscriptions/d1') return Response.json(device);
    return new Response('{}', { status: 403 });
  };
  let used = 0;
  const limiter = { limit: async () => ({ success: ++used <= allowed }) };
  const env = {
    PROJECT_ID: 'p', FIREBASE_API_KEY: 'k', WEBSITE_USERNAME: 'website', WEBSITE_PASSWORD: 'x', WEBSITE_ORIGINS: 'https://booking.example', ALLOWED_ORIGINS: 'https://app.example',
    VISITOR_LIMIT: limiter, TOTAL_LIMIT: { limit: async () => ({ success: true }) },
    VAPID_SUBJECT: 'https://app.example/', VAPID_PUBLIC_KEY: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)), VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
  };
  const post = async (body, { origin = 'https://booking.example', method = 'POST' } = {}) => {
    const later = [];
    const res = await worker.fetch(
      new Request('https://worker.example/website-booking', { method, headers: { Origin: origin, 'Content-Type': 'text/plain;charset=utf-8' }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }),
      env, { waitUntil: (p) => later.push(p) }
    );
    await Promise.all(later);
    return res;
  };
  return { post, calls, saved };
}
const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
const booking = { ...GOOD, date: soon };

test('a sign-in problem is not shown to the visitor', async () => {
  const { post, saved } = await setup({ signIn: 400 });
  const res = await post(booking);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'could not save' });
  assert.equal(saved.length, 0);
});

test('saves the booking, then tells the staff phones', async () => {
  const { post, calls, saved } = await setup();
  const res = await post(booking);
  assert.deepEqual([res.status, await res.json()], [200, { ok: true }]);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://booking.example');
  assert.deepEqual(calls, ['sign-in website@p.firebaseapp.com', 'GET doctors', 'POST bookings', 'GET pushSubscriptions', 'GET pushSubscriptions/d1', 'push']);
  assert.deepEqual([saved[0].patientName, saved[0].doctorId, saved[0].duration], [{ stringValue: 'Rina Tes' }, { stringValue: 'a' }, { integerValue: '60' }]);
});

test('keeps its sign-in, and signs in again when that is refused', async () => {
  const { post, calls, saved } = await setup({ refuseFirst: true });
  assert.equal((await post(booking)).status, 200);
  assert.deepEqual(calls.slice(0, 4), ['GET doctors', 'sign-in website@p.firebaseapp.com', 'GET doctors', 'POST bookings']);
  assert.equal(saved.length, 1);
});

test('refuses other sites, floods and junk without touching the database', async () => {
  const { post, calls } = await setup({ allowed: 4 });
  assert.equal((await post(booking, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(booking, { origin: 'https://app.example' })).status, 403);
  assert.equal((await post(booking, { method: 'GET' })).status, 405);
  assert.equal((await post('not json')).status, 400);
  assert.equal((await post({ ...booking, phone: '1' })).status, 400);
  assert.equal((await post({ ...booking, plan: 'x'.repeat(5000) })).status, 400);
  assert.equal((await post({ ...booking, status: 'confirmed', createdById: 'boss', date: '2020-01-01' })).status, 400);
  assert.equal((await post(booking)).status, 429);
  assert.deepEqual(calls, []);
});

test('extra fields from outside are dropped', async () => {
  const { post, saved } = await setup();
  await post({ ...booking, status: 'confirmed', createdById: 'boss', note: 'hi' });
  assert.deepEqual([saved[0].status.stringValue, saved[0].createdById.stringValue], ['scheduled', 'web1']);
  assert.match(saved[0].note.stringValue, /^Dari halaman booking website/);
});
