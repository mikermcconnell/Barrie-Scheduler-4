# Data Schema Reference

> Firestore collections, TypeScript types, and storage patterns for Barrie Transit Scheduler.

This reference distinguishes two layers:

- **Stored document shape** describes Firestore/Storage wire data. Server-written dates are Firestore `Timestamp` values unless a field is explicitly documented as an ISO string.
- **Application model** describes the deserialized TypeScript shape used by the UI and services. These models commonly expose Firestore timestamps as `Date` values.

Street Design Studio currently has **no Firestore or Storage collection**. Its schema-version-1 native project is defined in `utils/street-design-studio/domain.ts` and stored by `utils/street-design-studio/storage.ts` in device-local IndexedDB (`street-design-studio-v1`). The active project ID is a localStorage pointer only. The `analyticsStreetDesignStudio` key is a Planning Data workspace access feature; it does not grant a new Firebase data path. Check `docs/street-design-studio/` before proposing cloud persistence.

Type excerpts below are intentionally abridged navigation aids. The linked TypeScript declaration is authoritative; update this file when a persisted field, collection, storage path, or canonical type location changes.

---

## Firestore Structure

```
firebase/
├── users/{userId}/                       # Profile; teamId is the active-team pointer
│   ├── schedules/{scheduleId}             # Transit On Demand saved schedules
│   ├── scheduleDrafts/{draftId}           # Legacy schedule autosave metadata retained by dataService
│   │   └── versions/{versionId}            # Legacy schedule draft versions
│   ├── draftSchedules/{draftId}          # Working schedule copies
│   │   └── checkpoints/{checkpointId}    # Immutable named restore points
│   ├── systemDrafts/{draftId}             # Current multi-route/system-wide fixed-route drafts
│   ├── newScheduleProjects/{projectId}   # Wizard project state
│   ├── shuttleProjects/{projectId}        # User-scoped Shuttle Planner projects
│   └── files/{fileId}                    # Uploaded file metadata; owner-write, scheduler-admin read for support
│
├── teams/{teamId}/
│   ├── members/{userId}                  # Team membership
│   ├── platformConfig/default            # Team-specific platform / hub configuration
│   ├── masterSchedules/{routeIdentity}/  # Published schedules
│   │   ├── versions/{versionId}          # Version history
│   ├── scheduleReviews/{reviewId}         # Team-visible bounded review metadata/status
│   ├── operationsPlanningScenarios/{scenarioId} # Team run-cutting workflow metadata + active revision pointer
│   ├── connectionLibrary/default         # Shared connection targets used by app services
│   ├── publicTimetable/default           # Team-managed brochure content defaults
│   ├── routeConnectionConfigs/{routeIdentity} # Per-route connection settings
│   ├── transitAppData/{docId}            # Transit App analytics datasets
│   ├── performanceData/{docId}           # STREETS / ops performance datasets
│   ├── performanceConfig/load            # Team passenger-capacity policy
│   ├── todPickupData/{docId}             # Monthly pickup maps + daily On Demand KPI reports
│   ├── performanceSnapshots/{month}      # Monthly performance rollups (YYYY-MM)
│   ├── performanceImports/{importId}     # STREETS raw-import audit and server queue metadata
│   ├── simulatorFeed/metadata            # City Simulator day-feed pointers (server-written; see docs/SIMULATOR_FEED.md)
│   ├── parking/default                   # Shared parking-code settings + active storage pointer
│   │   └── months/{month}                # Monthly parking usage/revenue import metadata
│   ├── parking/history                   # LocoMobi strategy-history manifest + active aggregate pointer
│   ├── parking/historyLocations          # Revisioned LocoMobi meter links to reviewed physical locations
│   ├── odMatrixData/{docId}              # Origin-destination datasets
│   │   └── imports/{importId}            # OD import history
│   ├── residentialGrowth/{docId}         # Monthly issued/occupied residential growth datasets
│   │   └── imports/{importId}            # Residential Growth import history
│   ├── routePlanner2Projects/{projectId} # Camp Shuttle Planner saved projects (internal Route Planner 2 key)
│   │   └── scenarios/{scenarioId}        # Saved editable route concepts
│   │       └── runtimeSnapshots/{snapshotId} # Accepted/rejected Mapbox runtime decisions
│   ├── detourNotices/{noticeId}           # Team-authored route detour or stop-closure notice
│   │   ├── overlays/{overlayId}           # Snapshotted GTFS route/direction and editable detour geometry
│   │   └── publications/{publicationId}   # Immutable manual MyRide posting record
│   ├── routeConceptPlannerProjects/{projectId} # Neutral complete-route concept projects
│   │   └── alternatives/{alternativeId}  # Complete route alternatives
│   │       └── patterns/{patternId}       # Direction, loop, or return patterns
│   └── fleetPlan/default                 # Shared fleet-planning workbook metadata + active storage pointer
│       └── versions/{versionId}          # Fleet Plan version history
│
├── teamInvites/{inviteCode}              # Invite lookup -> teamId + teamName + default join access
├── developerSupportSessions/{adminUid}   # One expiring inspect/edit session per scheduler admin
├── developerSupportAudit/{auditId}       # Append-only support-session start/stop audit
├── mail/{mailId}                          # Server-created outbound email queue consumed by Firebase extension
│
└── migrations/                           # Data migration tracking
```

`teams/{teamId}/connectionLibrary/default` and `teams/{teamId}/routeConnectionConfigs/{routeIdentity}` are used by the application and documented here because code reads and writes those paths directly.
`teams/{teamId}/members/{userId}` is the durable source of team membership. The `userId` field must match the document ID so a collection-group query filtered to the signed-in user can safely enumerate only that user's teams. The required collection-group `userId` index is declared in `firestore.indexes.json`. `users/{userId}.teamId` selects the active team; joining an additional team does not replace an existing active-team pointer unless activation is explicitly requested.
`teams/{teamId}/publicTimetable/default` stores the team-managed brochure copy used by the Public Timetable generator preview/export.
`teams/{teamId}/routePlanner2Projects/{projectId}` stores Camp Shuttle Planner project metadata, with editable route concepts saved under its `scenarios/{scenarioId}` subcollection. The existing `routePlanner2Projects` path remains stable to avoid a data migration.
`teams/{teamId}/detourNotices/{noticeId}` stores editable notice copy, effective schedule, map frame, workflow status, and optimistic revision. Route overlays snapshot GTFS geometry/stops so later feed changes do not rewrite saved notices. Each overlay stores immutable operational `closureStart`/`closureEnd` anchors, sparse interior `closureWaypoints` used only to reshape the published closed-section line, sparse `detourWaypoints`, dense closure/detour geometry, and an optional `routeLabelPosition` that is re-snapped to the detour line. Temporary stop impacts may store an optional `temporaryStopCode` alongside their public name and position. Older overlays without `closureWaypoints` load with an empty list. Publication records store the posted revision, generated filenames, MyRide URL, and posting audit fields; version 1 keeps PDF/PNG files as browser downloads rather than Cloud Storage objects.
`teams/{teamId}/routeConceptPlannerProjects/{projectId}` is separate neutral Route Concept Planner storage. Its integer `revision` supports optimistic conflict detection; alternatives and their patterns are saved atomically with the root document.
`teams/{teamId}/fleetPlan/default` stores the active shared Fleet Plan metadata and the Storage path for the current normalized workbook JSON payload. Its `versions/{versionId}` subcollection stores immutable version metadata for rollback/audit workflows. The Strategic Plan reads this same active pointer and payload for its read-only 2027–2032 evidence view; it creates no Strategic Plan Fleet Plan document or Storage object.
`mail/{mailId}` is an outbound queue written by trusted report Functions and consumed by the configured `firestore-send-email` extension. It is not a client-readable or client-writable application collection.

### Device-local browser storage

Fare Programs keeps one optional source workbook in IndexedDB database `scheduler4-fare-programs`, object store `workbooks`, key `high-school-pass-source`. The record contains the workbook `Blob`, file name, MIME type, source `lastModified`, and local `savedAt` timestamp. This is browser-and-device-local convenience storage: it is not synchronized between users or devices, is not written to Firestore or Cloud Storage, is replaced when a planner selects another workbook, and is deleted through the workspace's **Remove saved workbook** action. Parsed transaction rows and Mapbox geocodes are not separately persisted.

Camp Shuttle Planner keeps one crash/refresh recovery copy per active team-and-user scope in IndexedDB database `scheduler4-route-planner-2`, object store `drafts`. The record key is `{teamId}:{userId}` and the value contains the complete unsaved `RoutePlanner2Project`, a record version, and a numeric `savedAt` timestamp. Recovery is device-local, expires after 30 days, and is removed after a successful team save. It is not shared persistence and must never be restored across users or teams.

### Cloud Storage Paths

