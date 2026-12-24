import { addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from 'date-fns';
import { toDate } from './dates.js';

// Bookings keep the clinic's own clock time as text: date 'YYYY-MM-DD', start 'HH:mm', duration in minutes.
// No time zones are involved, so 13:00 is 13:00 on every device.

// Hours shown on the time grid. It grows by itself if a booking falls outside them.
export const DAY_HOURS = { start: 8, end: 23 };
export const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240];

const WEEK = { weekStartsOn: 1 }; // Monday
export const iso = (date) => format(date, 'yyyy-MM-dd');

export const toMin = (hhmm = '') => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export const startMin = (b) => toMin(b.start);
export const endMin = (b) => startMin(b) + (Number(b.duration) || 60);
// Nothing runs past midnight on the calendar.
export const endTime = (b) => toHHMM(Math.min(endMin(b), 24 * 60 - 1));
export const timeRange = (b) => `${b.start}–${endTime(b)}`;

export const sortBookings = (list) =>
  [...list].sort((a, b) => a.date.localeCompare(b.date) || startMin(a) - startMin(b) || a.patientName.localeCompare(b.patientName));

export const weekDays = (dateIso) => {
  const first = startOfWeek(toDate(dateIso), WEEK);
  return Array.from({ length: 7 }, (_, i) => iso(addDays(first, i)));
};

// Whole weeks covering the month, so week and month views share one loaded range.
export const monthDays = (dateIso) => {
  const first = startOfWeek(startOfMonth(toDate(dateIso)), WEEK);
  const last = endOfWeek(endOfMonth(toDate(dateIso)), WEEK);
  const days = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(iso(d));
  return days;
};

// Other bookings for the same doctor that overlap this one (cancelled ones don't count).
export function findConflicts(booking, others) {
  if (!booking.doctorId || !booking.date || !booking.start) return [];
  return others.filter((o) =>
    o.id !== booking.id && o.status !== 'cancelled' && o.doctorId === booking.doctorId && o.date === booking.date
    && startMin(o) < endMin(booking) && startMin(booking) < endMin(o));
}

// Places one day's bookings side by side where they overlap. Returns [{ b, col, cols }].
export function layoutDay(bookings) {
  const out = [];
  let group = [];
  let groupEnd = -1;
  const flush = () => {
    const ends = []; // end time of the last booking in each column
    for (const item of group) {
      let col = ends.findIndex((end) => end <= startMin(item.b));
      if (col < 0) col = ends.length;
      ends[col] = endMin(item.b);
      item.col = col;
    }
    group.forEach((item) => { item.cols = ends.length; });
    out.push(...group);
    group = [];
  };
  for (const b of [...bookings].sort((x, y) => startMin(x) - startMin(y) || endMin(y) - endMin(x))) {
    if (group.length && startMin(b) >= groupEnd) { flush(); groupEnd = -1; }
    group.push({ b });
    groupEnd = Math.max(groupEnd, endMin(b));
  }
  flush();
  return out;
}

// First and last hour to draw: opening hours, stretched to fit any booking outside them.
export function gridHours(bookings) {
  const start = Math.min(DAY_HOURS.start, ...bookings.map((b) => Math.floor(startMin(b) / 60)));
  const end = Math.max(DAY_HOURS.end, ...bookings.map((b) => Math.min(24, Math.ceil(endMin(b) / 60))));
  return { start, end };
}
