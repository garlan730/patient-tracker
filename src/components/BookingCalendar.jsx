import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, ChevronRight } from 'lucide-react';
import { statusOf } from '../lib/bookings.jsx';
import { endMin, endTime, gridHours, layoutDay, monthDays, startMin, timeRange, toHHMM, weekDays } from '../lib/bookingTime.js';
import { fmtDate, todayISO } from '../lib/dates.js';
import { t } from '../lib/i18n.jsx';
import { Button, Card, cx } from './ui.jsx';

const HOUR = 60; // px per hour on the time grid

const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

// Re-renders every minute so the "now" line moves (and "today" rolls over at midnight).
function useClock() {
  const [now, setNow] = useState(nowMin);
  useEffect(() => {
    const id = setInterval(() => setNow(nowMin()), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function StatusPill({ booking }) {
  const s = statusOf(booking);
  return (
    <span className={cx('inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium ring-1 ring-inset', s.chip)}>
      <s.icon size={12} aria-hidden /> {s.label}
    </span>
  );
}

// ---------- Time grid (week and day on tablets and computers) ----------

// columns: [{ key, date, doctorId?, title, isToday, bookings, onTitle?, plain?, nowDot? }]
// `plain` skips the "today" tint (day view, where every column is the same day).
export function TimeGrid({ columns, minColumn = 0, onOpen, onCreate, scrollKey }) {
  const now = useClock();
  const { start, end } = gridHours(columns.flatMap((c) => c.bookings));
  const hours = Array.from({ length: end - start }, (_, i) => start + i);
  const scroller = useRef(null);
  const y = (min) => ((min - start * 60) / 60) * HOUR;

  // Open at the first booking, or at the current time, or late morning — not at an empty 08:00.
  const firstBooking = Math.min(...columns.flatMap((c) => c.bookings).map(startMin));
  const focus = Number.isFinite(firstBooking) ? firstBooking : columns.some((c) => c.isToday) ? nowMin() : 11 * 60;
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, y(focus) - HOUR / 2);
  }, [scrollKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const template = { gridTemplateColumns: `3.25rem repeat(${columns.length}, minmax(${minColumn}px, 1fr))` };
  return (
    <Card className="overflow-hidden">
      <div ref={scroller} className="max-h-[max(26rem,calc(100dvh-17rem))] overflow-auto">
        <div className="sticky top-0 z-20 grid border-b border-slate-200 bg-white" style={template}>
          <div className="sticky left-0 z-10 bg-white" />
          {columns.map((c) => (
            <div key={c.key} className={cx('min-w-0 border-l border-slate-100 px-1.5 py-2 text-center', c.isToday && !c.plain && 'bg-brand-50')}>
              {c.onTitle ? (
                <button type="button" onClick={c.onTitle} className="w-full rounded-md hover:bg-slate-100" title={t('Open this day')}>{c.title}</button>
              ) : c.title}
            </div>
          ))}
        </div>
        <div className="relative grid" style={{ ...template, height: hours.length * HOUR }}>
          <div className="sticky left-0 z-10 bg-white">
            {hours.map((h, i) => (
              <span key={h} className={cx('absolute right-2 text-[11px] tabular-nums text-slate-500', i === 0 ? 'translate-y-0.5' : '-translate-y-1/2')} style={{ top: i * HOUR }}>
                {toHHMM(h * 60)}
              </span>
            ))}
          </div>
          {columns.map((c) => (
            <DayColumn key={c.key} column={c} hours={hours} y={y} now={now} onOpen={onOpen} onCreate={onCreate} startMinute={start * 60} />
          ))}
        </div>
      </div>
    </Card>
  );
}

function DayColumn({ column, hours, y, now, onOpen, onCreate, startMinute }) {
  const [hover, setHover] = useState(null); // half-hour slot under the pointer
  const slotAt = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return startMinute + Math.floor(((e.clientY - rect.top) / HOUR) * 2) * 30;
  };
  const showNow = column.isToday && now >= startMinute && now <= startMinute + hours.length * 60;

  return (
    // The empty area is a mouse/touch shortcut; keyboard users have the "New booking" button.
    <div
      className={cx('relative min-w-0 cursor-pointer border-l border-slate-100', column.isToday && !column.plain && 'bg-brand-50/40')}
      onMouseMove={(e) => setHover(e.target === e.currentTarget || e.target.dataset.slot ? slotAt(e) : null)}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => onCreate({ date: column.date, start: toHHMM(slotAt(e)), doctorId: column.doctorId })}
    >
      {hours.map((h, i) => (
        <div key={h} data-slot="1" className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * HOUR, height: HOUR }} />
      ))}
      {hover != null && (
        <div className="pointer-events-none absolute inset-x-0.5 flex items-center gap-1 rounded-md bg-brand-100 px-1.5 text-xs font-medium text-brand-800" style={{ top: y(hover), height: HOUR / 2 }}>
          <CalendarPlus size={12} /> {toHHMM(hover)}
        </div>
      )}
      {layoutDay(column.bookings).map(({ b, col, cols }) => (
        <Block key={b.id} b={b} onOpen={onOpen} style={{ top: y(startMin(b)) + 1, height: Math.max(22, y(Math.min(endMin(b), 1440)) - y(startMin(b)) - 2), left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }} />
      ))}
      {showNow && (
        <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: y(now) }}>
          {column.nowDot && <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-red-500" />}
        </div>
      )}
    </div>
  );
}