```
storage/
├── users/{userId}/
│   ├── drafts/{draftId}_{timestamp}.json # Legacy schedule autosave payload
│   ├── drafts/{draftId}_versions/{versionId}_{timestamp}.json
│   ├── draftSchedules/{draftId}_{writeToken}.json
│   ├── draftSchedules/{draftId}_checkpoints/{checkpointId}.json
│   ├── systemDrafts/{draftId}_{timestamp}.json
│   ├── newScheduleProjects/{projectId}_{timestamp}.json
│   └── files/{timestamp}_{safeName}
│
└── teams/{teamId}/
    ├── masterSchedules/{routeIdentity}_v{version}_{nonce}.json
    ├── scheduleReviews/{reviewId}/{creatorId}/schedule.json
    ├── operationsPlanningScenarios/{scenarioId}/versions/{revision}.json
    ├── routeMaps/{safeName}
    ├── transitAppData/{allPaths}
    ├── performanceData/{allPaths}
    ├── todPickupData/{timestamp}.json
    ├── todPickupData/raw/{serviceDate}/{runId}.xlsx
    ├── performanceData/{timestamp}-overview.json
    ├── performanceData/{timestamp}-report.json
    ├── performanceData/months/{timestamp}-{YYYY-MM}.json
    ├── performanceData/months/{timestamp}-route-{routeId}-{YYYY-MM}.json
    ├── performanceData/views/{timestamp}-{detailMode}-{YYYY-MM}.json
    ├── performanceViews/load-profiles/{generation}-{YYYY-MM}.json
    ├── performanceViews/simulator-days/{YYYY-MM-DD}/{generation}.json
    ├── performanceImports/raw/{timestamp}.csv
    ├── parking/{month}_{timestamp}.json
    ├── parking/revenue/{month}_{source}_{timestamp}.json
    ├── odMatrixData/{allPaths}
    ├── residentialGrowth/{allPaths}
    └── fleetPlan/v{versionNumber}_{timestamp}.json
```

`teams/{teamId}/performanceData/metadata` may store multiple storage pointers for the same import:
- `storageMode`: `monthly` for current chunked performance history, or older `monolithic` data
- `monthlyStoragePaths`: month → full monthly performance summary JSON
- `routeMonthlyStoragePaths`: route → month → route-scoped monthly summary JSON
- `dashboardMonthlyStoragePaths`: dashboard detail mode (`overview`, `otp`, `ridership`, or `operator-dwell`) → month → compact monthly view JSON
- `loadProfileMonthlyStoragePaths`: month → compact versioned Load Profiles view JSON
- `ridershipTrendStoragePath`: compact versioned fixed-route daily boarding projection at `teams/{teamId}/performanceViews/ridership-trends/{generation}.json`
- `overviewStoragePath`: lightweight recent overview payload for dashboard first-load
- `reportStoragePath`: report-focused snapshot used by the daily email
- `storagePath`: legacy full performance summary pointer used by older imports only
- `serviceDateImportVersions`: service date → sortable receipt revision (`13-digit timestamp-UUID`); prevents an older import from replacing a newer correction for the same date. Numeric legacy revisions are normalized on read, and dates without a stored revision use the current metadata document update time as a conservative fallback.

`teams/{teamId}/performanceImports/{importId}` is both the raw-import audit record and the queue boundary for Power Automate uploads. For automated uploads, `contentHash` is a SHA-256 hash of the decoded CSV plus the processor/schema/runtime version. The first job uses that hash as `importId`; re-deliveries reuse a queued, processing, or completed job, while content whose prior jobs reached terminal failure receives a unique hash-prefixed `importId` and can be processed again. Automated imports move through `queued` → `processing` → `completed`; failures store a bounded `errorMessage`, increment `attemptCount`, and retry at most three times. Interactive imports move through `publishing` → `completed` or `failed`, and the create trigger ignores their non-queue `publishing` state. The document records `processorVersion` where applicable, the sortable string `sourceRevision`, `rawStoragePath`, service dates, record/warning counts, content length/type, actor, and lifecycle timestamps. The raw CSV is written to a unique object before the queue document is created, so the background processor never observes a job without its source object. History rebuilds replay only completed and legacy status-less records in deterministic receipt order; a rebuild is blocked when an overlapping queued, processing, publishing, or retryable-failed import exists.

Server-created performance summary object names use a timestamp plus a unique generation identifier. Server metadata publication compares the Firestore document revision read before aggregation; on a conflict, the unpublished generation is removed and the merge is retried from the newly published history. The retry also compares `serviceDateImportVersions`, retaining a newer existing same-day correction while still accepting dates not already present. In-app CSV imports and Excel imports converted to normalized CSV both use this authenticated server publication boundary, so they cannot bypass the revision check with a direct browser metadata write.

Load Profiles view schema v1 stores only date/day type, route-direction load profiles, reliable stop-level observation counts, compact positive peak-load trip candidates, data-quality fields, and the source performance schema version. It preserves `occurrenceIndex` when available. The files are not directly readable by ordinary members; `sharedWorkspaceData` validates the metadata-owned team path and enforces `workspaceOperations` plus `operationsLoadProfiles` before returning a bounded date/route-filtered response. Team owners/admins publish performance metadata and Storage generations; ordinary members have read-only dashboard access. Writers upload every monthly view before replacing the metadata pointer. Existing history can be prepared with `functions/scripts/backfill-load-profile-views.mjs`; the script is dry-run by default and uses a transaction so a stale backfill cannot replace a newer import.

The full monthly performance archives still include load-profile fields for legacy consumers and are readable through the broader Operations access rule. The compact-view permission is therefore the supported UI/API boundary, not complete field-level secrecy, until the remaining performance readers move behind backend-filtered views.

Dashboard monthly views retain the same daily metric objects required by their named tab while omitting unrelated tab data and schedule-runtime evidence. The Operator Dwell view also retains aggregated load profiles because its incident map and timeline use them for passenger-context estimates. Same-team and shared-source readers prefer these pointers only when they cover every requested source month, then fall back to route-scoped or full monthly archives when an older generation is absent or incomplete. Shared-source detail reads request and merge one month per backend response to keep bounded HTTP payloads. Every generation is uploaded before the Firestore pointer changes, uses an immutable versioned path with private browser caching, and is removed only after a later metadata commit. Existing active history can be prepared with `functions/scripts/backfill-performance-dashboard-views.mjs`; the script is dry-run by default and transactionally refuses to publish if the source generation changes.

Simulator day feed schema v1 (`functions/src/simulatorDay.ts`) stores one service day of STREETS stop visits for the City Simulator's replay view: per-trip scheduled and observed times, boardings, alightings, sanitized APC load, GTFS match, and data-quality counts, with no operator identity. `teams/{teamId}/simulatorFeed/metadata` holds `days`, a map of service date → `{ storagePath, sourceRevision, importId, dayType, gtfsVersion, trips, tripsMatched, generatedAt }`, plus `lastError` from the most recent failed publication. Only the `publishSimulatorDays` trigger and its backfill script write these paths; a date is replaced only by an equal-or-newer source revision, and generations are deleted after the pointer moves. There are no client rules beyond the support-session catch-alls: reads go through `sharedWorkspaceData` (`simulatorDayIndex`, `simulatorDay`) with the Load Profiles permission boundary. See `docs/SIMULATOR_FEED.md`.

Ridership Trends projection schema v1 stores the cutover date, generated baseline hash, latest service date, update time, and one fixed-route boarding total per post-cutover service date. It deliberately omits route, stop, trip, operator, alighting, load, and Transit On Demand detail. Performance publishers must preserve dates that have aged out of detailed retention, replace same-date corrections idempotently, upload the next projection before changing `ridershipTrendStoragePath`, and remove the prior object only after the metadata commit. Standalone same-team reads require `analyticsRidershipTrend`; Strategic Plan contextual reads require `analyticsStrategicPlan`. Shared and contextual reads use `sharedWorkspaceData` and the requesting team's configured performance source. See `docs/RIDERSHIP_TRENDS.md`.

Specialized Transit schema v1 contains exact month totals/comparisons, reconciliation coverage and note, service-date/hour/location activity buckets, aggregate recurring-demand thresholds, public common-location labels and reviewed coordinates, and source hashes/page counts. Location status is `unmapped`, `automatic`, or `reviewed`; coordinate provenance is null or `gtfs-stop`, `known-place`, legacy `mapbox`, `mapbox-permanent`, or `manual`. Only `mapbox-permanent` is reusable stored Mapbox evidence; legacy `mapbox` values must be resolved again or manually reviewed. It deliberately omits raw PDF bytes, BookingId values, and ClientId values. On the Vite localhost development server, one team-keyed record containing the dataset and derived metadata is stored in IndexedDB database `scheduler4-specialized-transit-local`, object store `datasets`; the metadata pointer uses `local-specialized-transit://{teamId}/revision-{revision}` and never leaves that browser. A separate local-storage ledger counts attempted Permanent Geocoding requests for the current UTC month and blocks the localhost client at 999. The non-local development fallback retains `teams/{teamId}/specializedTransitData/metadata` in Firestore and `teams/{teamId}/specializedTransitData/revision-{revision}-{nonce}.json` in Storage. Canonical types and validation live under `utils/specialized-transit/`. See `docs/SPECIALIZED_TRANSIT_DASHBOARD.md`.

