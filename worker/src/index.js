// Sends booking notifications to staff phones.
//
// The app calls this after a booking is saved: POST { kind, bookingId, device } with the staff member's
// Firebase sign-in token. This Worker has no access to patient data of its own: it reads the booking and the
// device list from Firestore *with that token*, so firestore.rules decide what is allowed. Anyone who isn't
// signed in as active staff gets nothing.
//
// It also takes bookings from the clinic's public booking page: POST /website-booking (see website.js). For those it
// signs in with the website's own login, which the rules only let add bookings. Secrets: VAPID_PRIVATE_KEY and
// WEBSITE_PASSWORD.
import { encrypt, vapidHeader } from './webpush.js';
import { readRequest, toBooking, websiteSession } from './website.js';

const KINDS = {
  new: { id: 'Booking baru', en: 'New booking' },
  moved: { id: 'Booking dipindah', en: 'Booking moved' },
  updated: { id: 'Booking diubah', en: 'Booking changed' },
  cancelled: { id: 'Booking dibatalkan', en: 'Booking cancelled' },
  restored: { id: 'Booking aktif lagi', en: 'Booking active again' },
};
const TEST = {
  id: { title: 'Notifikasi aktif', body: 'Booking baru dan perubahan booking akan muncul di sini.' },
  en: { title: 'Notifications are on', body: 'New and changed bookings will show up here.' },
};
const DAYS = { id: ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
const MONTHS = { id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'], en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] };

// Only real push services, so a made-up subscription can't point this Worker at another site.
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

export function bookingMessage(kind, b, id, lang) {
  const l = lang === 'en' ? 'en' : 'id';
  const [y, m, d] = b.date.split('-').map(Number);
  const when = `${DAYS[l][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${MONTHS[l][m - 1]}, ${l === 'id' ? b.start.replace(':', '.') : b.start}`;
  return {
    title: KINDS[kind][l],
    body: [`${b.patientName} · ${when}`, [b.treatment, b.doctorName].filter(Boolean).join(' · ')].filter(Boolean).join('\n'),
    tag: `booking-${id}`,
    url: `booking?date=${b.date}&open=${encodeURIComponent(id)}`,
  };
}

// Firestore REST wraps every value in its type; the app's booking fields are strings and numbers.
const plain = (doc) => Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.integerValue ?? v.doubleValue ?? v.booleanValue ?? null]));
const idOf = (doc) => doc.name.split('/').pop();
const wrap = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) });
const VALID_ID = /^[\w-]{1,128}$/;

// Firestore as whoever `token` belongs to.
function database(env, token) {
  const docs = `https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents`;
  const firestore = (path, init) => fetch(`${docs}/${path}`, { ...init, headers: { Authorization: token } });
  const read = async (path, init) => {
    const res = await firestore(path, init);
    if (res.ok) return res.json();
    throw Object.assign(new Error(`firestore ${res.status}`), { status: [401, 403, 404].includes(res.status) ? res.status : 502 });
  };
  return { firestore, read };
}

async function handle(request, env, json) {
  const token = request.headers.get('Authorization') || '';
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return json(401, { error: 'sign-in required' });
  const { kind, bookingId = '', device = '' } = await request.json().catch(() => ({}));
  const test = kind === 'test';
  if (!test && (!Object.hasOwn(KINDS, kind ?? '') || !VALID_ID.test(bookingId))) return json(400, { error: 'bad request' });
  if (test ? !VALID_ID.test(device) : device && !VALID_ID.test(device)) return json(400, { error: 'bad request' });

  const db = database(env, token);
  if (test) {
    const target = await db.read(`pushSubscriptions/${device}`);
    return json(200, await send(env, db, [target], (lang) => ({ ...TEST[lang === 'en' ? 'en' : 'id'], tag: 'test', url: 'booking' })));
  }
  const [doc, targets] = await Promise.all([db.read(`bookings/${bookingId}`), staffDevices(db, device)]);
  return json(200, await send(env, db, targets, (lang) => bookingMessage(kind, plain(doc), bookingId, lang)));
}

