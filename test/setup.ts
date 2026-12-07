import { afterEach } from 'vitest'
import { createHorizonClient, type HorizonClient, type HorizonClientOptions } from '../src'

export type Reply = {
  status?: number
  /** Sent as JSON. */
  body?: unknown
  /** Sent as is, instead of `body`: file bytes, plain text or a broken answer. */
  raw?: BodyInit
  headers?: Record<string, string>
}

export interface Call {
  /** "METHOD /path", with the full address instead of the path when it is not the API's origin. */
  route: string
  /** The query string as sent, with its "?", or empty. */
  query: string
  headers: Headers
  body: unknown
  credentials?: RequestCredentials
}

let next = 0
const clients: HorizonClient[] = []
afterEach(() => clients.splice(0).forEach((client) => client.close()))

/** A body that breaks off while it is read. */
export const broken = () => new ReadableStream({ start: (stream) => stream.error(new TypeError('connection lost')) })

export const session = (accessToken: string) => ({ accessToken, tokenType: 'Bearer', expiresIn: 900, identity: { type: 'user', code: 'USR1' } })
export const user = { instanceCode: 'USR1', fields: { name: 'Ana', email: 'ana@example.test' } }
export const signIn = { 'POST /auth/login': [{ body: session('first') }], 'GET /users/USR1': [{ body: user }] }

/** The fake fetch of `setup`, for code that creates its own client. */
export function fakeApi(routes: Record<string, Reply[]>, apiUrl = `https://api${++next}.example.test`) {
  const calls: Call[] = []
  const fake: typeof fetch = async (input, init) => {
    init?.signal?.throwIfAborted()
    const target = new URL(String(input))
    const address = target.origin === apiUrl ? target.pathname : target.origin + target.pathname
    const route = `${init?.method ?? 'GET'} ${address}`
    calls.push({ route, query: target.search, headers: new Headers(init?.headers), body: init?.body, credentials: init?.credentials })
    const reply = routes[route]?.shift()
    if (!reply) throw new TypeError(`unexpected ${route}`)
    const status = reply.status ?? 200
    const body = status === 204 ? null : (reply.raw ?? JSON.stringify(reply.body ?? {}))
    return new Response(body, { status, headers: reply.headers })
  }
  return { fetch: fake, calls, apiUrl }
}

/**
 * A client whose fake fetch answers each route with the queued replies, in order. The query
 * string is not part of the route; assert it on the recorded call. Like fetch, it rejects a
 * call whose signal is already aborted, without recording it.
 */
export function setup(routes: Record<string, Reply[]>, options: Pick<HorizonClientOptions, 'workspace'> = {}) {
  const { fetch, calls, apiUrl } = fakeApi(routes)
  const client = createHorizonClient({ ...options, apiUrl, fetch })
  clients.push(client)
  return { client, calls, apiUrl }
}
