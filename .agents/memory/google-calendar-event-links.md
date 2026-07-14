---
name: Google Calendar event link account pinning
description: Why "Could not find the requested event" appears on working calendar events and how to fix it.
---

# Google Calendar event links must be pinned to the connected account

When the app surfaces a Google Calendar event `htmlLink` for the user to open,
append `authuser=<connectedCalendarEmail>` to the URL.

**Why:** A successfully-created event still shows Google's own page error
"Could not find the requested event." when the link opens under a *different*
Google account than the one that owns the event (i.e. the browser's active
Google account ≠ the connected calendar). This is Google's web UI error, NOT an
API/app failure — server logs will show `[google-cal] Created event <id>` for
the create. Diagnosing this from the toast/snackbar alone is misleading because
the snackbar looks like an app error but is rendered by calendar.google.com.

**How to apply:** Whenever returning/rendering a Google event link, wrap it so
`authuser=<email>` is added (use the connected agent/calendar email). Helper
pattern lives in the calendar-verification-appointment route (`withAuthUser`).
