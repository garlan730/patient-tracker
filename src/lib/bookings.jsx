import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { Ban, Check, Clock, UserCheck, UserX } from 'lucide-react';
import { db, friendlyError } from './firebase.js';
import { t } from './i18n-core.js';
import { useAuth } from './auth.jsx';
import { sortBookings, toMin } from './bookingTime.js';
import { todayISO } from './dates.js';
import { announceBooking } from './push.js';

// Firestore layout:
//   bookings/{id}  { patientName, phone, date, start, duration, doctorId, doctorName, treatment, note, status,
//                    createdAt, createdBy, createdById, updatedAt, updatedBy, remindedAt?, remindedBy? }
// `doctorName` is a copy, so old bookings still show the doctor if they're removed from the list.

// Colour means status and nothing else; every status also has its own icon and label.
export const BOOKING_STATUS = {
  scheduled: { get label() { return t('Scheduled'); }, icon: Clock, dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 ring-amber-300', block: 'border-amber-500 bg-amber-50 text-amber-950 hover:bg-amber-100' },
  confirmed: { get label() { return t('Confirmed'); }, icon: Check, dot: 'bg-brand-600', chip: 'bg-brand-50 text-brand-800 ring-brand-200', block: 'border-brand-600 bg-brand-100/70 text-brand-900 hover:bg-brand-100' },
  arrived: { get label() { return t('Attended'); }, icon: UserCheck, dot: 'bg-sky-600', chip: 'bg-sky-50 text-sky-800 ring-sky-200', block: 'border-sky-600 bg-sky-50 text-sky-950 hover:bg-sky-100' },
  no_show: { get label() { return t('No-show'); }, icon: UserX, dot: 'bg-red-600', chip: 'bg-red-50 text-red-700 ring-red-200', block: 'border-red-500 bg-red-50 text-red-950 hover:bg-red-100' },
  cancelled: { get label() { return t('Cancelled'); }, icon: Ban, dot: 'bg-slate-400', chip: 'bg-slate-100 text-slate-600 ring-slate-300', block: 'border-slate-400 bg-slate-100 text-slate-500 line-through hover:bg-slate-200' },
};
export const statusOf = (b) => BOOKING_STATUS[b.status] || BOOKING_STATUS.scheduled;

// Reminder text for the patient: always Indonesian, whatever language staff use in the app.
const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const ID_MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export function reminderMessage(b) {
  const [y, m, d] = b.date.split('-').map(Number);
  const day = ID_DAYS[new Date(y, m - 1, d).getDay()];
  // Staff often add phone digits to tell patients apart ("Budi 7725"); leave those out of the message.
  const name = b.patientName.replace(/\s+\d{3,}\s*$/, '').trim();
  return [
    `Halo ${name}, kami dari Klinik Utama Baruga Medical Center ingin mengingatkan jadwal kunjungan Anda:`,
    '',
    `Hari/tanggal: ${day}, ${d} ${ID_MONTHS[m - 1]} ${y}`,
    `Jam: ${b.start.replace(':', '.')} WITA`,
    ...(b.doctorName ? [`Dokter: ${b.doctorName}`] : []),
    ...(b.treatment ? [`Perawatan: ${b.treatment}`] : []),
    '',
    'Mohon balas *YA* jika bisa hadir. Kalau ingin ganti jadwal, kabari kami lewat chat ini, ya. Terima kasih.',
  ].join('\n');
}

const firestoreStore = {
  subscribe: (from, to, onData, onError) => onSnapshot(
    query(collection(db, 'bookings'), where('date', '>=', from), where('date', '<=', to)),
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  ),
  create: async (data) => (await addDoc(collection(db, 'bookings'), data)).id,
  update: (id, changes) => updateDoc(doc(db, 'bookings', id), changes),
  remove: (id) => deleteDoc(doc(db, 'bookings', id)),
  announce: announceBooking,
};

// What to tell the other phones about an edit: nothing for changes only the clinic sees, such as a note.
function editKind(before, after) {
  if (before.status === 'cancelled') return null;
  if (['date', 'start', 'duration'].some((k) => before[k] !== after[k])) return 'moved';
  return ['patientName', 'doctorId', 'treatment'].some((k) => (before[k] || '') !== after[k]) ? 'updated' : null;
}

// Where bookings are kept. Tests provide an in-memory store instead of the clinic's database.
export const BookingStoreContext = createContext(firestoreStore);

// Live bookings between two dates (inclusive), in date and time order.
// `loading` stays true until this exact range has arrived, so an empty calendar never means "still loading".
export function useBookings(from, to) {
  const store = useContext(BookingStoreContext);
  const { user, isViewer } = useAuth();
  const [state, setState] = useState({ key: '', bookings: [], error: '' });
  const key = `${from}|${to}`;
  const userId = user?.id;

  useEffect(() => {
    if (!from || !to || !userId || isViewer) return;
    return store.subscribe(
      from, to,
      (list) => setState({ key: `${from}|${to}`, bookings: sortBookings(list), error: '' }),
      (err) => setState({ key: `${from}|${to}`, bookings: [], error: friendlyError(err) })
    );
  }, [store, from, to, userId, isViewer]);

  const ready = state.key === key;
  return { bookings: ready ? state.bookings : [], loading: !ready, error: ready ? state.error : '' };
}

export function useBookingActions() {
  const store = useContext(BookingStoreContext);
  const { user } = useAuth();

  // Offline, Firestore would wait silently for the connection; tell staff instead of looking stuck.
  const attempt = useCallback(async (fn) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error(t('No internet connection. Check your network and try again.'));
    }
    try {
      return await fn();
    } catch (err) {
      throw new Error(friendlyError(err));
    }
  }, []);

  const stamp = useCallback(() => ({ updatedAt: new Date().toISOString(), updatedBy: user?.name || '' }), [user]);

  // Phone notifications go out after the save and never hold it up. Past dates are just record keeping.
  const announce = useCallback((kind, id, date) => {
    if (kind && id && date >= todayISO()) store.announce?.(kind, id);
  }, [store]);

  // `before` is the booking being edited; leave it out for a new one.
  const saveBooking = useCallback((before, form) => {
    const fields = {
      patientName: form.patientName.trim(),
      phone: form.phone.trim(),
      date: form.date,
      start: form.start,
      // Keep the end within the same day.
      duration: Math.min(Number(form.duration) || 60, 24 * 60 - toMin(form.start)),
      doctorId: form.doctorId,
      doctorName: form.doctorName,
      treatment: form.treatment.trim(),
      note: form.note.trim(),
      ...stamp(),
    };
    return attempt(async () => {
      if (before) {
        await store.update(before.id, fields);
        announce(editKind(before, fields), before.id, fields.date);
      } else {
        const id = await store.create({ ...fields, status: 'scheduled', createdAt: fields.updatedAt, createdBy: user.name, createdById: user.id });
        announce('new', id, fields.date);
      }
    });
  }, [announce, attempt, store, stamp, user]);

  const setBookingStatus = useCallback((b, status) => attempt(async () => {
    await store.update(b.id, { status, ...stamp() });
    if (status === 'cancelled') announce('cancelled', b.id, b.date);
    else if (b.status === 'cancelled') announce('restored', b.id, b.date);
  }), [announce, attempt, store, stamp]);
  const markReminded = useCallback((id) => attempt(() => store.update(id, { remindedAt: new Date().toISOString(), remindedBy: user?.name || '' })), [attempt, store, user]);
  const deleteBooking = useCallback((id) => attempt(() => store.remove(id)), [attempt, store]);

  return { saveBooking, setBookingStatus, markReminded, deleteBooking };
}
