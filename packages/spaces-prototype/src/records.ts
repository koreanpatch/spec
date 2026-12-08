import { createHash } from 'node:crypto'

export const SPACE_TYPE = 'tools.spec.space.studyLog'
export const SKEY = 'self'
export const BATCH = 'tools.spec.log.encounterBatch'
export const SESSION = 'tools.spec.log.session'

export type StudyWrite = {
  $type: 'com.atproto.space.applyWrites#create'
  collection: typeof BATCH | typeof SESSION
  rkey: string
  value: Record<string, unknown>
}

const SESSIONS = 5
const BATCHES_PER_SESSION = 10
export const ENCOUNTERS_PER_BATCH = 200

const APP_DID = 'did:web:reader.example.com'
const EPOCH_MS = Date.UTC(2026, 11, 1)
const OUTCOMES = ['auto_read', 'lookup', 'hover', 'click', 'marked_known', 'reviewed_correct']
const PASSING = new Set(['auto_read', 'marked_known', 'reviewed_correct'])
const TYPES = ['EF_ending', 'EP_postposition', 'ES_suffix', 'ET_conjunction']
const REGISTERS = ['formal_written', 'informal_speech', 'colloquial']

const TID_CHARS = '234567abcdefghijklmnopqrstuvwxyz'

// A deterministic TID, so a rerun writes byte-identical records.
const tid = (ms: number): string => {
  let n = (BigInt(ms) * 1000n) << 10n
  let out = ''
  for (let i = 0; i < 13; i++) {
    out = TID_CHARS[Number(n & 31n)] + out
    n >>= 5n
  }
  return out
}

const encounter = (n: number, offsetMs: number) => {
  const outcome = OUTCOMES[n % OUTCOMES.length]!
  return {
    eventId: createHash('sha256').update(`synthetic:${n}`).digest('hex'),
    kind: 'morpheme',
    patternId: `EF_${n % 97}`,
    morphemePosition: n % 4,
    structuralType: TYPES[n % TYPES.length],
    outcome,
    Y: PASSING.has(outcome) ? 1 : 0,
    offsetMs,
    latencyMs: 150 + ((n * 37) % 2000),
    // One in ten eojeols is ambiguous.
    ...(n % 10 === 0 && {
      candidateAnalyses: [0, 1, 2].map((k) => ({
        candidatePatternId: `EF_${(n + k) % 97}`,
        morphemeTags: ['VV', 'EC'],
        freq: 1000 - k * 100,
      })),
    }),
    register: REGISTERS[n % REGISTERS.length],
    sourceRef: `sent-${Math.floor(n / 8)}`,
  }
}

/** 5 sessions of 10 batches of 200 encounters, each session followed by its record. */
export function buildStudyLog(): StudyWrite[] {
  const writes: StudyWrite[] = []
  let n = 0
  let ms = EPOCH_MS
  const create = (collection: StudyWrite['collection'], value: Record<string, unknown>) => {
    writes.push({
      $type: 'com.atproto.space.applyWrites#create',
      collection,
      rkey: tid(ms++),
      value: { $type: collection, ...value },
    })
  }
  const iso = (t: number) => new Date(t).toISOString()

  for (let s = 0; s < SESSIONS; s++) {
    const head = { sessionId: `session-${s}`, appDid: APP_DID, schemaVersion: 1 }
    const sessionStart = ms
    for (let b = 0; b < BATCHES_PER_SESSION; b++) {
      const start = ms
      const encounters = Array.from({ length: ENCOUNTERS_PER_BATCH }, (_, i) => encounter(n++, i * 1500))
      ms = start + ENCOUNTERS_PER_BATCH * 1500
      create(BATCH, { ...head, startedAt: iso(start), endedAt: iso(ms), encounters })
    }
    create(SESSION, { ...head, startedAt: iso(sessionStart), endedAt: iso(ms) })
  }
  return writes
}

const MAX_WRITES = 200
// The reference PDS caps an applyWrites body at 1,000,000 bytes. Leave room for the envelope.
const MAX_WRITE_BYTES = 950_000

/** Group writes into applyWrites calls, preserving order. */
export function planApplyWrites(writes: StudyWrite[]): StudyWrite[][] {
  const calls: StudyWrite[][] = []
  let call: StudyWrite[] = []
  let bytes = 0
  for (const write of writes) {
    const size = Buffer.byteLength(JSON.stringify(write)) + 1
    if (call.length && (call.length === MAX_WRITES || bytes + size > MAX_WRITE_BYTES)) {
      calls.push(call)
      call = []
      bytes = 0
    }
    call.push(write)
    bytes += size
  }
  if (call.length) calls.push(call)
  return calls
}
