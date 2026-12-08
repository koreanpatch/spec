import { Lexicons, type LexiconDoc } from '@atproto/lexicon'
import { describe, expect, it } from 'vitest'
import batchLexicon from '../lexicons/tools.spec.log.encounterBatch.json' with { type: 'json' }
import sessionLexicon from '../lexicons/tools.spec.log.session.json' with { type: 'json' }
import { BATCH, SESSION, buildStudyLog, planApplyWrites } from '../src/records.js'

const lexicons = new Lexicons([batchLexicon, sessionLexicon] as unknown as LexiconDoc[])
const log = buildStudyLog()
const batches = log.filter((w) => w.collection === BATCH)

const nonIntegers = (v: unknown): number[] =>
  typeof v === 'number'
    ? Number.isInteger(v) ? [] : [v]
    : v && typeof v === 'object' ? Object.values(v).flatMap(nonIntegers) : []

describe('synthetic study log', () => {
  it('holds 10,000 distinct encounters in 50 batch records', () => {
    const ids = batches.flatMap((w) => (w.value as any).encounters.map((e: any) => e.eventId))
    expect(batches).toHaveLength(50)
    expect(ids).toHaveLength(10_000)
    expect(new Set(ids).size).toBe(10_000)
  })

  it('validates against the lexicons and contains no floats', () => {
    for (const w of log) {
      lexicons.assertValidRecord(w.collection, w.value)
      expect(nonIntegers(w.value)).toEqual([])
    }
    expect(log.filter((w) => w.collection === SESSION).length).toBeGreaterThan(0)
  })

  it('carries no sentence text, counters or signatures', () => {
    const keys = new Set(batches.flatMap((w) => (w.value as any).encounters.flatMap((e: any) => Object.keys(e))))
    for (const banned of ['contexts', 'sentence', 'encounterCount', 'signature', 'hostEojeol']) {
      expect(keys).not.toContain(banned)
    }
  })

  it('is deterministic', () => {
    expect(buildStudyLog()).toEqual(log)
  })
})

describe('planApplyWrites', () => {
  it('keeps every call within 200 writes and the 1,000,000 byte body limit, in order', () => {
    const calls = planApplyWrites(log)
    for (const call of calls) {
      expect(call.length).toBeLessThanOrEqual(200)
      expect(Buffer.byteLength(JSON.stringify(call))).toBeLessThan(990_000)
    }
    expect(calls.flat()).toEqual(log)
  })

  it('splits on the write count too', () => {
    const tiny = Array.from({ length: 450 }, () => log.find((w) => w.collection === SESSION)!)
    expect(planApplyWrites(tiny).map((c) => c.length)).toEqual([200, 200, 50])
  })
})