`teams/{teamId}/monthlyRidershipReports/{YYYY-MM}` is a server-only audit written transactionally with the deterministic `mail/monthly-ridership-{teamId}-{YYYY-MM}` queue document. The audit records the template used. Template 2 audits record the report and template versions, month, queued timestamp, mail document ID, recipient count, fixed-route and On Demand coverage, and the exact derived metrics used in the email: the All Services total, year to date and riders per service hour, plus each service's month, year-to-date, weekday-average, service-hour and riders-per-hour values. Audits written by template version 1 keep their original day-type and projected-annual fields. It does not duplicate recipient addresses or detailed operational records. The audit prevents scheduler retries from queueing the same month twice; the email extension's `mail` document remains the delivery-status source of truth. Client rules intentionally grant no access to the audit collection.

`teams/{teamId}/monthlyRidershipReportConfig/active` selects the monthly email template with a numeric `templateVersion` of 1 or 2. It is server-read only, and template 2 applies when it is missing or invalid.

`teams/{teamId}/peerDigests/{weekOf}` holds one Peer Agency Watch digest per Monday (`PeerDigestDoc` in `functions/src/peerDigest.ts`): the edited items, upcoming events and quiet agencies, per-agency research results, the count of items dropped by the source-link check, token and search usage with an estimated cost, and `includedInReportAt` once a daily report carried it. `{weekOf}_partial` documents are tuning runs on a few agencies and are never emailed to management. `teams/{teamId}/peerDigestConfig/settings` holds `mode` (`draft` when missing, or `live`), `editorNotes`, `barrieContext`, `monthlyBudgetUsd` (default 100) and `maxRunUsd` (default 20); `peerDigestConfig/spend-{YYYY-MM}` is an increment-only ledger of estimated API spend for the month. All are written and read by Functions with admin access; client rules grant no access. See `docs/PEER_AGENCY_WATCH.md`.

`teams/{teamId}/monthlyServiceHours/{YYYY-MM}` holds official monthly service hours for the monthly email, as positive numeric `conventional`, `onDemand`, and `specialized` fields. Missing, zero, or non-numeric fields are treated as not entered. The monthly email function reads the report month and the same month one year earlier with admin access. No client entry form or client rule exists yet, so documents are entered by an administrator until one is added. When a month has no entered `conventional` value, template 2 uses scheduled hours calculated from current published `masterSchedules` content; with no entered `onDemand` value, it uses `ON_DEMAND_SCHEDULED_DAILY_HOURS`.

Partner teams, such as WATT or Dillon, can use shared source mappings instead of copied JSON. `teams/{teamId}.dataSourceTeamIds.transitApp`, `.performance`, and `.fleetPlan` may point at a source team such as Barrie Transit. Transit App metadata at `teams/{sourceTeamId}/transitAppData/default` points to one canonical aggregate under `teams/{sourceTeamId}/transitAppData/{timestamp}.json`; both the standalone Transit App workspace and the Strategic Plan workspace read that same object. The app reads shared Transit App, STREETS, Ridership Trends, and Fleet Plan evidence through the `sharedWorkspaceData` Cloud Function, which verifies the signed-in user belongs to the requesting team, the requesting team is explicitly configured to read from the source team, and the member has the relevant standalone or Strategic Plan permission. Imports and writes remain scoped to their existing permissions and target team.

Partner teams can read published master schedules from a configured source team when their member has Fixed Route or Strategic Plan access. `teams/{teamId}.dataSourceTeamIds.masterSchedules` may point at the source team; when omitted, the Master Schedule Browser retains its compatibility fallback to `dataSourceTeamIds.performance` for partner teams with no local schedules. Shared master-schedule access is read-only.

`teams/{teamId}/operationsPlanningScenarios/{scenarioId}` stores bounded
workflow metadata for a source-pinned block-audit, daily run-cut, and anonymous
weekly roster scenario. The active pointer includes `activeRevision`, immutable
Storage `storagePath`, payload byte count, source-manifest fingerprint,
source-freshness state, validation counts, status, and create/update/submit/
approve audit fields. Large normalized rules, source manifests, imported Codex
proposal, recomputed assessment, and anonymous roster content are stored at
`teams/{teamId}/operationsPlanningScenarios/{scenarioId}/versions/{revision}.json`.
Fixed Route members may create, revise, and submit; approval is owner/admin or
audited support-edit only. Integrity and stale-source state block submission;
integrity, stale-source, and contractual state block approval. Approved
scenarios and all historical revision objects are immutable. Source photographs
and employee identity are not stored.

The Strategic Plan reuses this same Master Schedule metadata and Storage content without copying it. A requesting member with `analyticsStrategicPlan` may read same-team schedules or a source explicitly configured by `dataSourceTeamIds.masterSchedules`; `workspaceFixedRoute` remains the alternate read permission for Scheduled Transit. Strategic Plan access does not satisfy any Master Schedule write rule.

`teams/{sourceTeamId}/strategicPlanWorkplans/default` stores the current editable project-control schedule. Schema v1 contains a bounded source record, schedule range, monotonic `revision`, and at most 250 tasks with WBS, phase/chapter, ownership, weekly dates, status, progress, dependencies, notes, and typed task/deliverable/review/meeting/engagement segments. Each save checks the loaded revision in a transaction and writes an immutable full snapshot to `strategicPlanWorkplans/default/versions/{revision}`. New versions include `audit: { editedByUid, editedByName, editedAt, summary, changes[] }`; each change identifies an added, updated, or deleted task and its bounded before/after field values. Rules bind `updatedBy` and `audit.editedByUid` to the authenticated caller and require the matching version in the same atomic write. Same-team members with `analyticsStrategicPlan` may maintain the plan. A partner team with the same permission may collaborate only when `dataSourceTeamIds.strategicPlanWorkplan` explicitly names the source team. Older immutable versions without `audit` remain readable and receive a client-side legacy-history label. Developer support retains scoped read/edit behavior. This mapping does not grant write access to source evidence, Master Schedule, Fleet Plan, GTFS, or performance records.

Performance schema v12 extends daily dwell summaries with `exposureByRouteOperator`, `eligibleTimepointVisits`, and `incidentsPer1kEligibleVisits`. Each exposure row counts deduplicated normal timepoint observations with valid observed arrival and departure for one route/operator pair, allowing route and operator filters to keep matching numerators and denominators. Dwell incidents may include a deterministic `incidentId`, scheduled/observed timing context, vehicle/direction, passenger activity, reliable load status, and coordinates; cascades repeat `incidentId` for stable joining. These fields are optional so older stored days remain readable. `byOperatorDwell.totalReportableDwellMinutes` remains the moderate/high-only dwell total used by compact report snapshots.

Performance schema v13 adds optional `occurrenceIndex` to load-profile and ridership-heatmap stops. The value is the zero-based visit number for that physical stop within one trip. It keeps repeated loop visits separate and aligns the same visit when other stops shift its `routeStopIndex`. Ridership heatmaps may also store `multipleStopPatterns` so the dashboard can disclose within-day pattern variation. Older summaries remain readable but cannot recover repeated visits that were already collapsed; rebuild or re-import them when occurrence-level passenger flow is required.

Performance schema v14 adds stable `tripId` identity to ridership-heatmap columns so distinct trips with the same terminal departure time no longer merge. New trip columns also retain `vehicleId` and the applied `capacity`; each daily summary retains the applied default capacity and capacity-config version. Pre-v14 summaries remain readable, but same-time collisions cannot be repaired without rebuild or re-import.

Performance schema v15 changes passenger-count semantics without adding fields: new system, route, hour, stop, route-hour and heatmap summaries include `InBetween` boarding/alighting movements. Matching intermediate boardings are included on existing observed-trip rows; passenger-only trips do not become observed-trip evidence. Operational timing, dwell, service hours, trip/vehicle counts, and observed-load eligibility remain normal-row-only. The existing `dataQuality.inBetweenFiltered` value denotes operational exclusion, not passenger-count exclusion. Runtime logic remains version 4 and stable heatmap trip identity remains version 14. Existing stored days are not automatically rebuilt. See `docs/OPERATIONS_DASHBOARD_METRICS.md` for attribution and historical-correction boundaries.

Local historical passenger correction is prepared by `scripts/prepareRidershipCorrection.mjs` and `scripts/lib/ridershipCorrection.ts`. The local manifest/ledger and staged files do not add a Firestore collection, change persisted field shapes, or write Firebase data; no rules/index changes are required for this offline tool. Historical daily schema and import/runtime revisions are preserved rather than presenting a passenger-only patch as a full operational rebuild. Before any separately approved live migration, correction provenance/version protection and all monthly/route/overview/report/load-profile pointers and `performanceSnapshots` coverage must be reconciled and reviewed with deployed rules. See the Operations metric register for the staging and exception contract.

