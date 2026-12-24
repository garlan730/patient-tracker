import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck } from 'lucide-react';
import { useData } from '../lib/data.jsx';
import { useBookingActions, useBookings } from '../lib/bookings.jsx';
import { DAY_HOURS, DURATIONS, endMin, endTime, findConflicts, startMin, timeRange, toHHMM } from '../lib/bookingTime.js';
import { TREATMENT_GROUPS, isListedTreatment, treatmentMinutes } from '../lib/treatments.js';
import { fmtDate, todayISO } from '../lib/dates.js';
import { t } from '../lib/i18n.jsx';
import { Button, Field, Input, Modal, Select, Textarea } from './ui.jsx';

const OTHER = '__other';
const NO_DOCTOR = '__none';
const EMPTY = { patientName: '', phone: '', doctor: '', treatment: '', otherTreatment: '', date: '', start: '', duration: 60, note: '' };

// On phones, don't open the keyboard before staff have seen the form.
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

export const durationLabel = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h && t(h === 1 ? '{n} hour' : '{n} hours', { n: h }), m && t('{n} min', { n: m })].filter(Boolean).join(' ');
};

// Add or edit a booking. `target` = { booking } to edit, { date?, start?, doctorId? } for a new one, null = closed.
export default function BookingForm({ target, onClose, onSaved }) {
  const { doctors } = useData();
  const { saveBooking } = useBookingActions();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = target?.booking;

  useEffect(() => {
    if (!target) return;
    const b = target.booking;
    setError('');
    setBusy(false);
    setForm(b
      ? {
          patientName: b.patientName, phone: b.phone || '', note: b.note || '',
          doctor: b.doctorId || NO_DOCTOR,
          treatment: isListedTreatment(b.treatment) ? b.treatment : OTHER,
          otherTreatment: isListedTreatment(b.treatment) ? '' : b.treatment,
          date: b.date, start: b.start, duration: b.duration,
        }
      : { ...EMPTY, date: target.date || todayISO(), start: target.start || '', doctor: target.doctorId || '' });
  }, [target]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // Choosing a treatment fills in how long it usually takes; staff can still change it.
  const setTreatment = (e) => {
    const treatment = e.target.value;
    setForm((f) => ({ ...f, treatment, duration: treatmentMinutes(treatment) || f.duration }));
  };

  const doctorId = form.doctor === NO_DOCTOR ? '' : form.doctor;
  const doctorName = doctors.find((d) => d.id === doctorId)?.name || (editing?.doctorId === doctorId ? editing?.doctorName : '') || '';
  // That day's bookings, to mark taken times and warn about double bookings.
  const { bookings: sameDay } = useBookings(target ? form.date : '', target ? form.date : '');
  const draft = { id: editing?.id, date: form.date, start: form.start, duration: Number(form.duration), doctorId };
  const conflicts = findConflicts(draft, sameDay);

  const times = useMemo(() => {
    const list = [];
    for (let m = DAY_HOURS.start * 60; m < DAY_HOURS.end * 60; m += 15) list.push(toHHMM(m));
    if (form.start && !list.includes(form.start)) list.push(form.start);
    return list.sort();
  }, [form.start]);
  const taken = (time) => {
    const m = startMin({ start: time });
    return !!doctorId && sameDay.some((o) => o.id !== editing?.id && o.status !== 'cancelled' && o.doctorId === doctorId && startMin(o) <= m && m < endMin(o));
  };
  const durations = DURATIONS.includes(Number(form.duration)) ? DURATIONS : [...DURATIONS, Number(form.duration)].sort((a, b) => a - b);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await saveBooking(editing?.id, {
        ...form, doctorId, doctorName,
        treatment: form.treatment === OTHER ? form.otherTreatment : form.treatment,
      });
      onSaved?.({ date: form.date });
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  // A doctor who was removed from the list still shows on the booking being edited.
  const missingDoctor = editing?.doctorId && !doctors.some((d) => d.id === editing.doctorId);

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      size="lg"
      title={editing ? t('Edit booking') : t('New booking')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" form="booking-form" disabled={busy}>
            {busy ? t('Saving…') : conflicts.length ? t('Save anyway') : t('Save booking')}
          </Button>
        </>
      }
    >
      <form id="booking-form" onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Patient name')}>
            <Input value={form.patientName} onChange={set('patientName')} placeholder={t('e.g. Sinta Rahayu')} pattern=".*\S.*" autoComplete="off" required autoFocus={!editing && !isTouch()} />
          </Field>
          <Field label={t('WhatsApp number')}>
            <Input type="tel" value={form.phone} onChange={set('phone')} placeholder="0812-…" autoComplete="off" />
          </Field>
          <Field label={t('Doctor')}>
            <Select value={form.doctor} onChange={set('doctor')} required>
              <option value="">{t('Select a doctor…')}</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              {missingDoctor && <option value={editing.doctorId}>{editing.doctorName}</option>}
              <option value={NO_DOCTOR}>{t('Not decided yet')}</option>
            </Select>
          </Field>
          <Field label={t('Treatment')}>
            <Select value={form.treatment} onChange={setTreatment} required>
              <option value="">{t('Select a treatment…')}</option>
              {TREATMENT_GROUPS.map((g) => (
                <optgroup key={g.name} label={g.name}>
                  {g.items.map((i) => <option key={i.name} value={i.name}>{i.name}</option>)}
                </optgroup>
              ))}
              <option value={OTHER}>{t('Other (type it)…')}</option>
            </Select>
          </Field>
          {form.treatment === OTHER && (
            <div className="sm:col-span-2">
              <Field label={t('Treatment name')}>
                <Input value={form.otherTreatment} onChange={set('otherTreatment')} pattern=".*\S.*" required />
              </Field>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div className="col-span-2 sm:col-span-1">
            <Field label={t('Date')}>
              <Input type="date" value={form.date} onChange={set('date')} required />
            </Field>
          </div>
          <Field label={t('Time')}>
            <Select value={form.start} onChange={set('start')} required>
              <option value="">{t('Pick a time…')}</option>
              {times.map((time) => <option key={time} value={time}>{time}{taken(time) ? ` · ${t('taken')}` : ''}</option>)}
            </Select>
          </Field>
          <Field label={t('Duration')}>
            <Select value={form.duration} onChange={set('duration')}>
              {durations.map((d) => <option key={d} value={d}>{durationLabel(d)}</option>)}
            </Select>
          </Field>
        </div>

        {conflicts.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>
              <b>{t('{doctor} already has a booking at this time:', { doctor: doctorName })}</b>{' '}
              {conflicts.map((c) => `${timeRange(c)} ${c.patientName}`).join(', ')}
            </span>
          </div>
        )}
        {!editing && form.date && form.date < todayISO() && (
          <p className="flex items-center gap-2 text-sm text-amber-800"><AlertTriangle size={15} className="shrink-0" /> {t('This date has already passed.')}</p>
        )}

        <Field label={t('Note')} hint={t('Optional')}>
          <Textarea rows={2} value={form.note} onChange={set('note')} />
        </Field>

        {form.date && form.start && (
          <p className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <CalendarCheck size={16} className="mt-0.5 shrink-0 text-brand-700" />
            <span>
              <b>{fmtDate(form.date, 'EEEE, d MMMM yyyy')}</b>, {form.start}–{endTime(draft)}
              {doctorName && <> · {doctorName}</>}
            </span>
          </p>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
