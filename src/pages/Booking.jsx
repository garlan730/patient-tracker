import { useMemo, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDays, addMonths } from 'date-fns';
import { AlertTriangle, CalendarPlus, ChevronLeft, ChevronRight, Loader2, Plus, SlidersHorizontal } from 'lucide-react';
import { useData } from '../lib/data.jsx';
import { BOOKING_STATUS, useBookings } from '../lib/bookings.jsx';
import { iso, monthDays, weekDays } from '../lib/bookingTime.js';
import { fmtDate, toDate, todayISO } from '../lib/dates.js';
import { t } from '../lib/i18n.jsx';
import { Agenda, EmptyDay, MonthGrid, TimeGrid, WeekStrip } from '../components/BookingCalendar.jsx';
import BookingDetail from '../components/BookingDetail.jsx';
import BookingForm from '../components/BookingForm.jsx';
import BookingNotifications from '../components/BookingNotifications.jsx';
import { Button, Card, PageHeader, Select, cx } from '../components/ui.jsx';

const VIEWS = { week: 'Week', day: 'Day', month: 'Month' };
const phoneQuery = typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)') : null;
const onPhoneChange = (fn) => { phoneQuery.addEventListener('change', fn); return () => phoneQuery.removeEventListener('change', fn); };

// Booking calendar. Tablets and computers open on the week grid; phones on one day with a week strip above it.
// View, date, doctor and the open booking live in the address (?view=&date=&doctor=&open=).
export default function Booking() {
  const { doctors } = useData();
  const [params, setParams] = useSearchParams();
  const phone = useSyncExternalStore(onPhoneChange, () => phoneQuery.matches);
  const [form, setForm] = useState(null); // BookingForm target
  const [showFilters, setShowFilters] = useState(false);
  // The status legend doubles as a filter. Cancelled bookings start hidden so their time looks free.
  const [hidden, setHidden] = useState(() => new Set(['cancelled']));

  const today = todayISO();
  const date = toDate(params.get('date')) ? params.get('date') : today;
  const doctor = params.get('doctor') || '';
  const wanted = VIEWS[params.get('view')] ? params.get('view') : phone ? 'day' : 'week';
  const view = phone && wanted === 'week' ? 'day' : wanted;

  const patch = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };
  const goTo = (d, extra = {}) => patch({ date: d === today ? '' : d, ...extra });

  // One range per month (in whole weeks): moving between its days and weeks doesn't load again.
  const range = useMemo(() => { const days = monthDays(date); return [days[0], days.at(-1)]; }, [date.slice(0, 7)]); // eslint-disable-line react-hooks/exhaustive-deps
  const { bookings, loading, error } = useBookings(range[0], range[1]);

  const byDoctor = bookings.filter((b) => !doctor || (doctor === 'none' ? !b.doctorId : b.doctorId === doctor));
  const visible = byDoctor.filter((b) => !hidden.has(b.status));
  const shownDays = view === 'month' ? monthDays(date) : view === 'week' ? weekDays(date) : [date];
  const inView = byDoctor.filter((b) => (view === 'month' ? b.date.slice(0, 7) === date.slice(0, 7) : shownDays.includes(b.date)));
  const opened = bookings.find((b) => b.id === params.get('open')) || null;

  const step = (dir) => {
    const d = toDate(date);
    // On a phone the arrows sit next to the week strip, so they move a week; the strip picks the day.
    goTo(iso(view === 'month' ? addMonths(d, dir) : addDays(d, dir * (view === 'week' || phone ? 7 : 1))));
  };
  const title = view === 'month'
    ? fmtDate(date, 'MMMM yyyy')
    : view === 'day'
      ? fmtDate(date, phone ? 'EEEE, d MMM yyyy' : 'EEEE, d MMMM yyyy')
      : weekTitle(shownDays);

  const create = (target = {}) => setForm({ date, doctorId: doctor === 'none' ? '' : doctor, ...target });
  const createAt = (slot) => create({ ...slot, doctorId: slot.doctorId || (doctor === 'none' ? '' : doctor) });
  const open = (b) => patch({ open: b.id });
  const pickDay = (d) => (phone ? goTo(d) : goTo(d, { view: 'day' }));

  // Day view: a column per doctor who has bookings that day (12 mostly empty columns would help nobody).
  const dayColumns = () => {
    const list = visible.filter((b) => b.date === date);
    const names = new Map(list.map((b) => [b.doctorId || '', doctors.find((d) => d.id === b.doctorId)?.name || b.doctorName || t('Doctor not decided yet')]));
    if (!names.size) names.set(doctor === 'none' ? '' : doctor, doctors.find((d) => d.id === doctor)?.name || t('All doctors'));
    // Alphabetical, with "not decided yet" last.
    return [...names].sort((a, b) => Number(!a[0]) - Number(!b[0]) || a[1].localeCompare(b[1])).map(([id, name], i) => ({
      key: id || 'none', date, doctorId: id, isToday: date === today, plain: true, nowDot: i === 0,
      title: <span className="line-clamp-2 text-xs font-semibold text-slate-700">{name}</span>,
      bookings: list.filter((b) => (b.doctorId || '') === id),
    }));
  };
  const weekColumns = () => shownDays.map((d) => ({
    key: d, date: d, isToday: d === today, nowDot: true,
    onTitle: () => goTo(d, { view: 'day' }),
    title: (
      <span className="block">
        <span className="block text-xs text-slate-500">{fmtDate(d, 'EEE')}</span>
        <span className={cx('mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-base font-semibold tabular-nums', d === today ? 'bg-brand-700 text-white' : 'text-slate-800')}>{Number(d.slice(8))}</span>
      </span>
    ),
    bookings: visible.filter((b) => b.date === d),
  }));

  const dayList = visible.filter((b) => b.date === date);
  const filtered = !!doctor || byDoctor.filter((b) => b.date === date).length > dayList.length;
  const activeFilters = (doctor ? 1 : 0) + [...hidden].filter((s) => s !== 'cancelled').length;

  const filters = (
    <>
      <Select value={doctor} onChange={(e) => patch({ doctor: e.target.value })} aria-label={t('Doctor')} className="md:w-72">
        <option value="">{t('All doctors')}</option>
        {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        <option value="none">{t('Doctor not decided yet')}</option>
      </Select>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Show statuses')}>
        {Object.entries(BOOKING_STATUS).map(([key, s]) => {
          const on = !hidden.has(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(key)) n.delete(key); else n.add(key); return n; })}
              className={cx('inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset', on ? s.chip : 'bg-white text-slate-500 line-through ring-slate-200')}
            >
              <s.icon size={13} aria-hidden /> {s.label} <span className="tabular-nums">{inView.filter((b) => b.status === key).length}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  return (
    <>
      {phone ? (
        <>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{t('Patient Booking')}</h1>
            <BookingNotifications />
          </div>
          <BookingNotifications nudge />
        </>
      ) : <PageHeader
        title={t('Patient Booking')}
        description={view === 'month' ? t('Click a date to open that day, or a booking to see its details.') : t('Click an empty time to add a booking, or a booking to see its details.')}
        actions={<><BookingNotifications /><Button onClick={() => create()}><CalendarPlus size={16} /> {t('New booking')}</Button></>}
      />}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" onClick={() => step(-1)} aria-label={t('Previous')}><ChevronLeft size={18} /></Button>
          <Button variant="secondary" size="icon" onClick={() => step(1)} aria-label={t('Next')}><ChevronRight size={18} /></Button>
          <Button variant="secondary" className="px-3" onClick={() => goTo(today)} disabled={date === today}>{t('Today')}</Button>
        </div>
        <h2 className="order-last w-full text-lg font-semibold text-slate-900 sm:order-none sm:w-auto sm:px-2" aria-live="polite">{title}</h2>
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-200/70 p-1" role="group" aria-label={t('View')}>
            {Object.entries(VIEWS).filter(([k]) => !phone || k !== 'week').map(([k, label]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => patch({ view: k === (phone ? 'day' : 'week') ? '' : k })} className={cx('rounded-md px-3 py-1.5 text-sm font-medium', view === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
                {t(label)}
              </button>
            ))}
          </div>
          {phone && (
            <Button variant={showFilters || activeFilters ? 'primary' : 'secondary'} size="icon" onClick={() => setShowFilters((s) => !s)} aria-label={t('Filters')} aria-expanded={showFilters}><SlidersHorizontal size={18} /></Button>
          )}
        </div>
      </div>
      {(!phone || showFilters) && <div className="mb-4 flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">{filters}</div>}

      {error ? (
        <Card className="flex items-start gap-3 p-4 text-sm text-red-700" role="alert">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span><b className="block">{t("Bookings couldn't be loaded.")}</b>{error}</span>
        </Card>
      ) : loading ? (
        <Card className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500"><Loader2 size={18} className="animate-spin" /> {t('Loading bookings…')}</Card>
      ) : phone ? (
        <div className="space-y-3 pb-20">
          {view === 'month'
            ? <MonthGrid compact date={date} bookings={visible} onPickDay={pickDay} onOpen={open} />
            : <WeekStrip date={date} bookings={visible} onPickDay={pickDay} />}
          {view === 'month' && <h3 className="pt-1 text-sm font-semibold text-slate-700">{fmtDate(date, 'EEEE, d MMMM')}</h3>}
          <Agenda bookings={dayList} onOpen={open} empty={<EmptyDay onAdd={() => create()} filtered={filtered} />} />
        </div>
      ) : view === 'month' ? (
        <MonthGrid date={date} bookings={visible} onPickDay={pickDay} onOpen={open} />
      ) : (
        <TimeGrid
          columns={view === 'week' ? weekColumns() : dayColumns()}
          minColumn={view === 'day' ? 180 : 0}
          onOpen={open}
          onCreate={createAt}
          scrollKey={`${view}|${shownDays[0]}|${doctor}`}
        />
      )}

      {phone && (
        <button
          type="button"
          onClick={() => create()}
          aria-label={t('New booking')}
          className="fixed bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.75rem))] right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-brand-700 px-5 font-medium text-white shadow-lg active:bg-brand-800"
        >
          <Plus size={22} /> {t('Booking')}
        </button>
      )}

      <BookingDetail booking={opened} onClose={() => patch({ open: '' })} onEdit={(b) => { patch({ open: '' }); setForm({ booking: b }); }} />
      <BookingForm target={form} onClose={() => setForm(null)} onSaved={(b) => goTo(b.date)} />
    </>
  );
}

// "21–27 Desember 2026", "28 Des 2026 – 3 Jan 2027"
function weekTitle(days) {
  const [a, b] = [days[0], days.at(-1)];
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8))}–${fmtDate(b, 'd MMMM yyyy')}`;
  return `${fmtDate(a, a.slice(0, 4) === b.slice(0, 4) ? 'd MMM' : 'd MMM yyyy')} – ${fmtDate(b, 'd MMM yyyy')}`;
}
