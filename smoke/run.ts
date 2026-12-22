import { ApiError, createHorizonClient, type HorizonClient, type NewInstance } from '../src'

export type SmokeEnv = Record<string, string | undefined>

export interface SmokeOptions {
  fetch?: typeof fetch
  /** Receives a line per step. It carries no Field values; only a record that could not be deleted is named. */
  log: (line: string) => void
}

const required = ['API_URL', 'ORIGIN', 'USERNAME', 'PASSWORD', 'STRUCTURE', 'INSTANCE'] as const

const variable = (env: SmokeEnv, name: string) => env[`HORIZON_SMOKE_${name}`] || undefined

/** Whether any variable of the run is set. With none, there is nothing to run. */
export const configured = (env: SmokeEnv) => Object.entries(env).some(([name, value]) => name.startsWith('HORIZON_SMOKE_') && value)

/**
 * What a browser does for the kit and a fetch outside one does not: name the application's
 * origin, and keep the refresh cookie, without which signing out would leave the session
 * open. Both go to the API only, never to file storage.
 */
function asBrowser(send: typeof fetch, api: string, origin: string): typeof fetch {
  const cookies = new Map<string, string>()
  return async (input, init) => {
    if (new URL(String(input)).origin !== api) return send(input, init)
    const headers = new Headers(init?.headers)
    headers.set('Origin', origin)
    const withCookies = init?.credentials !== 'omit'
    if (withCookies && cookies.size) headers.set('Cookie', Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; '))
    const response = await send(input, { ...init, headers })
    if (withCookies) {
      for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=;]+)=([^;]*)/.exec(cookie) ?? []
        if (!name) continue
        if (value) cookies.set(name, value)
        else cookies.delete(name)
      }
    }
    return response
  }
}

function expected(condition: unknown): asserts condition {
  if (!condition) throw new Error('unexpected answer')
}

function reason(failure: unknown): string {
  if (!(failure instanceof ApiError)) return failure instanceof Error ? failure.message : String(failure)
  const issues = failure.issues.map((issue) => `${issue.path} ${issue.code}`).join(', ')
  return `${failure.status} ${failure.code}${issues && ` (${issues})`}`
}

/** Runs `cleanup` after `work`, whose failure is the one to report when both fail. */
async function followedBy(work: () => Promise<unknown>, cleanup: () => Promise<unknown>) {
  try {
    await work()
  } catch (failure) {
    await cleanup().catch(() => {})
    throw failure
  }
  await cleanup()
}

/** Only an address that names this machine itself. */
const local = ({ hostname }: URL) => hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d+){3}$/.test(hostname)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function json(env: SmokeEnv, name: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(variable(env, name) ?? '')
    if (isObject(value)) return value
  } catch {
    // Reported below, without repeating the value.
  }
  throw new Error(`set HORIZON_SMOKE_${name} to a JSON object`)
}

/** What the run may write, or nothing unless writes are enabled. Refused anywhere but on this machine. */
function writePlan(env: SmokeEnv, api: URL) {
  const enabled = variable(env, 'WRITES')
  if (!enabled) return undefined
  if (enabled !== '1') throw new Error('set HORIZON_SMOKE_WRITES to 1, or leave it unset')
  if (!local(api)) throw new Error('writes are refused: HORIZON_SMOKE_API_URL is not a local address')
  const create = json(env, 'CREATE')
  if (!isObject(create.fields)) throw new Error('set HORIZON_SMOKE_CREATE to a JSON object with "fields"')
  return { create: create as unknown as NewInstance, update: json(env, 'UPDATE'), fileField: variable(env, 'FILE_FIELD'), account: variable(env, 'ACCOUNT') === '1' }
}

const fileText = 'horizon-app-kit smoke run'

/** A PNG of one pixel. */
const pixel = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpVfQAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

/**
 * Signs in to a running Installation and calls it through the kit, as the `HORIZON_SMOKE_*`
 * variables say; the README lists them. It stops at the first step that fails.
 */
