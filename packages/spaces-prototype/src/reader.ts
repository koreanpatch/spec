import type { Agent } from '@atproto/api'
import { RepoCommit, type SpaceCommit, readRepoStar } from '@atproto/space'

export type SyncResult = {
  mode: 'incremental' | 'full'
  records: number
  matchesCommit: boolean
  digest: string
  ms: number
  /** Size of the STAR archive, for a full sync. */
  archiveBytes?: number
}

/**
 * Stand-in for spec-server: keeps a copy of the learner's own space repo using
 * only a read_self OAuth session, with no space credential or notifications.
 */
export class StudyLogReader {
  records = new Map<string, { cid: string; value: unknown }>()
  cursorRev: string | undefined
  #hash = new RepoCommit()

  constructor(
    private agent: Agent,
    private space: string,
    private repo: string,
  ) {}

  /** Apply the oplog since the last sync; refetch the whole repo if the digests disagree. */
  async sync(): Promise<SyncResult> {
    const started = performance.now()
    let cursor: string | undefined
    let commit
    do {
      const { data } = await this.agent.com.atproto.space.listRepoOps({
        space: this.space,
        repo: this.repo,
        since: this.cursorRev,
        cursor,
        limit: 1000,
      })
      for (const op of data.ops) {
        this.#hash.applyOp(op as Parameters<RepoCommit['applyOp']>[0])
        const path = `${op.collection}/${op.rkey}`
        if (!op.cid) this.records.delete(path)
        // The value is omitted when a later op supersedes it, which will set it.
        else this.records.set(path, { cid: String(op.cid), value: op.value })
      }
      cursor = data.cursor
      commit = data.commit
    } while (cursor)

    if (!this.#hash.matches(commit as unknown as SpaceCommit)) return this.fullSync()
    this.cursorRev = commit!.rev
    return this.#result('incremental', true, started)
  }

  /** Drop the local copy and cursor and rebuild from the STAR archive. */
  async fullSync(): Promise<SyncResult> {
    const started = performance.now()
    this.records.clear()
    this.cursorRev = undefined
    this.#hash = new RepoCommit()

    const params = { space: this.space, repo: this.repo }
    const { data } = await this.agent.com.atproto.space.getRepo(params)
    // readRepoStar throws unless the records hash to the archive's commit.
    await using star = await readRepoStar([data])
    for await (const { collection, rkey, cid, record } of star.records) {
      this.#hash.add(collection, rkey, cid)
      this.records.set(`${collection}/${rkey}`, { cid: cid.toString(), value: record })
    }
    this.cursorRev = star.commit.rev

    const latest = await this.agent.com.atproto.space.getLatestCommit(params)
    const matches = this.#hash.matches(latest.data.commit as SpaceCommit)
    return { ...this.#result('full', matches, started), archiveBytes: data.byteLength }
  }

  #result(mode: SyncResult['mode'], matchesCommit: boolean, started: number): SyncResult {
    return {
      mode,
      records: this.records.size,
      matchesCommit,
      digest: Buffer.from(this.#hash.setHash.digest()).toString('hex'),
      ms: performance.now() - started,
    }
  }
}
