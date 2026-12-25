// Bookings from the clinic's public booking page (booking.barugamedicalcenter.com). Patients don't sign in, so
// everything that arrives here is checked and rebuilt field by field before it goes into the calendar.

const text = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const DAY = 24 * 60 * 60 * 1000;
const CREATED_BY = 'Website';

// Today's date at the clinic (WITA, UTC+8).
const clinicDate = (now) => new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

// "+6281234567890" -> "0812-3456-7890", the way staff type them. Numbers from abroad stay as they are.
export function localPhone(phone) {
  const local = phone.replace(/^\+?62/, '0');
  return /^08\d{7,}$/.test(local) ? `${local.slice(0, 4)}-${local.slice(4, 8)}-${local.slice(8)}` : phone;
}

// The page sends { name, phone, doctorKey, doctorName, date, time, plan }. Returns null if anything is off.
// The hours are the calendar's, not the clinic's opening hours: those are set on the website, and a change there
// must not make bookings disappear here.
export function readRequest(body, now = Date.now()) {
  const name = text(body?.name, 80);
  const phone = text(body?.phone, 20);
  const { date, time } = body || {};
  if (!name || !/^\+?\d{8,15}$/.test(phone)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const day = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== date) return null;
  const today = clinicDate(now);
  if (date < today || day > Date.parse(`${today}T00:00:00Z`) + 220 * DAY || time < '08:00' || time > '22:45') return null;
  return { name, phone, date, time, plan: text(body.plan, 100), doctorKey: text(body.doctorKey, 30).toLowerCase(), doctorName: text(body.doctorName, 80) };
}

// The website knows each doctor by one distinctive word of their name ("arizal"). Titles and the rest of the name may
// be written differently in the tracker, so match on that word, and only if exactly one doctor has it.
export function findDoctor(key, doctors) {
  if (!key) return null;
  const found = doctors.filter((d) => (d.name || '').toLowerCase().split(/[^a-z]+/).includes(key));
  return found.length === 1 ? found[0] : null;
}

// The calendar entry, in the shape src/lib/bookings.jsx uses. A doctor who isn't in the tracker's list still shows by name.
export function toBooking(r, doctors, uid, now = Date.now()) {
  const doctor = findDoctor(r.doctorKey, doctors);
  const stamp = new Date(now).toISOString();
  return {
    patientName: r.name,
    phone: localPhone(r.phone),
    date: r.date,
    start: r.time,
    duration: 60,
    doctorId: doctor?.id || '',
    doctorName: doctor?.name || r.doctorName,
    treatment: r.plan || 'Kunjungan',
    note: 'Dari halaman booking website. Konfirmasi dulu ke pasien lewat WhatsApp.',
    status: 'scheduled',
    createdAt: stamp,
    createdBy: CREATED_BY,
    createdById: uid,
    updatedAt: stamp,
    updatedBy: CREATED_BY,
  };
}

// Signs in with the website's own login (role "website": it can add bookings and see nothing about patients).
// Tokens last an hour, so one is kept for as long as this Worker instance lives.
let session = null;
export async function websiteSession(env, { fresh = false } = {}) {
  if (!fresh && session && session.expires > Date.now()) return session;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.FIREBASE_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${env.WEBSITE_USERNAME}@${env.PROJECT_ID}.firebaseapp.com`, password: env.WEBSITE_PASSWORD, returnSecureToken: true }),
  });
  if (!res.ok) {
    session = null;
    throw new Error(`website sign-in ${res.status}`);
  }
  const { idToken, localId, expiresIn } = await res.json();
  session = { token: `Bearer ${idToken}`, uid: localId, expires: Date.now() + (Number(expiresIn) - 300) * 1000 };
  return session;
}
