# Learn TraqBus by building it

Use one real decision from the current slice each time. The first slice is school provisioning and one dated trip through dispatcher, crew and guardian. Your drawing is the starting point for discussion with the council. Save the accepted decision and link it from the test that verifies it.

## Start here · 35 minutes

1. **Draw for 15 minutes.** On paper, draw a dispatcher, a crew phone, a guardian phone, the TraqBus API, the identity provider and the database. Draw a second school’s guardian off to one side. Label each arrow with what moves across it, such as a sign-in token, a guardian invitation or a trip position. Mark who controls each system and where trust changes.
2. **Threat-model for 15 minutes.** Circle the things you most want to protect: a child’s roster entry, a guardian grant, and live bus location. Pick one arrow. Ask who should be allowed to send or read it, what goes wrong if it is delayed or misdirected, and where the server should enforce the rule. Write one testable control.
3. **Explain for five minutes.** Say out loud what the system knows after sign-in, what the school must approve, and what happens when access is revoked. Save one unanswered question. Have the security specialist review your sketch before refining it. [Onboarding and identity decision](decisions/0003-tenant-onboarding.md)

## Three diagrams worth drawing by hand

| Drawing | Question to answer | What belongs on the page |
|---|---|---|
| System context | Who uses TraqBus and what does it rely on? | Provider operator, school dispatcher, crew, guardian, TraqBus, and external identity or maps providers. |
| Application and data boundaries | Where do policy and data live? | Parent and Crew apps, Admin web, API, identity provider, database and optional worker. Label who can read and write each record. |
| Runtime sequence | What happens when a bus loses connectivity? | Crew phone, API/database and viewer lanes. Number capture, local persistence, stale display, reconnect, durable acknowledgement and trip close. Use one accent for a failure and another for recovery. |

Use pencil until the reading order works, then redraw in Excalidraw. Keep the editable drawing and a preview together. The existing atlas gives you comparison points. Sheets 01, 07 and 16 are enough for this exercise. [C4 model](https://c4model.com/) · [TraqBus visual atlas](../base_docs/Traqbus_Architecture_Pack/Traqbus_Visual_Atlas.html)

## A one-page threat model you can fill in

OWASP’s four questions are a practical loop: what are we building, what can go wrong, what will we do, and did we do enough? Keep the diagram and the table on one page. Capture assets, actors, trust boundaries and assumptions. Rate the impact and likelihood in words. Assign an owner, write the expected result of the verification, and record what remains open. [OWASP Threat Modeling](https://community.owasp.org/Threat_Modeling)

| Example for TraqBus | Expected control | Verification to commission |
|---|---|---|
| Two schools use roster number 042 | A student’s external number is scoped to the school. An authenticated guardian sees a student only through an active school-approved grant. | In synthetic staging, both approved guardians can read the intended student’s trip and a guardian from the other school is denied. |
| A school revokes a guardian grant during a trip | The API and live subscription enforce the current grant. | Verify that future reads and location updates stop after revocation. Define the allowed propagation time. |
| An onboarding operator needs to provision a school | Provider provisioning permissions are distinct from school access to students and live locations. | Verify provisioning succeeds and routine student and location reads are denied. |

Drawing prompts for later: Which data is retained after a trip? How do we represent the age of the last location? What happens if the server commits an event and the phone never sees the response? Where does an old device lose authorization? Add each answer to the relevant design or test record. [Two-school fixture](../tests/fixtures/two-school-onboarding.json) · [Trip contract](TRIP_SLICE.md)

## Reading shelf · pick by the decision in front of you

| When you need to understand | Read | Apply it to TraqBus |
|---|---|---|
| Threat modeling and trust boundaries | OWASP’s guide for the worksheet. Adam Shostack’s *Threat Modeling: Designing for Security* for a longer treatment. | Model guardian onboarding and trip visibility first. For each proposed control, ask how you would verify it. [OWASP guide](https://community.owasp.org/Threat_Modeling) · [Shostack’s books](https://shostack.org/books/) |
| Data systems and reliability | Martin Kleppmann and Chris Riccomini’s *Designing Data-Intensive Applications*, starting with trade-offs and transactions. AWS’s idempotency article gives a shorter applied example. | Draw where a replayed fix is recorded, when the phone can delete it, and how the latest marker stays current. [Book](https://dataintensive.net/) · [AWS Builders’ Library](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) |
| Mobile and geospatial design | Gergely Orosz’s *Building Mobile Apps at Scale*, especially offline support and fragmentation. Read Uber’s driver-map case for one production architecture. | Decide which crew capture state lives on-device and how each viewer learns a location is stale. [Book](https://www.mobileatscale.com/) · [Uber driver map engineering](https://www.uber.com/pt/en/blog/building-a-scalable-and-reliable-map-interface-for-drivers/) |
| Readable engineering docs and blog posts | Diátaxis for documentation structure and Maggie Appleton’s visual essays for explanation. | Draw an example before introducing jargon. Give the reader one job per page. [Diátaxis](https://diataxis.fr/) · [Maggie Appleton’s essays](https://maggieappleton.com/essays) |
| Load and operational evidence | Google’s SRE Workbook on SLOs and Grafana’s k6 scenario executors. | Sketch bell-time ingest, guardian viewers, and a wave of reconnects separately. Agree on what would count as good before measuring. [SRE Workbook](https://sre.google/workbook/table-of-contents/) · [k6 executors](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/) |

## One artifact, three uses

After a feature or phase, write five lines: who needed what, what surprised you, what you chose, what evidence changed your mind, and what remains open. Keep the full sketch and test evidence in the private project. Pull one reviewed synthetic example into a blog or stream.

- **First post:** *Two schools, one student number*. Use two fictional schools with roster number 042 to explain identity, registry references and guardianship.
- **First stream:** *What should a parent see when the bus goes offline?* Draw the three lanes, show a pin aging, simulate a reconnect with synthetic data, and ask what should happen if old fixes arrive after a new one.
- **Future writeup:** *How we measured the first school-bell spike*. Show the workload assumptions, what saturated first, and how you reproduced the result. Publish after there are actual measurements.

Aim for one 35-minute session for each consequential design decision. Pause reading when you have a question to answer in the build. Pick up the next reference when that question requires it. [Publication and streaming workflow](PUBLISHING.md) · [Specialist resource index](RESOURCES.md)