`teams/{teamId}/performanceConfig/load` stores the team-managed passenger-capacity policy: `schemaVersion: 1`, `defaultCapacity`, normalized `vehicleCapacities`, monotonic `version`, `updatedAt`, and `updatedBy`. Capacities are whole numbers from 20 through 150, with at most 500 vehicle overrides. Members may read the policy; owners/admins may write it. Writes use an expected-version transaction. Server CSV ingest and history rebuild load one policy snapshot before aggregation; workbook import loads it immediately before browser aggregation. The 65-passenger value is only the fallback when no valid team policy exists.

`teams/{teamId}/todPickupData/metadata` stores the active Transit On Demand data pointer plus the most recent automatic report date/raw-archive pointer. The Storage JSON at `teams/{teamId}/todPickupData/{timestamp}.json` contains automatic daily Licensee KPI summaries and may retain legacy monthly pickup-map datasets for backward compatibility. The active Ridership UI reads only `dailyReports`; legacy `months` data is preserved as read-only stored data and is not rendered or replaced by the client. Automatic imports archive the source workbook at `teams/{teamId}/todPickupData/raw/{serviceDate}/{runId}.xlsx`, authenticate with the server-side `INGEST_API_KEY`, and assign the previous Toronto calendar day supplied by Power Automate. Daily summaries persist completed-trip totals and aggregated pickup/drop-off activity by stop/location, not raw rider or trip records. The workbook itself contains no trustworthy service date, so the email automation supplies yesterday from the received timestamp. Raw request rows, rider-identifying fields, and address columns are not persisted in summary JSON. Daily Excel KPI imports are bounded to 5 MB and 1,000 worksheet rows. Team members may read the data; the client exposes no manual TOD write path, while the Cloud Function writes through Admin SDK only after secret-key authentication.

`teams/{teamId}/todZoneConfig/default` stores the shared mutable TOD zone draft. Schema v4 contains revision metadata, managed zone definitions and source colors, polygon rings stored as `{ lon, lat }` coordinate maps (converted to standard `[longitude, latitude]` arrays in the client and GeoJSON), explicit connection stops with one or more zone codes, explicit stop include/exclude/replace overrides, an effective date, source and review note, and the last published version ID. Mutable schema-v1 through v3 drafts are upgraded in memory with the source zones introduced after that version; shared connection records are merged by stop ID and zone code. The next save or publication persists v4. Historical publications are read without retroactive migration. The map wrapper is required because Firestore does not support arrays directly nested inside arrays. Saves use optimistic sequential revisions. `teams/{teamId}/todZoneConfig/default/versions/{versionId}` stores immutable publications with the same zone definition plus the current City stop assignment snapshot and publication attribution; each v4 snapshot row retains `isConnectionStop` and `connectionZoneCodes` so connection status is historically reproducible per zone. Effective resolution chooses the latest publication whose `effectiveFrom` is on or before each service date; publication time and revision resolve same-date ties. Team members can read publications; only owners/admins can read or change the mutable draft and can publish, while published version documents cannot be updated or deleted. Client validation limits drafts to 80 polygons, 250 vertices per polygon, 5,000 vertices total, 1,500 connection stops, and 1,000 overrides; the rules also bound top-level list sizes. See `docs/TOD_ZONES.md` for assignment and source semantics.

`teams/{teamId}/parking/default` stores the active Parking workspace settings and Storage pointers for Parking usage and Parking Revenue payloads. Code-family mappings connect annual HotSpot discount codes such as `RS2025`, `RS26`, and manual yearly overrides to a department, including the department color, short code, active years, preferred year format (`2026` or `26`), optional `ignoreData` setting that excludes the department's rows from Parking usage summaries and plate analysis, and optional `ignoreFlags` setting that suppresses plate-level indicators for that department. Parking settings also store the department color legend sort choice, spot-location labels, editable Parking Revenue categories, and reviewed Parking Revenue mappings with display name, optional `locationKind` (`physical` or `non_spatial`), nullable latitude/longitude, optional space count, optional `categoryId`, and linked HotSpot/QR source IDs. Missing `locationKind` values are treated as `physical` for backward compatibility. Seeded categories are Downtown, Waterfront, Hybrid, Marina, Hospital, Allandale GO, and Special Events. HotSpot and QR ID `9000` are seeded into one Special Events mapping with `locationKind: non_spatial`, null coordinates, and no capacity; these rows remain in revenue/session/category/source/time analysis while map pins, map-coverage denominators, and capacity-derived metrics treat location and capacity as not applicable. The app bundles City ParkingLatLong locations as default reviewed physical locations. `parkingLocationWorkbook.ts` parses newer City lat/lng workbooks for future reviewed refresh support, but the current production UI does not call it. Department-code usage imports store normalized summaries under `storagePath`; Parking Revenue imports store source-aware monthly datasets under `revenueStoragePath` in Storage at `teams/{teamId}/parking/revenue/`. Revenue schema v2 retains the source `amount`, `tax`, and `total` fields and adds the canonical `taxInclusiveAmount`, calculated as Amount plus Tax. All Parking Revenue totals, trends, comparisons, maps, and per-space metrics use that tax-inclusive value; the source Total remains available for reconciliation. Schema-v1 payloads are normalized from their stored Amount and Tax values when loaded, so they do not require workbook re-import. Revenue imports replace only the matching source/month combination and preserve other revenue months/sources. Parking Revenue analytics can filter by year, month, source, uploader (`importedBy`), day type, hour range, and revenue category. Estimated utilization is derived from paid parking minutes divided by known spaces × imported active days × selected hour window. Parking data contains license plates and is intended for Parking, admin, or internal workspace access; reads and writes are allowed for users with Parking workspace access so Parking staff can import workbooks and maintain thresholds/mappings.

`teams/{teamId}/parking/history` stores the revisioned manifest for privacy-minimized LocoMobi strategic evidence. The manifest records vendor and financial basis, coverage, reconciliation, aggregate pointer, and month-partition descriptors. Storage objects live under `teams/{teamId}/parking/history/revision-{revision}-{importId}/`: `aggregate.json` is the initial read model and `months/{YYYY-MM}.json` contains only normalized non-identifying activity rows for optional drill-down. The source workbook is not uploaded. LocoMobi amounts remain `source_reported_amount`, not tax-inclusive revenue, and are not silently combined with HotSpot/QR totals. Saves use upload-verify-commit-cleanup with an optimistic manifest revision; identical normalized content does not create a new revision. Existing Parking Firestore and Storage rules keep this path restricted to `workspaceParking` access or an audited support session.

The history aggregate may include `locationMonths`: compact per-month, domain, and meter totals with hourly counts for linked period/location analysis without downloading activity-row partitions. This field is optional for backward compatibility; older aggregates remain available for whole-archive review and need workbook re-import to enable cross-filtering. It contains no direct payment or plate identifiers.

`teams/{teamId}/parking/historyLocations` stores the separate reviewed strategy-to-location bridge: `schemaVersion: 1`, optimistic `revision`, `links`, `updatedAt`, `updatedBy`, and `updatedAtServer`. Each link contains `vendor: locomobi`, `domain`, `meterId`, the validated `sourceKey` (`JSON.stringify(['locomobi', domain, meterId])`), and `locationId` referencing an existing physical `revenueLocations` entry in `parking/default`. Duplicate source keys are rejected; removing a link leaves that meter unlinked. A missing bridge document reads as revision 0 with no links. Saves replace the reviewed link set transactionally against the expected revision; the UI retains links for meters outside the current archive. Non-spatial or missing registry entries do not become strategy map pins. This bridge uses the existing restricted Parking document access rules and does not alter the default settings, HotSpot/QR source references, coordinates, or capacity fields.

---

## Core Types

### RouteIdentity

String format: `{routeNumber}-{dayType}` (e.g., "400-Weekday", "12A-Saturday")

```typescript
type DayType = 'Weekday' | 'Saturday' | 'Sunday';
type RouteIdentity = `${string}-${DayType}`;
```

### Direction

```typescript
type Direction = 'North' | 'South';
```

---

## Team & Membership

### Team (`teams/{teamId}`)

#### Stored document shape

`TeamDocument` is a documentation-only name for the Firestore wire payload.
The document ID supplies the application model's `id` field.

```typescript
interface TeamDocument {
  name: string;
  createdAt: Timestamp;
  createdBy: string;        // userId
  inviteCode: string;       // For joining
  defaultMemberAccessLevel?: WorkspaceAccessLevel; // Access assigned to new invite joins.
  defaultMemberWorkspaceOverrides?: Partial<Record<string, boolean>>; // Optional default per-workspace allow/block overrides.
  dataSourceTeamIds?: {     // Optional source teams for partner workspace data.
    transitApp?: string;    // Source team for Transit App Data.
    performance?: string;   // Source team for STREETS dashboard/reporting data.
    fleetPlan?: string;     // Source team for read-only Fleet Plan evidence.
    masterSchedules?: string; // Source team for read-only published master schedules.
    strategicPlanWorkplan?: string; // Source team for the explicitly shared editable Strategic Plan work plan.
  };
  partnerTeam?: boolean;    // True for externally onboarded agency teams.
}
```

#### Application model

