# Traqbus architecture — C4 model

A [C4](https://c4model.com/) view of the system at three zoom levels. Legend: **solid = shipped/verified**, **dashed = planned/not built**. This reflects reality as of the dated-trip slice (merged in PR #10) plus the dev HTTP transport branch. Keep this in sync when containers or components change (MASTER_CHARTER: update the diagram with the change).

The three levels answer three different questions:
- **Context** — who uses Traqbus and what external systems it depends on.
- **Container** — the separately deployable/runnable pieces and how they talk.
- **Component** — inside the API, how one trip flows through the code.

---

## Level 1 — System context

```mermaid
flowchart TB
  dispatcher([Dispatcher<br/>school staff]):::person
  crew([Crew<br/>driver]):::person
  guardian([Guardian<br/>parent]):::person
  provider([Provider operator<br/>TraqBus]):::person

  traqbus[Traqbus<br/>school transport operations]:::system

  idp[[Identity provider<br/>OIDC]]:::extplanned
  maps[[Map / tiles provider]]:::extplanned
  push[[Push: APNs / FCM]]:::extplanned

  dispatcher -->|publishes dated trips, resolves exceptions| traqbus
  crew -->|starts/ends trip, streams GPS| traqbus
  guardian -->|watches child's trip + freshness| traqbus
  provider -->|onboards schools, sets bus allowance| traqbus
  traqbus -.->|validate token issuer/sig/exp/aud| idp
  traqbus -.->|tiles + route geometry| maps
  traqbus -.->|start / delay / pickup notices| push

  classDef person fill:#08427b,stroke:#052e56,color:#fff;
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff;
  classDef extplanned fill:#f5f5f5,stroke:#999,color:#333,stroke-dasharray:5 4;
```

Identity, maps, and push are all **planned** — ADR 0003 leaves the identity provider open, and maps/ETA are deferred until spatial queries and measurable ETA error justify them (MASTER_CHARTER choices table).

---

## Level 2 — Containers

```mermaid
flowchart TB
  subgraph clients[Client apps — all planned]
    admin[Admin web<br/>React]:::cplanned
    crewapp[Crew app<br/>Kotlin / Android]:::cplanned
    parent[Parent app<br/>React Native / Expo<br/>+ mobile-web viewer]:::cplanned
  end

  subgraph backend[Backend]
    api[API<br/>TypeScript · Fetch handler<br/>+ Node HTTP bridge]:::cshipped
    worker[Worker<br/>notifications / exports]:::cplanned
    db[(PostgreSQL<br/>Neon)]:::cshipped
  end

  idp[[OIDC IdP]]:::cplanned
  push[[APNs / FCM]]:::cplanned

  admin -.->|HTTPS/JSON| api
  crewapp -.->|HTTPS/JSON, GPS fixes| api
  parent -.->|HTTPS/JSON, poll snapshot| api
  api -->|pg · parameterized SQL · transactions · FOR UPDATE| db
  api -.->|validate token| idp
  worker -.->|read committed events| db
  worker -.->|deliver| push

  classDef cshipped fill:#1168bd,stroke:#0b4884,color:#fff;
  classDef cplanned fill:#f5f5f5,stroke:#999,color:#333,stroke-dasharray:5 4;
```

What is actually shipped: the **API** (the Fetch request handler and, on the transport branch, the Node HTTP bridge that adapts sockets to it) and **PostgreSQL** (migration + store). There is no production process that boots a pool and listens yet (issue #17), no worker, and no clients. The API connects to Postgres with the `pg` driver using parameterized SQL and short transactions; the guardian viewer currently **polls** a snapshot — there is no push/subscription path (issues #12, #21).

---

## Level 3 — Components inside the API (trip slice)

```mermaid
flowchart TB
  subgraph bridge_layer[Transport]
    bridge[http-server.ts<br/>Fetch &lt;-&gt; Node bridge<br/>body limit, abort, hop-by-hop strip]:::shipped
    authn[authenticate<br/>resolve actor + school membership]:::planned
  end

  subgraph api_layer[Application]
    router[http.ts · tripHttp<br/>routing, validation, role checks,<br/>error -&gt; status mapping]:::shipped
    domain[trip.ts · Trip domain<br/>state machine, invariants, dedupe]:::shipped
  end

  subgraph data_layer[Persistence]
    store[postgres.ts · postgresTrips<br/>publish / transition / recordFix / guardianSnapshot<br/>transactions, FOR UPDATE OF t, idempotent inserts]:::shipped
    latest[trip_latest<br/>latest-location read model]:::planned
    batch[batch /fixes<br/>multi-row insert]:::planned
    sub[SSE subscriptions<br/>live fan-out]:::planned
    mig[(migration 001_trip_slice.sql<br/>schools, members, students,<br/>guardian_links, trips, trip_students, location_fixes)]:::shipped
  end

  bridge --> router
  authn -.-> router
  router --> store
  router --> domain
  store --> mig
  store -.->|maintain on commit| latest
  batch -.-> store
  sub -.->|broadcast from| latest

  classDef shipped fill:#1168bd,stroke:#0b4884,color:#fff;
  classDef planned fill:#f5f5f5,stroke:#999,color:#333,stroke-dasharray:5 4;
```

### One trip through the components
1. **Publish** — `tripHttp` validates (UUID trip id, service date, unique roster ≤100), checks the dispatcher role, calls `store.publish`, which inserts the trip + roster in one transaction. Identical retry → 200; conflicting plan → 409.
2. **Start** — assigned crew only; `store.transition` locks the trip row (`FOR UPDATE OF t`), sets `active`, mints a `capture_session`. Retry while active returns the same session.
3. **Fix** — crew streams GPS; `store.recordFix` validates the session, dedupes on the `(school_id, trip_id, sequence)` PK, inserts, commits before acknowledging. *This is the per-fix-per-commit path the probe showed saturates ~500/s — batching is issue #11.*
4. **Observe** — guardian polls `store.guardianSnapshot`, a 4-table authz join + `LATERAL` latest-fix read; it re-checks the live guardian link and `revoked_at` every call. *The planned `trip_latest` read model (#12) moves this off `location_fixes`.*
5. **End** — crew submits `finalSequence`; the store refuses to complete unless committed fixes match (`count = max = finalSequence`), then marks `completed`. Identical end retry returns the same result.

### Where the planned pieces attach
- **authenticate()** (#16) is the whole trust boundary — today only a test stub exists.
- **trip_latest** (#12) + **batch /fixes** (#11) are the two scale levers the review and the probe point at.
- **SSE subscriptions** (#21) broadcast from `trip_latest`, with authorization resolved once at subscribe time.

Full backlog: tracking issue #24. Open decisions: discussion #25.