export async function smoke(env: SmokeEnv, { fetch: send = fetch, log }: SmokeOptions): Promise<void> {
  const missing = required.filter((name) => !variable(env, name))
  if (missing.length) throw new Error(`set ${missing.map((name) => `HORIZON_SMOKE_${name}`).join(', ')}`)
  const [apiUrl, origin, username, password, structure, instance] = required.map((name) => variable(env, name)!) as [string, string, string, string, string, string]

  async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
    try {
      const result = await work()
      log(`ok ${name}`)
      return result
    } catch (failure) {
      throw new Error(`${name}: ${reason(failure)}`, { cause: failure })
    }
  }

  /** A step that needs a variable of its own. */
  async function optional(name: string, needs: string, work: (value: string) => Promise<unknown>) {
    const value = variable(env, needs)
    if (value) await step(name, () => work(value))
    else log(`skipped ${name}: HORIZON_SMOKE_${needs} is not set`)
  }

  /** Saves the User's name unchanged, and sets and removes an avatar only when the User has none. The password is left alone. */
  async function ownAccount({ account, user }: HorizonClient) {
    await step('updatePreferences', async () => {
      const name = user!.name
      expected((await account.updatePreferences({ name })).name === name)
    })
    await step('avatar', async () => {
      if (await account.avatar()) throw new Error('the User already has an avatar: use a User without one, so that it is not replaced')
      await account.setAvatar(new Blob([pixel], { type: 'image/png' }), { fileName: 'smoke.png' })
      await followedBy(
        async () => expected((await account.avatar())?.size === pixel.length),
        () => account.removeAvatar(),
      )
    })
  }

  /** Writes only to a record of its own, and deletes it whatever happens. */
  async function writes(client: HorizonClient, { create, update, fileField }: NonNullable<ReturnType<typeof writePlan>>) {
    const records = client.structure(structure)
    const created = await step('create', async () => {
      const record = await records.create(create)
      expected(record?.instanceCode && Number.isInteger(record.revision))
      return record
    })
    const code = created.instanceCode

    async function changes() {
      await step('update', async () => {
        expected(Number.isInteger((await records.update(code, update, { revision: created.revision }))?.revision))
      })
      if (!fileField) {
        log('skipped upload, download of the upload and deleteFile: HORIZON_SMOKE_FILE_FIELD is not set')
        return
      }
      const { asset } = await step('upload', () => records.upload(code, fileField, new Blob([fileText], { type: 'text/plain' }), { fileName: 'smoke.txt' }))
      await step('download of the upload', async () => {
        expected((await (await client.download(asset.assetId)).blob.text()) === fileText)
      })
      await step('deleteFile', () => client.deleteFile(asset.assetId))
    }

    await followedBy(changes, () =>
      step('delete', () => records.delete(code)).catch((failure) => {
        log(`left behind: ${code} of ${structure}`)
        throw failure
      }),
    )
  }

  async function reads(client: HorizonClient) {
    const records = client.structure(structure)
    await step('list', async () => {
      const { items, pagination } = await records.list({ pageSize: 1 })
      expected(Array.isArray(items) && typeof pagination?.totalItems === 'number')
    })
    await step('get', async () => {
      const record = await records.get(instance)
      expected(record?.instanceCode === instance && Number.isInteger(record.revision) && record.fields)
    })
    await optional('query', 'DATA_SOURCE', async (dataSource) => {
      expected(Array.isArray((await records.query(dataSource))?.items))
    })
    await optional('related', 'RELATION', async (relation) => {
      expected(Array.isArray((await records.related(instance, relation))?.items))
    })
    await optional('relationOptions', 'RELATION', async (relation) => {
      const options = await records.relationOptions(relation, { instanceCode: instance })
      expected(Array.isArray(options?.items) && typeof options.hasMore === 'boolean')
    })
    await optional('download', 'ASSET', async (assetId) => {
      expected((await client.download(assetId)).blob.size > 0)
    })
    await step('actions', async () => {
      expected(Array.isArray((await records.actions(instance))?.items))
    })
    const definition = variable(env, 'PROCESS_DEFINITION')
    if (!definition) {
      log('skipped pendingInteractions and getRun: HORIZON_SMOKE_PROCESS_DEFINITION is not set')
      return
    }
    const [pending] = (await step('pendingInteractions', async () => {
      const { items } = await records.pendingInteractions(instance, definition)
      if (!items.length) throw new Error('nothing is pending on the record for this Process Definition')
      return items
    }))
    await step('getRun', async () => {
      expected((await client.getRun(pending!.processInstanceId)).definition === definition)
    })
  }

  const api = new URL(apiUrl)
  const plan = writePlan(env, api)

  const client = createHorizonClient({ apiUrl, fetch: asBrowser(send, api.origin, origin) })
  try {
    await step('loginConfig', async () => expected(Array.isArray((await client.loginConfig())?.userMethods)))
    await step('login', () => client.login(username, password))
    await followedBy(
      async () => {
        await reads(client)
        if (!plan) return log('skipped writes: HORIZON_SMOKE_WRITES is not 1')
        if (plan.account) await ownAccount(client)
        else log('skipped updatePreferences and avatar: HORIZON_SMOKE_ACCOUNT is not 1')
        await writes(client, plan)
      },
      () => step('logout', () => client.logout()),
    )
  } finally {
    client.close()
  }
}
