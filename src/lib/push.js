import { useCallback, useEffect, useState } from 'react';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { auth, db, friendlyError } from './firebase.js';
import { getLanguage, t } from './i18n-core.js';
import { isIos, isStandalone } from './install.js';
import { PUSH_URL, VAPID_PUBLIC_KEY } from './pushConfig.js';

// Booking notifications on this device. Each device that turns them on is saved in
// `pushSubscriptions/{hash of its address}` { userId, userName, endpoint, p256dh, auth, lang, updatedAt };
// the Cloudflare Worker in worker/ does the sending.
const FLAG = 'pt.push'; // the user who turned notifications on here
const flag = {
  get: () => { try { return localStorage.getItem(FLAG) || ''; } catch { return ''; } },
  set: (id) => { try { if (id) localStorage.setItem(FLAG, id); else localStorage.removeItem(FLAG); } catch { /* private mode */ } },
};
const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// on | off | blocked (switched off in the phone's settings) | install (iPhone: only works from the home screen)
// | old (iPhone before iOS 16.4) | none
function currentStatus(userId) {
  if (!PUSH_URL) return 'none';
  if (!supported()) return isIos() ? (isStandalone() ? 'old' : 'install') : 'none';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && flag.get() === userId ? 'on' : 'off';
}

const keyBytes = () => Uint8Array.from(atob(VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const idFor = async (endpoint) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))].map((b) => b.toString(16).padStart(2, '0')).join('');

const existing = async () => {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  return (await reg?.pushManager.getSubscription()) || null;
};

async function subscribe(user) {
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() }));
  const { endpoint, keys } = sub.toJSON();
  const id = await idFor(endpoint);
  await setDoc(doc(db, 'pushSubscriptions', id), {
    userId: user.id, userName: user.name, endpoint, p256dh: keys.p256dh, auth: keys.auth, lang: getLanguage(), updatedAt: new Date().toISOString(),
  });
  return id;
}

async function callWorker(body) {
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(PUSH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    keepalive: true, // still goes out if staff close the app right after saving
  });
  if (!res.ok) throw new Error(`notifications: ${res.status}`);
  return res.json();
}

// Tell the other devices about a booking. The booking is already saved, so a problem here must never
// look like a failed save: it's only logged.
export async function announceBooking(kind, bookingId) {
  if (!PUSH_URL) return;
  try {
    const sub = await existing().catch(() => null);
    await callWorker({ kind, bookingId, device: sub ? await idFor(sub.endpoint) : '' });
  } catch (err) {
    console.warn('[push]', err.message);
  }
}

// Stop this device's notifications. Patient names show on the lock screen, so this also runs on sign-out;
// `forget: false` remembers the choice for when the same person signs in again.
export async function releaseDevice({ forget = true } = {}) {
  if (forget) flag.set('');
  const sub = await existing().catch(() => null);
  if (sub) {
    const id = await idFor(sub.endpoint);
    // Cancelling the address is what really stops them; removing the record is tidying up.
    await sub.unsubscribe().catch(() => {});
    await Promise.race([deleteDoc(doc(db, 'pushSubscriptions', id)).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
  }
  changed();
}

// On start and when the language changes: refresh this device's record, or stop if someone else signed in.
export async function syncDevice(user) {
  const owner = flag.get();
  if (!PUSH_URL || !owner || !supported()) return;
  if (owner !== user.id || Notification.permission !== 'granted') return releaseDevice();
  try {
    await subscribe(user);
  } catch (err) {
    console.warn('[push]', err.message);
    // The phone wants a tap before it signs up again: show notifications as off so staff can turn them on.
    if (err.name === 'NotAllowedError') { flag.set(''); changed(); }
  }
}

export function usePush(user) {
  const [, rerender] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const fn = () => rerender((n) => n + 1);
    listeners.add(fn);
    // Back from the phone's settings, where permission may have changed.
    document.addEventListener('visibilitychange', fn);
    return () => { listeners.delete(fn); document.removeEventListener('visibilitychange', fn); };
  }, []);

  const run = useCallback(async (fn) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
      changed();
    }
  }, []);

  // Must be called straight from a tap: iPhones only show the permission question then.
  const enable = useCallback(() => run(async () => {
    if ((await Notification.requestPermission()) !== 'granted') {
      throw new Error(t('Notifications were not allowed on this device.'));
    }
    let id;
    try {
      id = await subscribe(user);
    } catch (err) {
      await releaseDevice();
      throw new Error(friendlyError(err));
    }
    flag.set(user.id);
    // A real notification through the whole chain, so staff see right away that it works.
    const result = await callWorker({ kind: 'test', device: id }).catch(() => null);
    if (!result?.sent) throw new Error(t("Notifications are on, but the test notification couldn't be sent. Turn them off and on again later."));
  }), [run, user]);
  const disable = useCallback(() => run(() => releaseDevice()), [run]);

  return { status: currentStatus(user?.id), busy, enable, disable };
}
