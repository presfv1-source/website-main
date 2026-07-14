---
name: Calendar hold creation on lead claim
description: Why unassigned-committed leads have no Google Calendar event, and where the claim path creates it
---

Google Calendar events for a committed lead are only created at commit time, and
only when the lead already has an agent whose calendar is connected. A lead that
commits while UNASSIGNED (owner SMS says "Open LeadHandler to assign") therefore
never gets a calendar hold — its commitment task exists with `calendarEventId`
null.

`moveLeadCalendarEvents` (calendar/reassign.ts) only MOVES real events; it will
not create one for a task whose `calendarEventId` is null. So reassigning such a
lead the normal way still leaves the calendar empty.

**Rule:** creating the calendar hold for a previously-unassigned committed lead
happens on CLAIM/assignment, via `ensureLeadCalendarForAgent()` in reassign.ts.
It repoints open tasks to the claimer, MOVES any real event, and CREATES a new
event (sentinel-claim `pending:<taskId>` then `createEvent`, rollback to null on
failure) when the task has a deadline and the claimer's calendar isConnected.

**Why:** no agent at commit ⇒ nobody's calendar to book onto; the booking must be
deferred until an agent owns the lead.

**How to apply:** any new "assign a committed lead" path (not just the one-click
claim endpoint) should call `ensureLeadCalendarForAgent` — plain
`moveLeadCalendarEvents` is insufficient because it never creates.
