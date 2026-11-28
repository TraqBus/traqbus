# Workload and scale targets

Founder forecast: 100 cumulative schools by month 3, 200 by month 6, 1,200 by month 12. Expect 10–20 buses per school and 40–50 students per bus. These are planning ranges.

| Horizon | Schools | Buses | GPS fixes/sec if all buses active at 10-second sample interval |
|---|---:|---:|---:|
| Month 3 | 100 | 1,000–2,000 | 100–200 |
| Month 6 | 200 | 2,000–4,000 | 200–400 |
| Month 12 | 1,200 | 12,000–24,000 | 1,200–2,400 |

At month 12 this is 480,000–1,200,000 student places across the fleet. Use measured guardian sessions per active bus to size fan-out. Model viewer connections and reads, snapshot/reconnect spikes and offline backlog separately. A backlog illustration: a 10-minute outage at one fix every ten seconds across 2,000 buses accumulates 120,000 fixes. Measure bounded drain without allowing it to swamp live writes.

Use reproducible synthetic two-school cases for access boundaries and parameterized k6 fixtures at progressively larger fleet sizes. Commit the workload, thresholds, environment, results and saturation point. Define acceptable location freshness, p95 read/ingest latency, errors and recovery time before running. Run a month-3 envelope as the first commercial growth target subject to calibrated viewer assumptions. Treat month 6/12 as planning and measurement milestones. Jaipur DPS is available as a potential field pilot and does not replace internal tests.

Start with indexed tenant/trip access, bounded batches, dedupe, graceful backpressure, a latest-location read model, and observability. Keep history queries off the live path as demand grows. Extract ingestion or fan-out only when measured resource contention and recovery targets justify it. Published capacity comes from reproducible evidence.
