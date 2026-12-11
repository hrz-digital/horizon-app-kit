import type { MockContext, MockDefinition, MockRecord, MockStructure, MockUser } from './types'

/** A refusal the mock answers as the API would: the client rejects with an `ApiError` of this code. */
export class MockError extends Error {
  override readonly name = 'MockError'
  constructor(
    readonly code: string,
    message: string,
    readonly status = 422,
    readonly issues: { path: string; code: string; message: string }[] = [],
  ) {
    super(message)
  }
}

export const notFound = () => new MockError('not_found', 'Not found.', 404)

export interface MockAsset {
  assetId: string
  structure: string
  record: string
  field: string
  fileName: string
  contentType: string
  size: number
  checksum: string
  version: number
  data: string
}

export interface State {
  /** The signed-in User's code: the stand-in for the refresh cookie, shared by every tab. */
  session?: string
  records: Record<string, MockRecord[]>
  assets: MockAsset[]
  runs: Record<string, string>
  sequence: number
  /** The last change, which other tabs announce to their subscribers. */
  changes: { structureCode: string; instanceCode: string; kind: string }[]
}

export const now = () => new Date().toISOString()

export function memoryStorage(): NonNullable<MockDefinition['storage']> {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  }
}

function seed(definition: MockDefinition): State {
  const at = now()
  const records: State['records'] = {}
  for (const [code, structure] of Object.entries(definition.structures)) {
    records[code] = structuredClone(structure.records ?? []).map((record) => ({
      relations: {},
      ...record,
      revision: 1,
      createdAt: at,
      updatedAt: at,
    }))
  }
  return { records, assets: [], runs: {}, sequence: 0, changes: [] }
}

/** The state is read for each request and saved after it, so every tab sees the same data. */
export function createStore(definition: MockDefinition) {
  const storage = definition.storage ?? globalThis.localStorage ?? memoryStorage()
  const key = definition.storageKey
  return {
    key,
    load(): State {
      const saved = storage.getItem(key)
      if (saved) {
        try {
          const state = JSON.parse(saved) as State
          for (const code of Object.keys(definition.structures)) state.records[code] ??= []
          return state
        } catch {
          // Unreadable storage: start again from the seed.
        }
      }
      return seed(definition)
    },
    save(state: State) {
      try {
        storage.setItem(key, JSON.stringify(state))
      } catch {
        throw new MockError('storage_full', 'The demonstration data no longer fits in this browser.', 507)
      }
    },
    reset: () => storage.removeItem(key),
  }
}

export function structureOf(definition: MockDefinition, code: string): MockStructure {
  const structure = definition.structures[code]
  if (!structure) throw new MockError('not_found', `The mock has no Structure "${code}".`, 404)
  return structure
}

export function contextOf(definition: MockDefinition, state: State, user: MockUser): MockContext {
  const records = (code: string) => {
    const { visible } = structureOf(definition, code)
    const all = state.records[code]!
    return visible ? all.filter((record) => visible(record, user, (other) => state.records[other] ?? [])) : all
  }
  return {
    user,
    records,
    record(code, instance) {
      const found = records(code).find((record) => record.code === instance)
      if (!found) throw notFound()
      return found
    },
    create(code, { code: given, fields, relations = {} }) {
      const structure = structureOf(definition, code)
      const all = state.records[code]!
      let instance = given
      while (!instance) {
        const next = `${structure.codePrefix ?? code}-${String(++state.sequence).padStart(4, '0')}`
        if (!all.some((record) => record.code === next)) instance = next
      }
      if (all.some((record) => record.code === instance)) throw new MockError('conflict', 'This code is already used.', 409)
      const at = now()
      const record = { code: instance, fields: structuredClone(fields), relations: structuredClone(relations), revision: 1, createdAt: at, updatedAt: at }
      all.push(record)
      state.changes.push({ structureCode: code, instanceCode: instance, kind: 'created' })
      return record
    },
  }
}