function Block({ b, onOpen, style }) {
  const s = statusOf(b);
  const lines = Math.floor((style.height - 6) / 14.5);
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen(b); }}
      aria-label={`${b.patientName}, ${fmtDate(b.date, 'EEEE d MMMM')}, ${timeRange(b)}, ${b.treatment}, ${b.doctorName || ''}, ${s.label}`}
      title={`${timeRange(b)} · ${b.patientName}\n${b.treatment}\n${b.doctorName || ''}\n${s.label}`}
      className={cx('absolute z-[5] flex flex-col overflow-hidden rounded-md border-l-[3px] px-1.5 py-[3px] text-left text-[11px] leading-[14.5px] shadow-sm ring-1 ring-black/5 transition-colors focus-visible:outline-2 focus-visible:outline-brand-700', s.block)}
      style={style}
    >
      <span className="flex w-full items-center gap-1">
        <s.icon size={11} className="shrink-0" aria-hidden />
        <span className="truncate text-xs font-semibold">{b.patientName}</span>
      </span>
      {lines > 1 && <span className="w-full truncate tabular-nums">{lines > 3 ? timeRange(b) : `${b.start} · ${b.treatment}`}</span>}
      {lines > 3 && <span className="w-full truncate">{b.treatment}</span>}
      {lines > 2 && <span className="w-full truncate opacity-80">{b.doctorName}</span>}
    </button>
  );
}

// ---------- Month ----------