// Everyone's devices except `skip`, the one the booking was saved on.
async function staffDevices({ firestore, read }, skip) {
  const list = await read('pushSubscriptions?pageSize=100');
  const targets = (list.documents || []).filter((d) => idOf(d) !== skip);
  // People who were deactivated must not keep getting patient names. Staff can't read who is active, but the
  // rules refuse to `get` a device whose owner isn't active staff, so check one device per person.
  const byUser = new Map();
  for (const d of targets) {
    const { userId } = plain(d);
    if (!byUser.has(userId)) byUser.set(userId, firestore(`pushSubscriptions/${idOf(d)}`).then((r) => r.ok, () => false));
  }
  const active = new Map(await Promise.all([...byUser].map(async ([user, ok]) => [user, await ok])));
  return targets.filter((d) => active.get(plain(d).userId));
}

async function send(env, { firestore }, targets, messageFor) {
  const vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT };
  const results = await Promise.all(targets.map(async (doc) => {
    const sub = plain(doc);
    try {
      if (!isPushEndpoint(sub.endpoint)) return 'failed';
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          Authorization: await vapidHeader(sub.endpoint, vapid),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '43200',
          Urgency: 'high',
        },
        body: await encrypt(JSON.stringify(messageFor(sub.lang)), sub.p256dh, sub.auth),
      });
      if (res.ok) return 'sent';
      // The phone removed the app or switched notifications off: forget it.
      if (res.status === 404 || res.status === 410) {
        await firestore(`pushSubscriptions/${idOf(doc)}`, { method: 'DELETE' });
        return 'removed';
      }
      console.log('push failed', new URL(sub.endpoint).hostname, res.status);
      return 'failed';
    } catch (err) {
      console.log('push error', err.message);
      return 'failed';
    }
  }));
  const count = (r) => results.filter((x) => x === r).length;
  return { sent: count('sent'), removed: count('removed'), failed: count('failed') };
}

// A booking from the public booking page. The patient also sends it on WhatsApp, so the page doesn't wait for the answer.
async function websiteBooking(request, env, ctx, json) {
  if (!env.WEBSITE_ORIGINS.split(',').includes(request.headers.get('Origin') || '')) return json(403, { error: 'not allowed' });
  // Per visitor, then for everyone together, so nobody can flood the calendar.
  for (const [limiter, key] of [[env.VISITOR_LIMIT, request.headers.get('CF-Connecting-IP') || 'unknown'], [env.TOTAL_LIMIT, 'all']]) {
    if (!(await limiter.limit({ key })).success) return json(429, { error: 'too many bookings' });
  }
  const body = await request.text();
  let wanted = null;
  try {
    wanted = body.length <= 2000 ? readRequest(JSON.parse(body)) : null;
  } catch { /* not JSON */ }
  if (!wanted) return json(400, { error: 'bad request' });

  const save = async (session) => {
    const db = database(env, session.token);
    const { documents = [] } = await db.read('doctors?pageSize=100');
    const booking = toBooking(wanted, documents.map((d) => ({ id: idOf(d), name: plain(d).name })), session.uid);
    const id = idOf(await db.read('bookings', { method: 'POST', body: JSON.stringify(wrap(booking)) }));
    return { db, booking, id };
  };
  // If the login was changed in the meantime, the kept token is refused: sign in again, once.
  const saved = await save(await websiteSession(env)).catch(async (err) => {
    if (![401, 403].includes(err.status)) throw err;
    return save(await websiteSession(env, { fresh: true }));
  });
  ctx.waitUntil(
    staffDevices(saved.db)
      .then((targets) => send(env, saved.db, targets, (lang) => bookingMessage('new', saved.booking, saved.id, lang)))
      .catch((err) => console.log('website booking saved, notification failed:', err.message))
  );
  return json(200, { ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const website = new URL(request.url).pathname === '/website-booking';
    const cors = (website ? env.WEBSITE_ORIGINS : env.ALLOWED_ORIGINS).split(',').includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
      : {};
    const json = (status, data) => Response.json(data, { status, headers: cors });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json(405, { error: 'POST only' });
    try {
      return await (website ? websiteBooking(request, env, ctx, json) : handle(request, env, json));
    } catch (err) {
      if (website) {
        // Nothing the visitor can do about it; the reason is for the log only.
        console.log('website booking failed:', err.message);
        return json(502, { error: 'could not save' });
      }
      if (!err.status) console.log('error', err.message);
      return json(err.status || 500, { error: err.status ? err.message : 'something went wrong' });
    }
  },
};
