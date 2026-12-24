import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { createLearner, oauthAgent, startNetwork } from './network.js'
import { BATCH, SKEY, SPACE_TYPE, type StudyWrite, buildStudyLog, planApplyWrites } from './records.js'
import { StudyLogReader, type SyncResult } from './reader.js'

type Refusal = { status: number; error: string }

const refusal = async (call: () => Promise<unknown>): Promise<Refusal> => {
  try {
    await call()
    return { status: 200, error: '' }
  } catch (err) {
    const { status, error } = err as Refusal
    if (!status) throw err
    return { status, error }
  }
}

const check = (reader: StudyLogReader, written: StudyWrite[]) => {
  let encounters = 0
  let contentMatches = reader.records.size === written.length
  for (const w of written) {
    const got = reader.records.get(`${w.collection}/${w.rkey}`)?.value
    // Round-trip through JSON to compare data rather than prototypes.
    contentMatches &&= !!got && isDeepStrictEqual(JSON.parse(JSON.stringify(got)), w.value)
    if (w.collection === BATCH) encounters += (got as { encounters?: unknown[] })?.encounters?.length ?? 0
  }
  return { encounters, contentMatches }
}

export async function runRoundTrip(log: (line: string) => void = () => {}) {
  await using network = await startNetwork()
  const { did, handle } = await createLearner(network)
  const space = `at:space/${did}/${SPACE_TYPE}/${SKEY}`
  const login = (scope: string) => oauthAgent(network, handle, did, `atproto ${scope}`.trim())

  const writer = await login(`space:${SPACE_TYPE}?manage=create&action=create&action=delete`)
  const reader = await login(`space:${SPACE_TYPE}?action=read_self`)
  // Broad public-repo access, but nothing for this space type.
  const outsider = await login('repo:*')

  await writer.com.atproto.space.createSpace({
    spaceType: SPACE_TYPE,
    skey: SKEY,
    policy: { $type: 'com.atproto.personalspace.policy' },
  })

  const written = buildStudyLog()
  const copy = new StudyLogReader(reader, space, did)

  let pointsUsed = 0
  let policy = ''
  let requestBytes = 0
  let calls = 0
  let writeMs = 0
  const apply = async (writes: StudyWrite[]) => {
    for (const batch of planApplyWrites(writes)) {
      const body = { space, repo: did, writes: batch }
      const started = performance.now()
      const res = await writer.com.atproto.space.applyWrites(body)
      writeMs += performance.now() - started
      policy = res.headers['ratelimit-policy']!
      pointsUsed = Number(res.headers['ratelimit-limit']) - Number(res.headers['ratelimit-remaining'])
      requestBytes += Buffer.byteLength(JSON.stringify(body))
      calls++
    }
  }

  // Two halves with a sync between, so the second sync really uses `since`.
  const half = written.length / 2
  await apply(written.slice(0, half))
  const first = await copy.sync()
  await apply(written.slice(half))
  const second = await copy.sync()
  const incremental = { ...second, ...check(copy, written), firstHalfMs: first.ms, firstHalfMode: first.mode }
  log(`incremental sync: ${JSON.stringify(incremental)}`)

  const full = { ...(await copy.fullSync()), ...check(copy, written) }
  log(`full sync: ${JSON.stringify(full)}`)

  const params = { space, repo: did }
  const unscoped = {
    listRepoOps: await refusal(() => outsider.com.atproto.space.listRepoOps(params)),
    getRepo: await refusal(() => outsider.com.atproto.space.getRepo(params)),
    listRecords: await refusal(() => outsider.com.atproto.space.listRecords(params)),
    applyWrites: await refusal(() => outsider.com.atproto.space.applyWrites({ ...params, writes: [written[0]!] })),
  }
  const readerDenied = {
    applyWrites: await refusal(() => reader.com.atproto.space.applyWrites({ ...params, writes: [written[0]!] })),
    getDelegationToken: await refusal(() => reader.com.atproto.space.getDelegationToken({ space })),
  }
  log(`refusals: ${JSON.stringify({ unscoped, readerDenied })}`)

  const cleared = await writer.com.atproto.space.clearRecords(params)
  const pointsAfterClear =
    Number(cleared.headers['ratelimit-limit']) - Number(cleared.headers['ratelimit-remaining'])
  const afterClear: SyncResult = await copy.sync()
  log(`after clearRecords: ${JSON.stringify(afterClear)}`)

  const encounterBytes = written
    .filter((w) => w.collection === BATCH)
    .reduce((sum, w) => sum + Buffer.byteLength(JSON.stringify(w.value)), 0)

  return {
    recordsWritten: written.length,
    rateLimit: { pointsUsed, pointsAfterClear, policy },
    writes: { calls, requestBytes, ms: writeMs },
    jsonBytesPerEncounter: encounterBytes / incremental.encounters,
    incremental,
    full,
    unscoped,
    readerDenied,
    afterClear,
  }
}

export type RoundTripResult = Awaited<ReturnType<typeof runRoundTrip>>

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const result = await runRoundTrip(console.log)
  console.log(JSON.stringify(result, null, 2))
  process.exit(0)
}
