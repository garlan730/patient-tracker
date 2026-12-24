import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, Loader2, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { t, useLanguage } from '../lib/i18n.jsx';
import { syncDevice, usePush } from '../lib/push.js';
import { Button, Modal } from './ui.jsx';

const DISMISSED = 'pt.pushNudge';
const read = () => { try { return !!localStorage.getItem(DISMISSED); } catch { return true; } };

// Bell button for the booking page, with a window to turn notifications on or off on this device.
// `nudge` also shows a one-time card offering it.
export default function BookingNotifications({ nudge }) {
  const { user } = useAuth();
  const { status, busy, enable, disable } = usePush(user);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [dismissed, setDismissed] = useState(read);
  if (status === 'none') return null;

  const on = status === 'on';
  const attempt = async (fn) => {
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    }
  };
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISSED, '1'); } catch { /* private mode */ }
  };

  if (nudge) {
    if (dismissed || (status !== 'off' && !error)) return null;
    return (
      <div className="mb-4 flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm">
        <Bell size={18} className="mt-0.5 shrink-0 text-brand-700" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">{t('Get notified about bookings on this phone?')}</p>
          <p className="mt-0.5 text-slate-600">{t("When a booking is added, moved, changed or cancelled. The patient's name shows on the lock screen.")}</p>
          {error && <p className="mt-1 text-red-700" role="alert">{error}</p>}
          <Button size="sm" className="mt-2" disabled={busy} onClick={() => attempt(enable)}>
            {busy && <Loader2 size={14} className="animate-spin" />} {t('Turn on')}
          </Button>
        </div>
        <button type="button" onClick={dismiss} aria-label={t('Dismiss')} className="-m-1 rounded-lg p-2 text-slate-500 hover:bg-brand-100"><X size={16} /></button>
      </div>
    );
  }

  const Icon = on ? BellRing : Bell;
  return (
    <>
      <Button variant="secondary" size="icon" onClick={() => { setError(''); setOpen(true); }} aria-label={on ? t('Booking notifications: on') : t('Booking notifications: off')} title={t('Booking notifications')}>
        <Icon size={18} className={on ? 'text-brand-700' : 'text-slate-500'} />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('Booking notifications')}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t('Close')}</Button>
            {on && <Button variant="secondary" disabled={busy} onClick={() => attempt(disable)}>{t('Turn off')}</Button>}
            {status === 'off' && (
              <Button disabled={busy} onClick={() => attempt(enable)}>
                {busy && <Loader2 size={16} className="animate-spin" />} {t('Turn on')}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-600">
          <p className="flex items-center gap-2 font-medium text-slate-900">
            <Icon size={16} className={on ? 'text-brand-700' : 'text-slate-400'} />
            {on ? t('On for this device') : t('Off for this device')}
          </p>
          <p>{t('You get a notification when a booking is added, moved, changed or cancelled, even while the app is closed.')}</p>
          <p>{t("The patient's name shows on the lock screen. Turn this on only on your own device.")}</p>
          {status === 'install' && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{t('On iPhone this only works from the home-screen app. Tap Share → Add to Home Screen, open the app from there, then come back to this page.')}</p>}
          {status === 'old' && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{t('This iPhone needs iOS 16.4 or newer. Update it under Settings → General → Software Update.')}</p>}
          {status === 'blocked' && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{t("Notifications are blocked for this app. Allow them in this device's settings, then open this page again.")}</p>}
          {error && <p className="rounded-lg bg-red-50 p-3 text-red-700" role="alert">{error}</p>}
        </div>
      </Modal>
    </>
  );
}

// Keeps this device's registration fresh and opens the right booking when a notification is tapped.
export function NotificationSync() {
  const { user, isViewer } = useAuth();
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const userId = user?.id;
  const name = user?.name;

  useEffect(() => {
    if (userId && !isViewer) syncDevice({ id: userId, name });
  }, [userId, name, isViewer, lang]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e) => {
      if (e.data?.type === 'open' && /^\/booking(\?|$)/.test(e.data.path)) navigate(e.data.path);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);

  return null;
}
