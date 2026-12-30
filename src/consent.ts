// The consent step before every call (Consent in Dialogs.tsx) is versioned by the date its wording took
// effect. The app sends the version with each call's request, and the server keeps it on the session
// record with the time (netlify/functions/_shared/pilot.ts). Change it whenever that wording changes.
export const CONSENT_VERSION = '2026-12-30';
/** What the server accepts as a version: a date, like CONSENT_VERSION. */
export const CONSENT_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
