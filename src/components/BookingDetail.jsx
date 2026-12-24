import { useEffect, useState } from 'react';
import { CalendarClock, MessageCircle, Pencil, ClipboardList, Phone, Stethoscope, StickyNote, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { BOOKING_STATUS, reminderMessage, useBookingActions } from '../lib/bookings.jsx';
import { timeRange } from '../lib/bookingTime.js';
import { normalizeWhatsapp, whatsappUrl } from '../lib/inventory.jsx';
import { fmtDate, fmtDateTime } from '../lib/dates.js';
import { t } from '../lib/i18n.jsx';
import { durationLabel } from './BookingForm.jsx';
import { Button, Modal, cx, useConfirm } from './ui.jsx';

// One booking: its details, one-tap status, WhatsApp reminder, edit and (admins) delete.
export default function BookingDetail({ booking: b, onClose, onEdit }) {
  const { isAdmin } = useAuth();
  const { setBookingStatus, markReminded, deleteBooking } = useBookingActions();
  const confirm = useConfirm();
  const [error, setError] = useState('');

  useEffect(() => setError(''), [b?.id]);
  if (!b) return null;

  const attempt = async (fn) => {
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    }
  };
  const phone = normalizeWhatsapp(b.phone);

  const remind = () => {
    // Open straight from the tap so the browser doesn't block it as a pop-up.
    window.open(whatsappUrl(phone, reminderMessage(b)), '_blank', 'noopener');
    attempt(() => markReminded(b.id));
  };
  const remove = async () => {
    const ok = await confirm({
      title: t('Delete booking?'),
      message: t("{name}'s booking on {date} will be permanently deleted. If the patient cancelled, choose Cancelled instead so the history stays.", { name: b.patientName, date: fmtDate(b.date) }),
      confirmLabel: t('Delete'),
      danger: true,
    });
    if (ok) attempt(async () => { await deleteBooking(b.id); onClose(); });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={b.patientName}
      footer={
        <>
          {isAdmin && (
            <Button variant="danger-ghost" size="icon" className="mr-auto" onClick={remove} aria-label={t('Delete booking')} title={t('Delete booking')}><Trash2 size={16} /></Button>
          )}
          <Button variant="secondary" onClick={() => onEdit(b)}><Pencil size={15} /> {t('Edit')}</Button>
          <Button onClick={remind} disabled={!phone || b.status === 'cancelled'}><MessageCircle size={16} /> {t('Remind on WhatsApp')}</Button>
        </>
      }
    >
      <dl className="space-y-2.5 text-sm text-slate-700">
        <Row icon={CalendarClock} label={t('Date and time')}>
          <b className="font-semibold text-slate-900">{fmtDate(b.date, 'EEEE, d MMMM yyyy')}</b>
          <span className="block tabular-nums">{timeRange(b)} · {durationLabel(b.duration)}</span>
        </Row>
        <Row icon={ClipboardList} label={t('Treatment')}>{b.treatment}</Row>
        <Row icon={Stethoscope} label={t('Doctor')}>{b.doctorName || t('Not decided yet')}</Row>
        <Row icon={Phone} label={t('WhatsApp number')}>
          {b.phone ? <a href={`tel:+${phone}`} className="text-brand-700 hover:underline">{b.phone}</a> : <span className="text-slate-500">{t('No number yet. Add one to send a reminder.')}</span>}
        </Row>
        {b.note && <Row icon={StickyNote} label={t('Note')}><span className="whitespace-pre-line">{b.note}</span></Row>}
      </dl>

      <fieldset className="mt-5">
        <legend className="mb-2 text-sm font-medium text-slate-700">{t('Status')}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {Object.entries(BOOKING_STATUS).map(([key, s]) => {
            const active = b.status === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => !active && attempt(() => setBookingStatus(b.id, key))}
                className={cx(
                  'flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium ring-1 ring-inset transition-colors',
                  active ? cx(s.chip, 'ring-2') : 'text-slate-600 ring-slate-200 hover:bg-slate-50'
                )}
              >
                <s.icon size={15} className="shrink-0" /> {s.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      <p className="mt-4 text-xs text-slate-500">
        {b.remindedAt && <span className="block">{t('Reminder opened on {date} by {name}', { date: fmtDateTime(b.remindedAt), name: b.remindedBy })}</span>}
        {t('Last updated by {name}', { name: b.updatedBy })} · {fmtDateTime(b.updatedAt)}
      </p>
    </Modal>
  );
}

function Row({ icon: Icon, label, children }) {
  return (
    <div className="flex gap-3">
      <dt className="mt-0.5 shrink-0 text-slate-400"><Icon size={16} aria-hidden /><span className="sr-only">{label}</span></dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}