export function MonthGrid({ date, bookings, compact, onPickDay, onOpen }) {
  const month = date.slice(0, 7);
  const today = todayISO();
  const days = monthDays(date);
  const byDay = {};
  for (const b of bookings) (byDay[b.date] ||= []).push(b);

  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7 border-b border-slate-200 text-center text-xs font-semibold text-slate-500">
        {days.slice(0, 7).map((d) => <div key={d} className="py-2">{fmtDate(d, compact ? 'EEEEEE' : 'EEEE')}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const list = byDay[d] || [];
          const outside = d.slice(0, 7) !== month;
          const selected = compact && d === date;
          const number = (
            <span className={cx('flex h-7 w-7 items-center justify-center rounded-full text-sm tabular-nums', d === today ? 'bg-brand-700 font-semibold text-white' : outside ? 'text-slate-400' : 'text-slate-700')}>
              {Number(d.slice(8))}
            </span>
          );
          const label = `${fmtDate(d, 'EEEE, d MMMM yyyy')}: ${t(list.length === 1 ? '{n} booking' : '{n} bookings', { n: list.length })}`;
          const edge = cx(i % 7 && 'border-l', i >= 7 && 'border-t', 'border-slate-100');
          if (compact) {
            return (
              <button key={d} type="button" aria-label={label} aria-pressed={selected} onClick={() => onPickDay(d)} className={cx('flex min-h-14 flex-col items-center gap-1 py-1.5', edge, selected && 'bg-brand-50 ring-2 ring-inset ring-brand-600')}>
                {number}
                <Dots list={list} />
              </button>
            );
          }
          return (
            <div key={d} onClick={() => onPickDay(d)} className={cx('min-h-28 min-w-0 cursor-pointer p-1.5 hover:bg-slate-50', edge, outside && 'bg-slate-50/60')}>
              <button type="button" aria-label={label} onClick={(e) => { e.stopPropagation(); onPickDay(d); }} className="rounded-full hover:ring-2 hover:ring-brand-200">{number}</button>
              <div className="mt-1 space-y-1">
                {list.slice(0, 3).map((b) => {
                  const s = statusOf(b);
                  return (
                    <button key={b.id} type="button" onClick={(e) => { e.stopPropagation(); onOpen(b); }} title={`${timeRange(b)} · ${b.patientName} · ${s.label}`} className={cx('flex w-full items-center gap-1 rounded border-l-[3px] px-1 py-0.5 text-left text-xs', s.block)}>
                      <s.icon size={11} className="shrink-0" aria-hidden />
                      <span className="shrink-0 tabular-nums">{b.start}</span>
                      <span className="truncate font-medium">{b.patientName}</span>
                    </button>
                  );
                })}
                {list.length > 3 && <span className="block px-1 text-xs font-medium text-slate-600">{t('+{n} more', { n: list.length - 3 })}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Dots({ list }) {
  return (
    <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
      {list.slice(0, 4).map((b) => <span key={b.id} className={cx('h-1.5 w-1.5 rounded-full', statusOf(b).dot)} />)}
      {list.length > 4 && <span className="text-[10px] leading-none text-slate-500">+</span>}
    </span>
  );
}

// ---------- Phones: week strip and day list ----------

export function WeekStrip({ date, bookings, onPickDay }) {
  const today = todayISO();
  return (
    <Card className="grid grid-cols-7 overflow-hidden">
      {weekDays(date).map((d) => {
        const list = bookings.filter((b) => b.date === d);
        const selected = d === date;
        return (
          <button
            key={d}
            type="button"
            aria-pressed={selected}
            aria-label={`${fmtDate(d, 'EEEE, d MMMM')}: ${t(list.length === 1 ? '{n} booking' : '{n} bookings', { n: list.length })}`}
            onClick={() => onPickDay(d)}
            className={cx('flex flex-col items-center gap-1 py-2', selected ? 'bg-brand-700 text-white' : 'text-slate-600')}
          >
            <span className="text-xs">{fmtDate(d, 'EEEEEE')}</span>
            <span className={cx('flex h-8 w-8 items-center justify-center rounded-full text-base font-semibold tabular-nums', d === today && (selected ? 'ring-2 ring-white' : 'text-brand-700 ring-2 ring-brand-600'))}>
              {Number(d.slice(8))}
            </span>
            <span className={cx('h-4 text-xs font-semibold tabular-nums', selected ? 'text-white' : 'text-slate-500')}>{list.length || ''}</span>
          </button>
        );
      })}
    </Card>
  );
}

export function Agenda({ bookings, onOpen, empty }) {
  if (!bookings.length) return empty;
  return (
    <ul className="space-y-2">
      {bookings.map((b) => (
        <li key={b.id}><BookingRow b={b} onOpen={onOpen} /></li>
      ))}
    </ul>
  );
}

// One booking as a wide row: used in the phone list and on the dashboard.
export function BookingRow({ b, onOpen, flat }) {
  const off = b.status === 'cancelled';
  return (
    <button
      type="button"
      onClick={() => onOpen(b)}
      className={cx('flex w-full items-stretch gap-3 text-left hover:bg-slate-50', flat ? 'px-1 py-2.5' : 'rounded-xl border border-slate-200 bg-white p-3 shadow-sm')}
    >
      <span className="w-12 shrink-0 tabular-nums">
        <span className={cx('block text-base font-semibold leading-6', off ? 'text-slate-400' : 'text-slate-900')}>{b.start}</span>
        <span className="block text-xs text-slate-500">{endTime(b)}</span>
      </span>
      <span className={cx('w-1 shrink-0 rounded-full', statusOf(b).dot)} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cx('min-w-0 break-words font-medium leading-6', off ? 'text-slate-500 line-through' : 'text-slate-900')}>{b.patientName}</span>
          <StatusPill booking={b} />
        </span>
        <span className="block text-sm text-slate-600">{b.treatment}</span>
        <span className="block text-xs text-slate-500">{b.doctorName || t('Doctor not decided yet')}</span>
      </span>
      <ChevronRight size={16} className="hidden shrink-0 self-center text-slate-300 sm:block" aria-hidden />
    </button>
  );
}

export function EmptyDay({ onAdd, filtered }) {
  return (
    <Card className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-sm font-medium text-slate-700">{filtered ? t('No bookings match the filter on this day') : t('No bookings on this day')}</p>
      <Button variant="secondary" onClick={onAdd}><CalendarPlus size={16} /> {t('New booking')}</Button>
    </Card>
  );
}
