import type { Api, CallOptions } from './api'
import { ApiError } from './errors'
import { apiPath } from './path'

/** Which records a read covers. A Published application serves `real` only. */
export type DataScope = 'real' | 'test' | 'both'

/** Field values to save. `null` clears an optional Field. */
export type FieldValues<F extends object = Record<string, unknown>> = { [K in keyof F]?: F[K] | null }

export interface Pagination {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

/** The members by which the API names a Business Instance in its answers. */
export interface InstanceIdentity {
  structureCode: string
  instanceCode: string
  /** Text, or text by locale when the Display Label Field is translated. */
  displayLabel: unknown
  dataScope: DataScope
}

/** One Business Instance as the API sends it. `F` is the application's description of its Fields, unchecked at run time. */
export interface BusinessInstance<F extends object = Record<string, unknown>> extends InstanceIdentity {
  isTestInstance: boolean
  readOnly: boolean
  /** Give it to `update`. */
  revision: number
  structureVersion: number
  fields: F
  expressions: Record<string, unknown>
  createdAt: string
  updatedAt: string
  /** Present, with `links`, only when the record has Actions. */
  actions?: unknown[]
  links?: Record<string, unknown>
}

/** One entry of a list. It carries no Fields. */
export interface InstanceListItem extends InstanceIdentity {
  readOnly: boolean
  revision: number
  href: string
}

export interface InstanceList {
  items: InstanceListItem[]
  dataScope: DataScope
  dataScopes: DataScope[]
  pagination: Pagination
}

export interface ListOptions extends CallOptions {
  page?: number
  /** The API serves at most 100. */
  pageSize?: number
  /** Matches the Display Label only. */
  search?: string
  dataScope?: DataScope
}

export interface NewInstance<F extends object = Record<string, unknown>> {
  /** Give it only when the Structure does not generate codes. */
  code?: string
  fields: FieldValues<F>
  /** The target codes of each reference Relation. */
  relations?: Record<string, string[]>
}

export interface UpdateOptions extends CallOptions {
  /** The revision that was read. */
  revision: number
}

export function recordOperations<F extends object>(api: Api, structure: string, defaultDataScope: () => DataScope | undefined) {
  return {
    /** A page of a Primary Structure's Business Instances. */
    async list({ signal, page, pageSize, search, dataScope = defaultDataScope() }: ListOptions = {}) {
      const query = new URLSearchParams()
      for (const [name, value] of Object.entries({ page, pageSize, search, dataScope })) {
        if (value !== undefined) query.set(name, String(value))
      }
      const path = apiPath`/business/instances/${structure}`
      return api.get<InstanceList>(query.size ? `${path}?${query}` : path, { signal })
    },

    async get(code: string, { signal }: CallOptions = {}) {
      return api.get<BusinessInstance<F>>(apiPath`/business/instances/${structure}/${code}`, { signal })
    },

    async create({ code, fields, relations }: NewInstance<F>, { signal }: CallOptions = {}) {
      return api.post<BusinessInstance<F>>(apiPath`/business/instances/${structure}`, { code, fields, relations }, { signal })
    },

    /** Changes the supplied Fields only. A revision that is no longer current rejects with `conflict`. */
    async update(code: string, fields: FieldValues<F>, options: UpdateOptions) {
      const revision = options?.revision
      if (!Number.isInteger(revision) || revision < 1) throw new ApiError(0, 'revision_required', 'An update needs the revision that was read.')
      return api.patch<BusinessInstance<F>>(apiPath`/business/instances/${structure}/${code}`, { fields }, { ifMatch: `"${revision}"`, signal: options.signal })
    },

    async delete(code: string, { signal }: CallOptions = {}) {
      return api.delete<void>(apiPath`/business/instances/${structure}/${code}`, { signal })
    },
  }
}
