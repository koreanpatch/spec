import { beforeAll, describe, expect, it } from 'vitest'
import type { RoundTripResult } from '../src/roundtrip.js'

let r: RoundTripResult

// @atproto/dev-env needs Node 24 (AsyncDisposableStack); CI is on 22.
const tooOld = Number(process.versions.node.split('.')[0]) < 24
if (tooOld) console.warn('SKIPPED: the acceptance checks need Node >=24')

describe.skipIf(tooOld)('acceptance checks', () => {
  beforeAll(async () => {
    // Imported here: loading dev-env already fails on Node 22.
    const { runRoundTrip } = await import('../src/roundtrip.js')
    r = await runRoundTrip()
  }, 180_000)

  it('all 10,000 encounters round-trip with identical content', () => {
    for (const sync of [r.incremental, r.full]) {
      expect(sync.encounters).toBe(10_000)
      expect(sync.contentMatches).toBe(true)
    }
  })

  it('uses at most 200 rate-limit points', () => {
    expect(r.rateLimit.policy).toBe('5000;w=3600')
    expect(r.rateLimit.pointsUsed).toBeGreaterThan(0)
    expect(r.rateLimit.pointsUsed).toBeLessThanOrEqual(200)
  })

  it('refuses an OAuth client without the studyLog space scope', () => {
    for (const call of Object.values(r.unscoped)) {
      expect(call).toMatchObject({ status: 403, error: 'ScopeMissingError' })
    }
  })

  it('gives the read_self reader no write or delegation access', () => {
    expect(r.readerDenied.applyWrites.status).toBe(403)
    expect(r.readerDenied.getDelegationToken.status).toBe(403)
  })

  it('reaches the same digest by incremental and full sync', () => {
    // sync() falls back to a full sync on a mismatch, which would also pass below.
    expect(r.incremental.firstHalfMode).toBe('incremental')
    expect(r.incremental.mode).toBe('incremental')
    expect(r.incremental.matchesCommit).toBe(true)
    expect(r.full.matchesCommit).toBe(true)
    expect(r.full.digest).toBe(r.incremental.digest)
  })

  it('holds zero records after clearRecords', () => {
    expect(r.afterClear.records).toBe(0)
    expect(r.afterClear.matchesCommit).toBe(true)
  })
})
