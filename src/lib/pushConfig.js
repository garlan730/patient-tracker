// Booking notifications. The public key is public by design; its private half is a secret in the Cloudflare
// Worker (worker/). PUSH_URL is the Worker's address: while it's empty, notifications are switched off.
export const VAPID_PUBLIC_KEY = 'BEjQiLsKMqZF6AQ25JLr99yHoj0bcIGZV0CPKecIiCH7mQMnT44WtaNCEoqjLw3BA4avd6VZVtPpAYAsD1FS1Lg';
export const PUSH_URL = 'https://baruga-booking-push.garlan730.workers.dev/';