`utils/services/teamService.ts` converts `createdAt` to `Date` and attaches the
Firestore document ID when it builds the canonical model declared in
`utils/masterScheduleTypes.ts`:

```typescript
interface Team extends Omit<TeamDocument, 'createdAt'> {
  id: string;
  createdAt: Date;
}
```

### TeamMember (`teams/{teamId}/members/{userId}`)

#### Stored document shape

```typescript
type TeamRole = 'owner' | 'admin' | 'member';
type WorkspaceAccessLevel = 'none' | 'production' | 'planner' | 'external-planner' | 'transit-app-only' | 'parking' | 'admin' | 'internal';

interface TeamMemberDocument {
  userId: string;
  role: TeamRole;
  accessLevel?: WorkspaceAccessLevel; // Controls visible workspaces; missing values fall back by role.
  workspaceOverrides?: Partial<Record<string, boolean>>; // Optional per-workspace allow/block overrides.
  joinedAt: Timestamp;
  displayName: string;
  email: string;
  inviteCode?: string; // Retained on records created through an invite join.
}
```

The document ID is the member ID and must match `userId`; `id` is not stored in
the document. `utils/services/teamService.ts` attaches the document ID,
converts `joinedAt` to `Date`, normalizes access defaults, and returns the
application `TeamMember` declared in `utils/masterScheduleTypes.ts`.

`role` controls team permissions and writes. Team owners and admins can manage team settings, members, and roles. `accessLevel` controls which app workspaces are visible. Only the primary developer account (`schedulerAdmin` claim plus `mike.mcconnell@barrie.ca`, directly or through an edit session) can change `accessLevel`, `workspaceOverrides`, or a team's access package; Firestore rules refuse those writes from team owners/admins, and self-service team creation must start at `none` with no data sources. Use `none` for brand-new users or newly created teams that should see only Team Management until access is explicitly granted. Use `parking` for staff who should see only the Parking workspace by default. Use `external-planner` or `transit-app-only` for external agencies that should see only Transit App Data through the top-level Planning Data view. Existing members without `accessLevel` are treated as `internal` for owners/admins and `planner` for regular members.

`defaultMemberAccessLevel` and `defaultMemberWorkspaceOverrides` are the team's access package. They are assigned to members who join with the team's invite code or invite link, and `updateTeamWorkspaceAccess` writes them through to every existing member whose stored access matched the previous team default (compared by unlocked workspaces, not raw fields). Members whose access differs are exceptions: they keep their own `accessLevel`/`workspaceOverrides` and are not changed by team-wide updates. Member documents always carry materialized access because Firestore rules, Storage rules, and Cloud Functions read it directly.

Persisted `analyticsCouncilIntelligence` overrides from the retired Council Intelligence workspace are ignored when access data is read or rewritten. Other unknown override keys remain invalid.

Partner agency onboarding uses invite links in the form `?invite=CODE` or `#/join/CODE`. A signed-out user is prompted to sign in; after authentication, the app joins them to the matching team automatically. Invite lookup documents denormalize `defaultMemberAccessLevel` and optional `defaultMemberWorkspaceOverrides` so new members can receive the correct external profile before they are allowed to read the team document.

Scheduler administrators can read user-uploaded file metadata and matching `users/{userId}/files/` Storage objects across users for developer support. They cannot write or delete another user's user-scoped file records. New file records snapshot validated `teamIdAtUpload`, `teamNameAtUpload`, and uploader name/email so Team uploads remains accurate if membership changes; legacy records use a labelled current-profile fallback only when the matching team membership still exists.

`developerSupportSessions/{adminUid}` stores `teamId`, `mode` (`inspect` or `edit`), `reason`, `createdAt`, `updatedAt`, and `expiresAt`. Sessions default to 30 minutes and cannot exceed 60 minutes. Inspect permits team-scoped reads only; edit permits team-scoped reads/writes. `developerSupportAudit` records immutable start/stop events. Only the namespaced Firebase Auth claim `schedulerAdmin: true` can create these records or use All uploads. Edit sessions additionally require the primary developer email (`mike.mcconnell@barrie.ca`); when no reason is given, the callable records `Developer edit` or `Team inspection`.

---

## Draft Schedules

### DraftSchedule (`users/{userId}/draftSchedules/{draftId}`)

#### Stored document shape

```typescript
type DraftStatus = 'draft' | 'ready_for_review';

interface DraftBasedOnDocument {
  type: 'master' | 'gtfs' | 'generated' | 'legacy';
  id?: string;
  importedAt?: Timestamp;
  sourceVersion?: number;       // Master version copied; absent on legacy drafts
  sourceTeamId?: string;
  sourceLabel?: string;
  sourceUpdatedAt?: Timestamp;
}

interface DraftScheduleDocument {
  name: string;
  routeNumber: string;
  dayType: DayType;
  status: DraftStatus;
  storagePath?: string;
  basedOn?: DraftBasedOnDocument | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
}
```

The Firestore document does not store `id` or schedule `content`.
`utils/services/draftService.ts` attaches the document ID, converts stored
timestamps (including provenance timestamps) to `Date`, and loads the optional
`MasterScheduleContent` application field from the referenced Cloud Storage
object. The resulting application model is `DraftSchedule` in
`utils/schedule/scheduleTypes.ts`.

Named checkpoints store `name`, `storagePath`, `createdAt`, and `createdBy` under
`users/{userId}/draftSchedules/{draftId}/checkpoints/{checkpointId}`. Their full
`MasterScheduleContent` payload is immutable in Cloud Storage at the path above.

### PlatformConfig (`teams/{teamId}/platformConfig/default`)

```typescript
interface PlatformConfigDocument {
  hubs: HubConfig[];
  updatedAt: Timestamp;
  updatedBy: string;       // userId
  version: number;
}
```

Platform config is read by team members and should only be written by team owners/admins.

### PublicTimetableConfig (`teams/{teamId}/publicTimetable/default`)

#### Stored document shape

`PublicTimetableConfigWireDocument` is a documentation-only name for the
Firestore payload written by the config service.

```typescript
interface PublicTimetableConfigWireDocument {
  disclaimer: string;
  fareEffectiveDate: string;
  fareRows: Array<{
    label: string;
    adult: string;
    student: string;
    children: string;
    senior: string;
    family: string;
  }>;
  fareNote: string;
  legendItems: string[];
  promoTitle: string;
  promoText: string;
  contacts: string[];
  mapImageScalePercent: number; // front brochure map image scale, 50-150
  mapImageOffsetXPercent: number; // front brochure map horizontal offset, -40 to 40
  mapImageOffsetYPercent: number; // front brochure map vertical offset, -40 to 40
  updatedAt: Timestamp;
  updatedBy: string;       // userId
  version: number;
}
```

#### Application model

Despite its legacy `Document` suffix, the exported application type is the
deserialized service/UI model. The service converts the stored timestamp to an
ISO string:

```typescript
interface PublicTimetableConfigDocument
  extends Omit<PublicTimetableConfigWireDocument, 'updatedAt'> {
  updatedAt: string; // ISO timestamp
}
```

The authoritative application declaration and conversion live in
`utils/reports/publicTimetableConfigService.ts`.

Public timetable settings are readable by team members and should only be written by team owners/admins.

### RoutePlanner2Project (`teams/{teamId}/routePlanner2Projects/{projectId}`)

```typescript
interface RoutePlanner2ProjectMetadata {
  id: string;
  name: string;
  status: 'local-saved' | 'archived';
  selectedScenarioId: string;
  preferredScenarioId?: string;
  scenarioOrder: string[];
  scenarioCount: number;
  createdAt: string;              // ISO string
  updatedAt: string;              // ISO string, used for list ordering
  updatedBy: string;
  savedAt: Timestamp;
}
```

Normal Firestore writes use `local-saved` or `archived`. The broader application
type also includes `local-draft`, which means the project has unsaved changes
and belongs only in current UI state or the scoped IndexedDB recovery copy.
Saving a non-archived project normalizes it to `local-saved`. Readers tolerate
older Firestore roots that contain `local-draft`, but new writes do not emit it.

Each editable route concept is stored at `teams/{teamId}/routePlanner2Projects/{projectId}/scenarios/{scenarioId}` using the `RoutePlanner2Scenario` shape from `utils/route-planner-2/routePlanner2Types.ts`. GTFS-imported Barrie merged A/B routes may include optional `routeFamily` metadata so directions such as 2A and 2B display as one route family while remaining independently editable scenarios. Reads and writes require `analyticsRoutePlanner2` workspace access; scoped developer-support sessions use the separate audited support boundary defined in `firestore.rules`.

Accepted and rejected Mapbox runtime decisions are stored at `teams/{teamId}/routePlanner2Projects/{projectId}/scenarios/{scenarioId}/runtimeSnapshots/{snapshotId}`. Each document uses `RoutePlanner2RuntimeSnapshot`, including provider/profile provenance, calculation and decision timestamps, previous/candidate totals, path fingerprint, and the candidate segment estimates. Persistence retains at most the newest 12 snapshots per scenario; scenarios store only the current acceptance metadata and lock flag.

