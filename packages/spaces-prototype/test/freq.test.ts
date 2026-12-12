import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

const COLLECTION = 'tools.spec.event.morpheme.encountered'
const defs = JSON.parse(
  await readFile(new URL('../../spec-sdk/src/lexicons/tools.spec.event.encounter_defs.json', import.meta.url), 'utf8'),
)
const freqSchema = defs.defs.candidateAnalysisRef.properties.freq

// @atproto/dev-env needs Node 24, as in roundtrip.test.ts.
const tooOld = Number(process.versions.node.split('.')[0]) < 24

describe('candidateAnalysisRef.freq', () => {
  it('is an integer whose description states the scale', () => {
    expect(freqSchema.type).toBe('integer')
    expect(freqSchema.description).toContain('10,000')
  })

  it.skipIf(tooOld)('lets a PDS accept an encounter with a fractional source frequency', async () => {
    const { startNetwork } = await import('../src/network.js')
    const network = await startNetwork()
    try {
      const agent = network.pds.getAgent()
      await agent.createAccount({ handle: 'freq.test', email: 'freq@example.test', password: 'local-only-password' })
      const at = '2026-12-01T00:00:00.000Z'
      const write = (freqs: number[]) =>
        agent.com.atproto.repo.createRecord({
          repo: agent.assertDid,
          collection: COLLECTION,
          record: {
            $type: COLLECTION,
            patternId: 'EF_1',
            hostLemma: '먹다',
            sourceId: 'sent-1',
            encounterCount: 1,
            firstEncounteredAt: at,
            encounteredAt: at,
            outcome: 'lookup',
            candidateAnalyses: freqs.map((freq, i) => ({ candidatePatternId: `EF_${i + 1}`, freq })),
          },
        })

      const source = [0.5, 0.12345]
      const { data } = await write(source.map((f) => Math.round(f * 10_000)))
      const stored = await agent.com.atproto.repo.getRecord({
        repo: agent.assertDid,
        collection: COLLECTION,
        rkey: data.uri.split('/').pop()!,
      })
      expect((stored.data.value as any).candidateAnalyses.map((c: any) => c.freq)).toEqual([5000, 1235])

      // Unscaled, the same frequencies are refused.
      await expect(write(source)).rejects.toThrow('Invalid number')
    } finally {
      await network.close()
    }
  }, 120_000)
})
