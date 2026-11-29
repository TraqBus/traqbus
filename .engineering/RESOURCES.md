# Engineering references

Open the row for your task and jump to the relevant section. Treat this as a starting index. Check current policy or SDK versions at the point of decision. Cite implementation references at a tag or commit when copying or adapting code, and verify licence terms.

| Specialist | Read first |
|---|---|
| Chief architect | [C4 model](https://c4model.com/) for diagram scope. [arc42](https://arc42.org/overview) for scenarios and quality trade-offs. |
| First principles | [First-principles review](reviews/FIRST_PRINCIPLES.md) for the OODA loop, cadence and result format. Use firsthand workflow evidence and the relevant upstream row below. |
| Security | [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) and [MASVS](https://mas.owasp.org/MASVS/) for web/API and mobile verification. |
| Backend | [AWS Builders’ Library on idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) and [transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html). Read the pattern independently of hosting choice. |
| Mobile | Gergely Orosz’s [Building Mobile Apps at Scale](https://www.mobileatscale.com/), chapters 5, 7, 11 and 28. [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/), [Android service start restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start), [Apple Core Location](https://developer.apple.com/documentation/corelocation/handling-location-updates-in-the-background). Inspect [Traccar's tracking SDK](https://github.com/traccar/traccar-client-sdk) and [OwnTracks Android](https://github.com/owntracks/android) for upstream code. |
| Frontend | [WAI ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/) for controls and keyboard behavior. [MapLibre React Native](https://maplibre.org/maplibre-react-native/docs/setup/getting-started/) for native renderer integration. |
| Database | [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) and [PostGIS documentation](https://postgis.net/documentation/). Inspect owner/bypass behavior before proposing RLS. |
| Realtime and geospatial | [Uber driver map architecture](https://www.uber.com/pt/en/blog/building-a-scalable-and-reliable-map-interface-for-drivers/) for map layer ownership. [OSRM API](https://project-osrm.org/docs/v5.24.0/api/) for route and map matching contracts. |
| Infrastructure and SRE | [Google SRE Workbook](https://sre.google/workbook/table-of-contents/) for SLOs and monitoring. [OpenTelemetry](https://opentelemetry.io/docs/) for instrumentation. |
| QA | [Android testing fundamentals](https://developer.android.com/training/testing/fundamentals) for mobile test boundaries. [Playwright best practices](https://playwright.dev/docs/best-practices) for browser behavior. |
| Performance | [k6 scenario executors](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/) to model bell-time arrivals and persistent viewers separately. |
| Product and domain | [GOV.UK user research](https://www.gov.uk/service-manual/user-research) for dispatch observation and workflow interviews. Use school evidence for handover and exception rules. |
| Governance | [Diátaxis](https://diataxis.fr/) for document types and [Michael Nygard’s ADR format](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions) for preserving rationale. |

## Shared production case studies

- [Uber Driver RIBs](https://www.uber.com/us/en/blog/driver-app-ribs-architecture/) and [driver map isolation](https://www.uber.com/pt/en/blog/building-a-scalable-and-reliable-map-interface-for-drivers/). Study a trip's ownership of workers and map layers. The published architecture is historical.
- [Flexport on React Native and Expo](https://blog.expo.dev/react-native-and-expo-at-flexport-2ac7841b2268). Compare the documented in-app GPS and logistics workflows to Traqbus’s background-tracking requirements.
- [Shopify in 2025](https://shopify.engineering/five-years-of-react-native-at-shopify) and [Shopify in 2026](https://shopify.engineering/back-to-native). Read together to see how successful shared UI and agent-assisted native development can change the decision at different times.

The founder supplied a local PDF copy of Gergely Orosz's *Building Mobile Apps at Scale* in the surrounding workspace's `base_docs/`. Use it for offline support and device fragmentation when planning Crew capture, and CI/CD and testing when planning releases. Use the [author's chapter index](https://www.mobileatscale.com/) when the local copy is unavailable. Keep the supplied PDF in the private workspace.

For hosted HTTP work, consult [Node 24 HTTP](https://nodejs.org/docs/latest-v24.x/api/http.html) for request-body handling, connection lifecycle and server shutdown, and verify behavior with real loopback tests.
