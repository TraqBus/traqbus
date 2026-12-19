# Deferred modules

These slices are deferred by founder direction. Keep their seams in the core design and implement each when prioritized. First versions of all five now exist: see [ADR 0018](decisions/0018-school-operations.md) for what each includes. The "Later depth" column is still open, except complaint photos and off-route, long-stop and overspeed alerts, which are built.

| Module | Complete commercial slice | Later depth |
|---|---|---|
| Attendance | Driver marks pickup/drop or absence; parent sees committed status; admin can correct with actor, time and reason. | QR and advanced attendance policies. |
| Notifications and communication | Send targeted push from committed trip/attendance/delay events. Admin can send one scoped broadcast. Record intent, retries and outcome; keep in-app status accessible. | Scheduling, advanced targeting, alternate channels. |
| Complaints and feedback | Parent submits a categorized issue, admin replies and transitions open → in progress → resolved, parent can see the outcome. | Attachments, SLAs and complaint analytics. |
| Reports and analytics | Admin sees daily trip and attendance summaries, including start/end and delays, and exports scoped CSV. | Historical analytics, custom reports and route performance. |
| Safety | School-configured contacts, urgent incident/SOS submission, visible delivery state, named admin acknowledgement and manual call fallback during outages. Verify the school owns response. | Automated escalation, deviation/idle/overspeed detection. |
