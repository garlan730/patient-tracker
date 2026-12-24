import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { useBookings } from '../lib/bookings.jsx';
import { todayISO } from '../lib/dates.js';
import { t } from '../lib/i18n.jsx';
import { BookingRow } from './BookingCalendar.jsx';
import { Card } from './ui.jsx';

const MAX = 6;

// Dashboard card: today's bookings in time order. Cancelled ones are left out.
export default function TodayBookings() {
  const navigate = useNavigate();
  const today = todayISO();
  const { bookings, loading, error } = useBookings(today, today);
  const list = bookings.filter((b) => b.status !== 'cancelled');

  return (
    <Card className="mb-6 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <CalendarDays size={16} className="text-brand-700" /> {t("Today's bookings")}
          {!loading && !error && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs tabular-nums text-brand-800">{list.length}</span>}
        </h2>
        <Link to="/booking" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">{t('Open calendar')} <ArrowRight size={14} /></Link>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-red-700">{t("Bookings couldn't be loaded.")} {error}</p>
      ) : loading ? (
        <p className="mt-2 text-sm text-slate-500">{t('Loading bookings…')}</p>
      ) : list.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">{t('No bookings today.')}</p>
      ) : (
        <ul className="mt-2 grid gap-x-8 lg:grid-cols-2">
          {list.slice(0, MAX).map((b) => (
            <li key={b.id} className="border-t border-slate-100"><BookingRow b={b} flat onOpen={() => navigate(`/booking?open=${b.id}`)} /></li>
          ))}
        </ul>
      )}
      {list.length > MAX && <Link to="/booking?view=day" className="mt-2 inline-block text-sm font-medium text-brand-700 hover:underline">{t('+{n} more', { n: list.length - MAX })}</Link>}
    </Card>
  );
}
