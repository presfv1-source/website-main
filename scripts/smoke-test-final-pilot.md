# Final Pilot Smoke Test

Environment:
- Production URL: `https://<your-domain>`
- Test owner account:
- Test agent phone/email:
- Test lead phone (your cell):

## Pass/Fail Checklist

- [ ] 1. Owner login -> Home shows exception copy and no broken layout.
- [ ] 2. Settings -> FUB connected -> Test FUB shows people > 0 or clear skip reasons.
- [ ] 3. Sync FUB Now -> leads appear with source `followupboss`.
- [ ] 4. Create test lead via webhook or owner test tool using my cell.
- [ ] 5. Receive first SMS with AI assistant disclosure and STOP.
- [ ] 6. Reply through qualification -> receive two time slots.
- [ ] 7. Reply Reschedule -> receive new slots.
- [ ] 8. Go silent 30+ min -> curl pursuit cron -> receive soft-check SMS.
- [ ] 9. Pick a slot -> test agent phone receives SMS; test agent email receives email + `.ics`.
- [ ] 10. Agent Google Calendar shows event if OAuth connected.
- [ ] 11. Force timeout/exhausted pursuit -> Home shows needs attention.
- [ ] 12. Reply after commit -> confirmation-only behavior, no requalification.

## Curl commands

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/cron/commitment-pursuit"
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/cron/commitment-timeout"
```

## Where to check logs

- Server logs: Replit deployment logs/runtime logs.
- Twilio delivery/debug: Twilio console message logs + webhook status route activity.
- App timeline: lead conversation/message history and exception inbox.
- Cron output: JSON responses from cron curl commands.