### Route Concept stored root (`teams/{teamId}/routeConceptPlannerProjects/{projectId}`)

```typescript
interface StoredRouteConceptProjectRoot {
  id: string;
  teamId: string;
  name: string;
  schemaVersion: number;
  revision: number;
  status: 'local-saved' | 'archived';
  selectedAlternativeId: string;
  preferredAlternativeId?: string;
  alternativeOrder: string[];
  alternativeCount: number;
  createdAt: Timestamp;
  createdBy: string;
  updatedAt: Timestamp;
  updatedBy: string;
}
```

The application model is `RouteConceptProject` in `utils/route-concept-planner/routeConceptPlannerTypes.ts`; it exposes ISO-string dates and embeds the loaded alternatives. Complete alternatives are stored under `alternatives/{alternativeId}` and their direction/loop patterns under `patterns/{patternId}`. Saved inputs are authoritative; feasibility is derived after load. Firestore transactions compare the expected revision and commit the root, nested documents, and deletions atomically. Stale saves fail without overwriting the team version. Access requires team membership plus the `analyticsRouteConceptPlanner` workspace permission. Route Concept Planner has no Cloud Storage path and never shares Route Planner 2/Camp documents.

### FleetPlanMetadata (`teams/{teamId}/fleetPlan/default`)

```typescript
interface FleetPlanDocumentMetadata {
  currentVersion: number;
  totalRows: number;
  sheetCount: number;
  templateVersion: string;
  sourceFileName: string;
  importedAt: string;      // ISO timestamp
  importedBy: string;      // userId
  updatedAt: string;       // ISO timestamp
  updatedBy: string;       // userId
  storagePath: string;     // Cloud Storage JSON payload
}
```

The full editable workbook content is stored in Cloud Storage as normalized JSON rather than raw Excel bytes. The active pointer lives at `teams/{teamId}/fleetPlan/default`; each save increments `currentVersion`, writes `fleetPlan/default/versions/{versionNumber}`, and preserves that version's JSON object in Storage. Same-team active-plan reads require either `analyticsFleetPlan` or `analyticsStrategicPlan`; version-history reads require `analyticsFleetPlan`. Writes are restricted to team owners/admins. Saves use the loaded `currentVersion` for conflict detection so users do not silently overwrite newer edits. Stored JSON still preserves source sheet keys for compatibility with the imported template, while the user-facing grid and Excel export are combined into one Fleet Plan sheet with a Bus Type column. The Strategic Plan derives its read-only 2027–2032 presentation in memory from this same payload and persists nothing.

### ResidentialGrowthMetadata (`teams/{teamId}/residentialGrowth/default`)

```typescript
interface ResidentialGrowthMetadata {
  activeImportId: string;
  period: string;                 // YYYY-MM
  importedAt: Timestamp;
  importedBy: string;
  storagePath: string;            // teams/{teamId}/residentialGrowth/{importId}.json
  pdfStoragePath?: string;        // teams/{teamId}/residentialGrowth/{importId}.pdf
  issuedFileName?: string | null;
  occupiedFileName?: string | null;
  issuedRecords: number;
  issuedUnits: number;
  occupiedRecords: number;
  occupiedUnits: number;
  issuedGeocoded: number;
  occupiedGeocoded: number;
  reviewCount: number;
}
```

The full monthly Residential Growth dataset is stored as JSON in Cloud Storage. Issuance Listing rows are treated as issued/planned units; Certificate of Occupancy rows are treated as occupied/completed units. Occupancy report rows count as one completed unit in v1 because the source report has no unit-count field.

Automation uses `ingestResidentialGrowthReport` with the same API-key pattern as STREETS ingest. Monthly files are accepted one at a time and held under `teams/{teamId}/residentialGrowth/pending/{period}/...` until both the issued and occupied reports are available; then the function writes the combined dataset and a PDF report.

Fleet Plan saves are validation-gated. Blocking issues include missing/duplicate unit numbers, invalid model years, missing lifecycle start markers, multiple retirement markers, and timeline activity or purchase/growth markers after retirement. Missing retirement markers are warnings only for buses already in service; future purchase/growth rows are allowed to plan future purchasing without a retirement year. The Fleet Plan resolver suggests setting missing retirement warnings to 13 years after the first in-service year. Non-standard timeline notes and unusual year ranges are also warnings.

---

## On-Demand Saved Schedules

### SavedSchedule (`users/{userId}/schedules/{scheduleId}`)

Transit On Demand workspace drafts are stored separately from fixed-route draft schedules.

```typescript
interface SavedSchedule {
  name: string;
  status: 'draft' | 'published' | 'archived';
  slotGranularityMinutes?: 5 | 15;
  shiftData: Shift[];
  masterScheduleData: Requirement[];
  schedulesData?: Record<string, Requirement[]>;
  optimizationSettings?: {
    maxFleetVehicles?: number;
    shiftCountCaps?: DayTypeShiftCountCaps;
    targetCoveragePercent?: number;
    breakDurationMinutes?: number;
    northChangeoffMinutes?: number;  // one-way garage travel, applied only at internal North shift handoffs
    southChangeoffMinutes?: number;  // one-way garage travel, applied only at internal South shift handoffs
    shiftCountCapMode?: 'hard' | 'guide';
    minorGapTolerance?: 'none' | 'rare';
    breakProtection?: 'strict' | 'balanced';
    costPriority?: 'service' | 'balanced' | 'efficiency';
  };
}
```

`slotGranularityMinutes` identifies the slot grid used by `shiftData`, `masterScheduleData`, and `schedulesData`. New TOD saves use 5-minute slots. Legacy records without this field are treated as 15-minute schedules when they have 96 daily requirement slots and are expanded to the active 5-minute grid on load.

`shiftData` entries may include optional `handoffFromShiftId` and `handoffToShiftId` fields so TOD drafts can persist explicit driver-to-driver handoff links alongside the core shift timing fields. These links are intended to be reciprocal same-day North/South service-shift references; invalid or one-way links are treated as handoff issues during validation.

RideCo/MVT import reports are review-time UI state, not saved schedule schema. Uploaded Master and RideCo files can be stored through the existing `users/{userId}/files/{fileId}` file-manager path; saved schedules persist only the normalized requirements, shifts, and optimization settings.

---

## Master Schedules (Published)

### MasterScheduleEntry (`teams/{teamId}/masterSchedules/{routeIdentity}`)

```typescript
interface MasterScheduleEntry {
  id: string;                    // RouteIdentity: "400-Weekday"
  routeNumber: string;
  dayType: DayType;
  cycleMode?: 'Strict' | 'Floating';

  // Version tracking
  currentVersion: number;
  storagePath: string;           // Cloud Storage path to JSON

  // Stats
  tripCount: number;
  northStopCount: number;
  southStopCount: number;

  // Audit
  updatedAt: Timestamp;
  updatedBy: string;
  uploaderName: string;
  source: UploadSource;

  // Publishing metadata
  publishedAt?: Timestamp;
  publishedBy?: string;
  publishedFromDraft?: string;   // Draft ID if published from draft
  publishNote?: string;          // Sanitized planner note for the current version

  // Operational
  effectiveDate?: string;
  notes?: string;
}
```

### MasterScheduleVersion (`teams/{teamId}/masterSchedules/{routeIdentity}/versions/{versionId}`)

```typescript
interface MasterScheduleVersion {
  id: string;                    // Version number as string
  versionNumber: number;
  storagePath: string;
  createdAt: Timestamp;
  createdBy: string;
  uploaderName: string;
  source: UploadSource;
  tripCount: number;
  publishNote?: string;          // Immutable note captured for this version
}
```

### MasterScheduleContent (Cloud Storage JSON)

```typescript
interface MasterScheduleContent {
  northTable: MasterRouteTable;
  southTable: MasterRouteTable;
  metadata: {
    routeNumber: string;
    dayType: DayType;
    uploadedAt: string;
    cycleMode?: 'Strict' | 'Floating';
    effectiveDate?: string;
    notes?: string;
  };
}
```

## Operations Planning

Canonical domain types live in `utils/run-cutting/types.ts`; persistence wire
types live in `utils/services/operationsPlanningService.ts`.

The external exchange supports numeric schema version `1` (whole-trip work)
and `2` (source-backed interior relief) plus a discriminating
`kind`: `operations-planning-input` for app exports and
`operations-planning-proposal` for Codex imports. `PlanningSourceManifest`
binds every route/day type to a source team, master version, Storage path,
content fingerprint, block-membership fingerprint, and pin time. Version 2
retains source trips and vehicle-block membership, adds `PlanningTrip.stopEvents`
with stable event IDs, source-column names, arrival/departure minutes and arrival
provenance, and adds optional `RunPiece.startEventId` / `endEventId` references.
Those references bound the first/last source trip covered by a piece. Internal
projection units are calculation details, not replacement Master trips or
external source identities. Input and proposal schema versions must match;
version 1 remains readable without inventing interior events.

