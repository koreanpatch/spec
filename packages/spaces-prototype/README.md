# spaces-prototype

Scratch prototype for [issue #3](https://github.com/koreanpatch/spec/issues/3): a learner's morpheme encounters as batched records in an atproto personal space ([proposal 0016](https://github.com/bluesky-social/proposals/tree/main/0016-permissioned-data)). Everything runs on localhost against `@atproto/pds` 0.6.6 with a throwaway account. Nothing here is published or used by other packages.

**Result: the design works.** `applyWrites` batching stays well under the rate limit, and a `read_self` OAuth session can sync with `listRepoOps` and `getRepo` without a space credential.

## Run

Needs Node 24 or later, which `@atproto/dev-env` requires. On older versions the acceptance checks are skipped with a warning. CI uses Node 24.

```sh
pnpm install
cd packages/spaces-prototype
pnpm test        # one test per acceptance check, plus record and batching tests
pnpm roundtrip   # the same flow, printing the measurements
pnpm probe       # reproduces the PDS behaviors under "Surprises"
```

| Acceptance check | Test (`test/roundtrip.test.ts`) |
|---|---|
| 10,000 encounters round-trip identically | `all 10,000 encounters round-trip with identical content` |
| ≤ 200 rate-limit points | `uses at most 200 rate-limit points` |
| Client without the space scope is refused | `refuses an OAuth client without the studyLog space scope` |
| Incremental and full sync give the same digest | `reaches the same digest by incremental and full sync` |
| Zero records after `clearRecords` | `holds zero records after clearRecords` |

OAuth is not mocked: each client does PAR, DPoP, sign-in and consent against the local PDS (`src/network.ts`).

## Layout

- `lexicons/`: `tools.spec.space.studyLog`, `tools.spec.log.encounterBatch`, `tools.spec.log.session`
- `src/records.ts`: synthetic data (5 sessions, each 10 batches of 200 encounters) and `applyWrites` planning
- `src/reader.ts`: the stand-in for spec-server, with a running LtHash and a fallback to `getRepo`
- `src/roundtrip.ts`: the end-to-end flow

## Measured

Node 26.5, i3-12100T, PDS and reader on localhost, 2026-12-08. Timings are the range over a few runs and exclude real network latency.

| | |
|---|---|
| Records written | 55 (50 batches, 5 sessions) |
| `applyWrites` calls | 4 |
| Rate-limit points for the writes | **165** of 5,000/hour |
| `clearRecords` | 1 point |
| JSON bytes per encounter (batch record values) | 306 |
| STAR archive bytes per encounter | 259 (2,594,778 bytes in all) |
| Total `applyWrites` request bytes | 3,066,487 |
| Write time, all 4 calls | 250–280 ms |
| Incremental sync, first 27 records (no `since`) | 60–85 ms |
| Incremental sync, next 28 records (`since`) | 50–60 ms |
| Full sync (`getRepo`) | 60–105 ms |
| Sync after `clearRecords` | about 12 ms |

The synthetic `eventId` is 64 hex characters, about a quarter of each encounter. One encounter in ten has three candidate analyses. Real data will differ with how often eojeols are ambiguous.

## Surprises and spec gaps

1. **Refused writes still spend the learner's points.** An `applyWrites` rejected with `403 ScopeMissingError` is charged to the account's `space-write` buckets. In the round trip the counter reads 172 after `clearRecords`: 165 for the writes, 3 each for the two refused calls, and 1 for the clear. So any OAuth app the learner has signed in to, with no access to this space, can use up their space write budget.
2. **The request size limit binds before the write count.** `applyWrites` allows 200 writes but only a 1,000,000 byte body (`413 PayloadTooLargeError`). At 200 encounters (about 61 KB) per record, a call holds about 15 records.
3. **Records cannot hold floats.** The PDS rejects `0.5` with `Invalid number`. `tools.spec.event.encounter_defs#candidateAnalysisRef.freq` is therefore an integer scaled by 10,000 ([issue #5](https://github.com/koreanpatch/spec/issues/5)). This prototype declares its own `freq` as an integer and writes synthetic values, unscaled.
4. **The PDS does not validate these records.** Writes report `validationStatus: "unknown"`, and `validate: true` fails with `Unknown lexicon type`, even with the lexicons published. The reader must validate what it reads. Here only the writer's records are checked, in `test/records.test.ts`.
5. **`clearRecords` leaves no trace in the oplog.** `listRepoOps(since)` returns no ops and the empty-repo commit. Only the digest comparison shows the data is gone, so a reader that applies ops without comparing digests would keep everything.
6. **Reads with the learner's own OAuth session carry no commit MAC** unless requested. This reader does not request one and trusts the connection to the PDS.
7. **`listRepoOps` pages by operation count (max 1,000), not by bytes,** and inlines values. With large batch records a page could be tens of megabytes. This follows from the lexicon and handler; it was not load tested.

## Open questions

- bibim removed `Analysis.freq` in bundle v19. What should a producer write in the required `freq` now?
- Who deduplicates `eventId` across apps? Nothing in the space does.
- `read_self` covers only the learner's own repo on their own PDS, so spec-server needs a live OAuth session per learner. Is that acceptable for background processing, given session lifetimes for the client type it will use?
- The space type declaration must be resolvable for a bare `space:tools.spec.space.studyLog` grant to include its collections. Publishing it needs a `_lexicon` DNS record for `space.spec.tools`.

## Repository side effects

The root `package.json` now allows `better-sqlite3` to run its build script. `pnpm-lock.yaml` is regenerated: the checked-in one was already stale (`pnpm install --frozen-lockfile` fails on `at/lexicons` over `spec-sdk`'s `vitest`).
