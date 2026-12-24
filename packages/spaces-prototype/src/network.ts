import { readFile } from 'node:fs/promises'
import { request } from 'node:http'
import { Agent } from '@atproto/api'
import { TestNetworkNoAppView } from '@atproto/dev-env'
import { NodeOAuthClient, type NodeSavedSession, type NodeSavedState } from '@atproto/oauth-client-node'
import { BATCH, SESSION, SPACE_TYPE } from './records.js'

const PASSWORD = 'local-only-password'
const REDIRECT_URI = 'http://127.0.0.1/callback'

/** A PDS and PLC directory on localhost, with the prototype lexicons published. */
export async function startNetwork() {
  const network = await TestNetworkNoAppView.create({
    // Real rate limits, minus the per-IP ones so the headers report space-write.
    pds: { rateLimitsEnabled: true, disableIpRateLimits: true },
    lexiconAuthority: true,
  })
  const authority = network.lexiconAuthority!
  // dev-env declares the agent protected; it is the only handle on that account.
  const { agent } = authority as unknown as { agent: Agent }
  // The authorization server resolves the space type to build the consent grant.
  for (const id of [SPACE_TYPE, BATCH, SESSION]) {
    const url = new URL(`../lexicons/${id}.json`, import.meta.url)
    await agent.com.atproto.repo.createRecord({
      repo: authority.did,
      collection: 'com.atproto.lexicon.schema',
      rkey: id,
      record: JSON.parse(await readFile(url, 'utf8')),
    })
  }
  return network
}

export async function createLearner(network: TestNetworkNoAppView) {
  const agent = network.pds.getAgent()
  await agent.createAccount({
    handle: 'learner.test',
    email: 'learner@example.test',
    password: PASSWORD,
  })
  return { did: agent.assertDid, handle: 'learner.test' }
}

/** A real OAuth flow (PAR, DPoP, sign-in, consent) for one loopback client. */
export async function oauthAgent(
  network: TestNetworkNoAppView,
  handle: string,
  did: string,
  scope: string,
): Promise<Agent> {
  const states = new Map<string, NodeSavedState>()
  const sessions = new Map<string, NodeSavedSession>()
  const store = <V>(map: Map<string, V>) => ({
    get: async (k: string) => map.get(k),
    set: async (k: string, v: V) => void map.set(k, v),
    del: async (k: string) => void map.delete(k),
  })
  const client = new NodeOAuthClient({
    clientMetadata: {
      client_id: `http://localhost?redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=${encodeURIComponent(scope)}`,
      redirect_uris: [REDIRECT_URI],
      scope,
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      application_type: 'native',
      token_endpoint_auth_method: 'none',
      dpop_bound_access_tokens: true,
    },
    allowHttp: true,
    handleResolver: network.pds.url,
    plcDirectoryUrl: network.plc.url,
    stateStore: store(states),
    sessionStore: store(sessions),
    requestLock: async (_name, fn) => fn(),
  })
  const authorizeUrl = await client.authorize(network.pds.url, { scope })
  const params = await consent(authorizeUrl, handle, did)
  const { session } = await client.callback(params)
  return new Agent(session)
}

/** Do what the user's browser does on the PDS authorization page. */
async function consent(authorizeUrl: URL, handle: string, did: string) {
  const cookies = new Map<string, string>()
  const { origin } = authorizeUrl

  const send = (url: URL, headers: Record<string, string>, body?: unknown) =>
    new Promise<string>((resolve, reject) => {
      const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ')
      const req = request(
        url,
        { method: body ? 'POST' : 'GET', headers: { ...headers, cookie } },
        (res) => {
          for (const line of res.headers['set-cookie'] ?? []) {
            const [pair] = line.split(';')
            const at = pair!.indexOf('=')
            cookies.set(pair!.slice(0, at), pair!.slice(at + 1))
          }
          let text = ''
          res.on('data', (chunk) => (text += chunk))
          res.on('end', () =>
            res.statusCode === 200 ? resolve(text) : reject(new Error(`${url.pathname}: ${res.statusCode} ${text.slice(0, 300)}`)),
          )
        },
      )
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
    })

  await send(authorizeUrl, {
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
    'sec-fetch-site': 'none',
  })

  const api = async (endpoint: string, body: unknown, auth?: string) => {
    const url = new URL(`/@atproto/oauth-provider/~api${endpoint}`, origin)
    const headers = {
      'content-type': 'application/json',
      'sec-fetch-mode': 'same-origin',
      'sec-fetch-site': 'same-origin',
      origin,
      referer: authorizeUrl.href,
      'x-csrf-token': cookies.get('csrf-token')!,
      ...(auth && { authorization: `Bearer ${auth}` }),
    }
    return JSON.parse(await send(url, headers, body))
  }

  const { ephemeralToken } = await api('/sign-in', { locale: 'en', identifier: handle, password: PASSWORD })
  const { url } = await api('/consent', { did }, ephemeralToken)
  return new URL(url).searchParams
}