`OperationsPlanningRevisionPayload` uses kind
`operations-planning-scenario-revision` and contains the full source manifest,
normalized `RuleProfile`, `OperationsMatrix`, current app-recomputed
`ProposalAssessment`, validation summary, and save audit fields. Weekly rosters
use anonymous crew numbers and day/run references only.

---

## Schedule Data Structures

### MasterRouteTable

Complete route schedule for one direction.

```typescript
interface MasterRouteTable {
  routeName: string;
  stops: string[];                    // Ordered stop names
  stopIds: Record<string, string>;    // stopName → stopId
  trips: MasterTrip[];
}
```

### MasterTrip

Individual transit trip with timing and block info. The canonical application model is `MasterTrip` in `utils/parsers/masterScheduleParser.ts`; this excerpt highlights the storage-sensitive fields and is not exhaustive.

```typescript
interface MasterTrip {
  id: string;
  lineageId?: string;
  blockId: string;
  direction: 'North' | 'South';
  tripNumber: number;
  rowId: number;

  // Timing (minutes from midnight)
  startTime: number;
  endTime: number;
  travelTime: number;
  recoveryTime: number;
  cycleTime: number;

  // Stop times
  stops: Record<string, string>;           // stopName → formatted departure time
  stopMinutes?: Record<string, number>;    // stopName → service-day minutes; may exceed 1440
  arrivalTimes?: Record<string, string>;   // stopName → formatted arrival time
  recoveryTimes?: Record<string, number>;  // stopName → recovery minutes

  // Block position
  startStopIndex?: number;
  endStopIndex?: number;
  isBlockStart?: boolean;
  isBlockEnd?: boolean;

  // Connections
  externalConnections?: ExternalConnection[];

  // Analysis
  assignedBand?: string;
}
```

### RoundTripTable

Full route with paired north/south trips (for display).

```typescript
interface RoundTripTable {
  routeName: string;
  northStops: string[];
  southStops: string[];
  northStopIds: Record<string, string>;
  southStopIds: Record<string, string>;
  rows: RoundTripRow[];
  terminusStop: string | null;
}

interface RoundTripRow {
  blockId: string;
  trips: MasterTrip[];           // Ordered trips in this block cycle
  northStops: string[];
  southStops: string[];
  totalTravelTime: number;
  totalRecoveryTime: number;
  totalCycleTime: number;
  pairIndex: number;
}
```

---

## Block Assignment

### Block

Chain of trips operated by one bus.

```typescript
interface Block {
  blockId: string;
  trips: BlockedTrip[];
  startTime: number;
  endTime: number;
  totalTravelTime: number;
  totalRecoveryTime: number;
}

interface BlockedTrip extends Omit<ParsedTrip, 'direction'> {
  blockId: string;
  tripNumber: number;
  direction: Direction | 'Loop' | string;
  firstStopName: string;
  lastStopName: string;
  routeName: string;
}
```

### BlockAssignmentResult

```typescript
interface BlockAssignmentResult {
  blocks: Block[];
  unassignedTrips: BlockedTrip[];
  stats: {
    totalTrips: number;
    assignedTrips: number;
    blockCount: number;
    avgTripsPerBlock: number;
  };
}
```

---

## Connections

### ConnectionTarget (`teams/{teamId}/connectionLibrary/default.targets[]`)

GO Train, college bell, or route-to-route target. Canonical application types live in `utils/connections/connectionTypes.ts`. Embedded target `createdAt`/`updatedAt` values are ISO strings. The connection-library document's `updatedAt` and a route config's `lastOptimized` are stored as Firestore timestamps and deserialized to ISO strings by the service.

```typescript
type ConnectionType = 'meet_departing' | 'feed_arriving';
type ConnectionTargetType = 'manual' | 'route';
type ConnectionEventType = 'departure' | 'arrival';

interface ConnectionTarget {
  id: string;
  name: string;
  type: ConnectionTargetType;

  // For manual targets (GO Train, college bells)
  location?: string;
  times?: ConnectionTime[];

  // Stop identity is required; route-based targets may also reference a master schedule
  routeIdentity?: string;
  stopCode: string;
  stopCodes?: string[];
  autoPopulateStops?: boolean;
  stopName?: string;
  direction?: 'North' | 'South';
  sourceScheduleUpdatedAt?: string;

  // Display
  color?: string;
  icon?: 'train' | 'clock' | 'bus';
  defaultEventType?: ConnectionEventType;

  createdAt: string;
  updatedAt: string;
}

interface ConnectionTime {
  id: string;
  time: number;              // Minutes from midnight
  label?: string;
  eventType?: ConnectionEventType;
  daysActive: DayType[];
  enabled: boolean;
}
```

### RouteConnectionConfig (`teams/{teamId}/routeConnectionConfigs/{routeIdentity}`)

```typescript
type OptimizationMode = 'shift' | 'individual' | 'hybrid';

interface RouteConnectionConfig {
  routeIdentity: string;
  connections: RouteConnection[];
  lastOptimized?: string;
  optimizationMode?: OptimizationMode;
}

interface RouteConnection {
  id: string;
  targetId: string;
  connectionType: ConnectionType;
  bufferMinutes: number;
  stopCode: string;
  stopName?: string;
  priority: number;
  enabled: boolean;
  timeFilterStart?: number;
  timeFilterEnd?: number;
}
```

### ExternalConnection (on MasterTrip)

```typescript
interface ExternalConnection {
  targetId: string;
  targetName: string;
  connectionType: ConnectionType;
  targetTime: number;
  tripArrivalTime: number;
  gapMinutes: number;
  meetsConnection: boolean;
  stopCode: string;
  stopName?: string;
}
```

---

## GTFS Import

### GTFSRouteOption

User-selectable route during import. Canonical GTFS types live in `utils/gtfs/gtfsTypes.ts`.

```typescript
interface GTFSRouteOption {
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  dayType: DayType;
  serviceId: string;
  tripCount: number;
  direction?: Direction | null;
  color?: string;

  // For merged A/B routes
  isMergedRoute?: boolean;
  northRouteId?: string;
  northServiceId?: string;
  northTripCount?: number;
  southRouteId?: string;
  southServiceId?: string;
  southTripCount?: number;
  displayName?: string;
}
```

### ProcessedGTFSTrip

```typescript
interface ProcessedGTFSTrip {
  tripId: string;
  routeId: string;
  serviceId: string;
  blockId: string | null;
  direction: Direction | 'Loop' | null;
  headsign: string | null;
  shapeId: string | null;
  stopTimes: Array<{
    stopId: string;
    stopName: string;
    arrivalTime: string;
    departureTime: string;
    arrivalMinutes: number;
    departureMinutes: number;
    sequence: number;
    isTimepoint: boolean;
  }>;
  startTime: number;
  endTime: number;
  travelTime: number;
}
```

### GTFSImportConfig (runtime configuration)

`GTFSImportConfig` is currently passed through the import component/service and is not persisted by a Firestore configuration service. Do not assume a team document contains these fields without first adding an explicit persistence contract.

```typescript
interface GTFSImportConfig {
  feedUrl: string;
  lastFetched?: string;
  lastFetchedBy?: string;
  cachedRoutes?: GTFSRouteOption[];
  directionMapping?: Record<string, {
    0: Direction | 'Loop';
    1: Direction | 'Loop';
  }>;
}
```

---

## New Schedule Projects

### NewScheduleProject (`users/{userId}/newScheduleProjects/{projectId}`)

Wizard state for creating schedules from runtime data. The application model is defined in `utils/services/newScheduleProjectService.ts`; Firestore stores listing metadata while large analysis, schedule, and raw-data payloads are stored at the referenced Cloud Storage path.

```typescript
interface NewScheduleProject {
  id: string;
  name: string;
  dayType: DayType;
  importMode?: 'csv' | 'gtfs' | 'performance';
  autofillFromMaster?: boolean;
  performanceConfig?: {
    routeId: string;
    dateRange: { start: string; end: string } | null;
  };
  routeNumber?: string;
  wizardStep?: 1 | 2 | 3 | 4 | 5;

  // Runtime review and trust contract (Step 2)
  analysis?: TripBucketAnalysis[];
  bands?: TimeBand[];
  approvedRuntimeContract?: ApprovedRuntimeContract; // schemaVersion 2 only
  approvedRuntimeModel?: ApprovedRuntimeModel;

  // User configuration (Step 3)
  config?: ScheduleConfig;

  // Generated output (Step 4)
  generatedSchedules?: MasterRouteTable[];
  originalGeneratedSchedules?: MasterRouteTable[];
  generatedScheduleInputFingerprint?: string;
  parsedData?: RuntimeData[];      // Raw data for regeneration

  isGenerated: boolean;

  // Guided scheduling (one project per day type of a schedule set)
  scheduleSetId?: string;          // Firestore; project id is `${scheduleSetId}_${dayType}`
  guidedSet?: {                    // Firestore; same on every day type of the set
    selection: { routeId: string | null; dayTypes: DayType[]; dateRange: { start: string; end: string } | null; timeFrameSet: boolean };
    skippedDayTypes: { dayType: DayType; reason: string }[];
  };
  guidedDay?: GuidedDaySnapshot;   // Storage only; see components/GuidedSchedule/persistence/guidedSetTypes.ts

  storagePath?: string;
  projectRevision: number; // incremented by every committed save/reset
  runtimeTrustSchemaVersion?: 2;
  runtimeTrustMigrationVersion?: 2;

  createdAt: Date;
  updatedAt: Date;
}
```

