// Reproduces the surprises listed in the README. Run with `pnpm probe`.
import { createLearner, oauthAgent, startNetwork } from './network.js'
import { SPACE_TYPE, BATCH, buildStudyLog } from './records.js'
const network = await startNetwork()
const { did, handle } = await createLearner(network)
const space = `at:space/${did}/${SPACE_TYPE}/self`
const a = await oauthAgent(network, handle, did, `atproto space:${SPACE_TYPE}?manage=create`)
const s = a.com.atproto.space
await s.createSpace({ spaceType: SPACE_TYPE, skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } })
const p = { space, repo: did }
const show = async (label: string, fn: () => Promise<any>) => {
  try { const r = await fn(); console.log('PROBE', label, JSON.stringify({ data: r.data, rem: r.headers['ratelimit-remaining'] }).slice(0, 300)) }
  catch (e: any) { console.log('PROBE', label, e.status, e.error, e.message.slice(0, 200)) }
}
const log = buildStudyLog()
await show('all 55 in one call', () => s.applyWrites({ ...p, writes: log }))
const float = structuredClone(log[0]!) as any
float.value.encounters[0].candidateAnalyses[0].freq = 0.5
await show('float freq', () => s.applyWrites({ ...p, writes: [float] }))
await show('validate true', () => s.applyWrites({ ...p, writes: [log[0]!], validate: true }))
await show('one create', () => s.applyWrites({ ...p, writes: [log[0]!] }))
const rev = (await s.getLatestCommit(p)).data.commit.rev
await show('clear', () => s.clearRecords(p))
await show('ops since pre-clear', () => s.listRepoOps({ ...p, since: rev }))
await show('create after', () => s.applyWrites({ ...p, writes: [log[1]!] }))
process.exit(0)
