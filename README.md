# Klinik Utama Baruga Medical Center — Patient Tracker (React)

React rewrite of the original single-file patient tracker.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
```

## Deploy (GitHub Pages)

Pushing to `main` builds and publishes the site with `.github/workflows/deploy.yml`.
One-time setup: repo **Settings → Pages → Source: GitHub Actions**.
Live at https://garlan730.github.io/patient-tracker/ (the path is set by `base` in `vite.config.js`;
change it if you rename the repo).

## Firebase backend

Sign-in uses **Firebase Authentication** with a **username + password** and data lives in **Cloud Firestore**
(`asia-southeast2`, Jakarta) in project `patient-tracker-8a04c` — config in `src/lib/firebase.js`.

- **Usernames:** Firebase needs an email, so a username like `sinta` is stored as
  `sinta@patient-tracker-8a04c.firebaseapp.com` (no mailbox). Accounts created with a real email can still
  sign in by typing that email. See `toLoginEmail` in `src/lib/firebase.js`.
- **Passwords:** anyone can change their own (key icon next to Sign out). For a forgotten password, an admin
  uses **Users → Reset password**: delete the old login in the Firebase console, then set a new password in the app.
- **Who can sign in:** a Firebase Auth account *and* an active `users/{uid}` document
  (`name`, `email`, `role: admin|staff|viewer|website`, `active: true`). Admins add staff from the **Users** page.
- **Security rules:** `firestore.rules`. After changing it, paste it into
  Firebase console → Firestore Database → **Rules** → **Publish**.
- **Removing someone:** deactivate them on the Users page (blocks access immediately). Deleting the login
  itself is done in Firebase console → Authentication → Users.
- **Backups:** the free Spark plan has no automatic backups. Admins should use **Users → Download backup**
  regularly and store the file securely — it contains patient data.

## Features

- **Sign in** (Firebase Auth) with roles — Admin (doctors, users, delete patients) and Staff (track progress, add/edit/archive patients, notes)
- **Dashboard** — KPIs, patients by next step, steps per month, status breakdown, caseload per doctor, recent activity (charts link into filtered tracker views)
- **Two patient groups** — *Tanam's Patients* (Consultation → Crown Placement, 11 steps) and *Internal Patients*
  (Anatomic Impression, Vertical Dim., Sent to Lab, Arrived at Clinic, Placement), each with its own tab in the tracker and on the dashboard.
  Step lists live in `src/lib/constants.js` (`TREATMENT_STEPS`, `INTERNAL_STEPS`).
- **Tracker** — real dates via date picker (shown as `12 Oct 2026`), per-step notes, out-of-order date warning, next-step highlight
- **Patient panel** — timeline + timestamped note log with author
- **Filters** — search, doctor, status, next step, date range on any step or last activity, archived; sort; filters live in the URL so views can be bookmarked
- **Edit / archive / delete** patients
- **Inventory** — stock list with low-stock flags (also on the dashboard), stock updates (used / received /
  count correction) with full history, and material requests that open WhatsApp with the request filled in.
  Requests are tracked Requested → Ordered → Received; marking Received adds the quantities to stock. Admins set
  up items and the WhatsApp number (bottom of Inventory → Stock).
- **Patient Booking** — calendar by month (what it opens on), week, or day (one column per doctor); phones get
  month and day, each with a list. Click an empty time to add a booking: patient, WhatsApp number, doctor, treatment, date, time, duration, note.
  Warns when the doctor is already booked. Status: Scheduled, Confirmed, Attended, No-show, Cancelled (hidden until
  switched on). A button opens WhatsApp with the reminder written; staff press send. Today's bookings show on the
  dashboard. Treatments and usual durations live in `src/lib/treatments.js`. Bookings aren't in **Download backup**.
- **Booking notifications** — each person turns them on per device (bell on the booking page; iPhones need iOS 16.4+
  and the home-screen app). A new, moved, changed or cancelled booking is sent to every other device that has them on,
  with the patient's name. Signing out or being deactivated stops them. The app (`src/lib/push.js`, `public/sw.js`)
  asks a small Cloudflare Worker (`worker/`) to send; it reads Firestore with the staff member's own sign-in, so
  `firestore.rules` stay in charge. Its secret for this is `VAPID_PRIVATE_KEY` (kept in Cloudflare and the git-ignored
  `worker/.dev.vars`). Deploy from `worker/` with `npx wrangler deploy`, then put its address in
  `src/lib/pushConfig.js`; while that is empty, notifications are switched off. Tests: `node --test worker/test/*.mjs`.
- **Bookings from the website** — booking.barugamedicalcenter.com (repo `baruga-website`, `src/booking/`) adds its bookings
  to the calendar as **Scheduled**, created by "Website", and staff phones are notified. The page has no access to the
  database: it posts to the Worker (`/website-booking`, `worker/src/website.js`), which checks every field, limits how
  many come in, and saves with its own login. That login has the role **Website (bookings only)**: `firestore.rules` let
  it add bookings and read the doctor list, not patients, notes or existing bookings.
  Setup: publish `firestore.rules`; add a user with the username `website` and that role; from `worker/` run
  `npx wrangler deploy` and `npx wrangler secret put WEBSITE_PASSWORD` (that user's password). To stop website
  bookings, deactivate the user. Doctors are matched by the name in their photo's file name on the website ("arizal");
  a doctor who isn't on the Doctors page still shows by name, without a column of their own.
- **Home-screen app** — installable on phones: Android shows an **Install app** button (sidebar and sign-in page);
  iPhone shows Share → Add to Home Screen steps. Opens full screen with the clinic icon. Settings in
  `public/manifest.webmanifest`, icons in `public/icons/`. Needs internet (no offline mode).
- **Indonesian / English** — Indonesian by default; switch with **ID / EN** in the sidebar or on the sign-in page
  (remembered per device). Text is written in English in the code and wrapped in `t('…')`; Indonesian lives in
  `src/lib/i18n-id.js`, keyed by the English text. Missing entries show in English and log a warning in `npm run dev`.
  Dental terms follow the clinic's own wording (Cetak Crown, Pasang Crown, Kontrol, Healing Abutment).
- **Export CSV** (opens in Excel) of the current filtered view

## Data & security

Patient data is shared between all signed-in staff through Firestore. Every read and write is checked by
`firestore.rules`: only active users can see patients, only admins manage doctors/users and delete patients,
and notes can only be deleted by their author or an admin. Firebase keeps people signed in on that browser
until they click **Sign out**, so sign out on shared computers.