The schema v2 contract separates visible `reviewBuckets` from trusted `approvedBuckets`. Its optional `plannerOverrides` snapshot reconstructs independent North-start and South-start bucket exclusions after resume. Normal v2 saves write `runtimeTrustSchemaVersion: 2` and `runtimeTrustMigrationVersion: 2`, but readers still validate the contract itself; a marker alone never makes old Storage content trusted. Save payloads retain any completed Step 3 configuration and Step 4 schedules already loaded in memory even when the current screen is temporarily gated at Step 2. `generatedScheduleInputFingerprint` is required for restored output to reopen Steps 4 or 5; older or drifted output remains saved but is routed to Step 3 for regeneration. Old analysis, bands, approvals, parsed runtime results, and generated schedule artifacts can be cleared by `functions/scripts/migrate-new-schedule-runtime-v2.mjs`. The script is dry-run by default, requires matching `--project` and `--confirm-project` values for `--apply`, uses update-time checks, and keeps a 30-day backup under `migration-backups/new-schedule-runtime-v2/` before replacing an active Storage object. `cleanupNewScheduleRuntimeMigrationBackups` runs daily and deletes only expired objects under that exact migration prefix. Project identity, performance selection, and planner configuration are preserved. The app uses the same upload-verify-commit-cleanup order when it durably resets a legacy project on load.

Guided scheduling projects (`scheduleSetId` set) store the guided workspace state for one day type. `parsedData`, `analysis`, `bands`, `approvedRuntimeContract`, `config`, and the generated-schedule fields keep their usual meaning (`wizardStep` is the guided step). `guidedDay` (version 1) adds the prepared review inputs (display runtimes, canonical stops and columns, stop-order health, diagnostics), the cycle exclusions for both orientations, the optimizer reset snapshot, and the package draft id. Reference links that cannot survive JSON are stored as flags (`lastOptimizedIsCurrent`, `draftSourceIsCurrent`). The guided workspace saves with `expectedRevision` and never trusts a saved published mark: it re-reads Master on resume. The legacy project list hides guided projects.

### TimeBand

```typescript
interface TimeBand {
  id: string;           // A, B, C, D, E
  label: string;
  min: number;
  max: number;
  avg: number;
  color: string;
  count: number;
}
```

---

## Route Configuration

### CycleRouteConfig

Unified route model (linear or loop).

```typescript
interface RouteSegment {
  name: string;          // Usually North, South, Clockwise, or Counter-clockwise
  variant: string;       // e.g., "12A", "400"
  terminus?: string;
}

interface CycleRouteConfig {
  segments: RouteSegment[];        // 1 for loop, 2 for bidirectional
  suffixIsDirection?: boolean;     // A/B = direction vs variant
}

// Master config
const ROUTE_DIRECTIONS: Record<string, CycleRouteConfig>;
```

---

## Platform Analysis

### HubConfig

```typescript
interface PlatformAssignment {
  platformId: string;
  routes: string[];
  capacity?: number;
}

interface HubConfig {
  name: string;
  stopCodes: string[];
  stopNamePatterns: string[];
  platforms: PlatformAssignment[];
}

// Preconfigured hubs
const HUBS: HubConfig[];
// Park Place, Barrie South GO, Allandale, Downtown, Georgian College
```

### PlatformAnalysis

```typescript
interface DwellEvent {
  eventUid: string;
  tripId: string;
  route: string;
  direction: 'North' | 'South';
  arrivalMin: number;
  departureMin: number;
  blockId: string;
  gtfsBlockId?: string;
  stopName: string;
  stopId?: string;
}

interface ConflictWindow {
  startMin: number;
  endMin: number;
  busCount: number;
  events: DwellEvent[];
}

interface PlatformAnalysis {
  platformId: string;
  routes: string[];
  capacity: number;
  events: DwellEvent[];
  peakCount: number;
  peakWindows: ConflictWindow[];
  totalVisits: number;
  hasConflict: boolean;
  conflictWindows: ConflictWindow[];
}
```

---

### Specialized Transit saved source files

Specialized Transit cloud metadata and aggregate objects are team-readable and owner/admin-writable, with audited support-session exceptions; authentication alone grants no cross-team access. `teams/{teamId}/specializedTransitData/history` holds the Ridership & Hours workbook import, with the same read and write access: `schemaVersion` (1), `months` (`YYYY-MM` to `ridership`, `liveHours`, `totalHours`, `deadheadHours` and `serviceHours`, each a number or null), `checks` (source values a manager should confirm), `sourceFileName`, `updatedAt` and `updatedBy`. It contains no rider-level data, and each import replaces the whole document. On the localhost development server it is stored in browser `localStorage` instead. `utils/specialized-transit/locationMerges.ts` consolidates RVH campus aliases under `st-rvh-campus` and resolves unique saved aliases on import. All affected activity bucket IDs are remapped and counts summed; monthly trip totals remain unchanged. This is compatible with schema v1 and consolidates existing aggregates on display, persisting on the next normal save.

IndexedDB database `scheduler4-specialized-transit-local` version 2 adds object store `reportFiles`, keyed by `[teamId, userId]`. An explicitly saved source pair contains `monthly` and `common` entries with `name`, `type`, `lastModified`, and `bytes` (ArrayBuffer). Saving replaces that account/team's current pair; removing it leaves aggregate history untouched. These optional browser-local raw PDFs are separate from the privacy-minimized aggregate schema above and are never uploaded to Firebase. The version upgrade preserves existing `datasets` records.

## Key Patterns

### 1. Large Data in Cloud Storage

Firestore documents store metadata; actual schedule content lives in Cloud Storage as JSON:

```typescript
// Firestore: metadata only
{ id: "400-Weekday", tripCount: 42, storagePath: "teams/abc/..." }

// Cloud Storage: full content
{ northTable: {...}, southTable: {...}, metadata: {...} }
```

### 2. Fixed-route and Master Schedule Excel Time Values

For fixed-route and Master Schedule imports, Excel stores times as fractions of
24 hours and values `>= 1.0` are post-midnight service values:

```typescript
// Same day (before midnight)
0.25    → 6:00 AM
0.75    → 6:00 PM

// Next day (after midnight)
1.02083 → 12:30 AM (next day)
1.25    → 6:00 AM (next day)
```

This is not a universal workbook rule. Domain-specific importers may
deliberately normalize time-of-day values within 24 hours or infer overnight
order from surrounding shift data. Follow the relevant parser contract and
tests rather than reusing this fixed-route rule automatically.

### 3. Block Chaining

Trips link by matching terminus times:

```typescript
// Trip N ends at Downtown 6:32 AM
// Trip N+1 starts at Downtown 6:40 AM
// Gap = 8 minutes = recovery time
// These trips chain into same block
```

### 4. Merged A/B Routes

Routes like 2A+2B share a downtown terminus:

```typescript
// 2A: Park Place → Downtown (North)
// 2B: Downtown → Park Place (South)
// Shared terminus: Downtown
// Recovery calculated at BOTH terminuses
```

---

## Type Locations

| Type | File |
|------|------|
| Team, TeamMember, MasterScheduleEntry | `utils/masterScheduleTypes.ts` |
| DraftSchedule, PublishedSchedule, SystemDraft | `utils/schedule/scheduleTypes.ts` |
| MasterTrip, RoundTripTable | `utils/parsers/masterScheduleParser.ts` |
| Block, BlockedTrip | `utils/blocks/blockAssignment.ts` |
| ConnectionTarget, RouteConnection | `utils/connections/connectionTypes.ts` |
| GTFS* types | `utils/gtfs/gtfsTypes.ts` |
| CycleRouteConfig | `utils/config/routeDirectionConfig.ts` |
| TimeBand | `utils/ai/runtimeAnalysis.ts` |
| RuntimeData | `components/NewSchedule/utils/csvParser.ts` |
| HubConfig | `utils/platform/platformConfig.ts` |
| DwellEvent, ConflictWindow, PlatformAnalysis, HubAnalysis | `utils/platform/types.ts` (re-exported by `utils/platform/platformAnalysis.ts`) |
| Shift, Requirement, TOD day/zone types | `utils/demandTypes.ts` |
| RideCo/MVT parser result and import report types | `utils/parsers/csvParsers.ts` |
| Parking import, revenue import, settings, summaries, and flags | `utils/parking/parkingTypes.ts` |
| Parking LocoMobi history, aggregates, and manifest | `utils/parking/parkingLocoMobiTypes.ts`, `utils/parking/parkingStrategyHistoryService.ts` |
| Parking strategy area model and reviewed location links | `utils/parking/parkingStrategyModel.ts`, `utils/parking/parkingStrategyLocationService.ts` |
