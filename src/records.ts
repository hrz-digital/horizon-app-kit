import type { Api, CallOptions } from './api'
import { ApiError } from './errors'
import { apiPath } from './path'

/** The scope of one Business Instance. A Published application serves `real` only. */
export type InstanceDataScope = 'real' | 'test'

/** Which records a list or Data Source query covers. */
export type DataScope = InstanceDataScope | 'both'

/**
 * Field values to save. `null` clears an optional Field. A file Field takes no value here, `null` included: the
 * API refuses it with the issue code `asset_lifecycle_required`. Use `upload`, `clearFile` or `deleteFile`.
 */
export type FieldValues<F extends object = Record<string, unknown>> = { [K in keyof F]?: F[K] | null }

/** Paging metadata returned by list and paged/hybrid Data Source responses. */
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

/** One page of Business Instance summaries returned by `list`. */
export interface InstanceList {
  items: InstanceListItem[]
  dataScope: DataScope
  dataScopes: DataScope[]
  pagination: Pagination
}

/** Options for `list` on a Primary Structure. */
export interface ListOptions extends CallOptions {
  page?: number
  /** The API serves at most 100. */
  pageSize?: number
  /** Matches the Display Label only. */
  search?: string
  dataScope?: DataScope
}

/** Payload for creating a new Business Instance. */
export interface NewInstance<F extends object = Record<string, unknown>> {
  /** Give it only when the Structure does not generate codes. */
  code?: string
  fields: FieldValues<F>
  /** The target codes of each reference Relation. */
  relations?: Record<string, string[]>
}

/** Options for reading or creating a single Business Instance. */
export interface InstanceOptions extends CallOptions {
  dataScope?: InstanceDataScope
}

/** Options for updating a Business Instance. */
export interface UpdateOptions extends InstanceOptions {
  /** The revision that was read. */
  revision: number
}

/** Business Instance CRUD operations for one Structure. */
export interface RecordOperations<F extends object = Record<string, unknown>> {
  /** A page of a Primary Structure's Business Instances. Entries carry no Fields. */
  list(options?: ListOptions): Promise<InstanceList>
  /** Reads one Business Instance by code, with its Fields, expressions, and `revision`. */
  get(code: string, options?: InstanceOptions): Promise<BusinessInstance<F>>
  /** Creates a Business Instance. Give `code` only when the Structure does not generate codes. */
  create(instance: NewInstance<F>, options?: InstanceOptions): Promise<BusinessInstance<F>>
  /** Changes the supplied Fields only. A revision that is no longer current rejects with `conflict`. */
  update(code: string, fields: FieldValues<F>, options: UpdateOptions): Promise<BusinessInstance<F>>
  /** Deletes a Business Instance by code without a revision. */
  delete(code: string, options?: CallOptions): Promise<void>
}

export function recordOperations<F extends object>(api: Api, structure: string, defaultDataScope: () => InstanceDataScope | undefined): RecordOperations<F> {
  return {
    async list({ signal, page, pageSize, search, dataScope = defaultDataScope() }: ListOptions = {}) {
      const query = new URLSearchParams()
      for (const [name, value] of Object.entries({ page, pageSize, search, dataScope })) {
        if (value !== undefined) query.set(name, String(value))
      }
      const path = apiPath`/business/instances/${structure}`
      return api.get<InstanceList>(query.size ? `${path}?${query}` : path, { signal })
    },

    async get(code: string, { signal, dataScope = defaultDataScope() }: InstanceOptions = {}) {
      const path = apiPath`/business/instances/${structure}/${code}`
      return api.get<BusinessInstance<F>>(dataScope === undefined ? path : `${path}?${new URLSearchParams({ dataScope })}`, { signal })
    },

    async create({ code, fields, relations }: NewInstance<F>, { signal, dataScope = defaultDataScope() }: InstanceOptions = {}) {
      return api.post<BusinessInstance<F>>(apiPath`/business/instances/${structure}`, { code, fields, relations, dataScope }, { signal })
    },

    async update(code: string, fields: FieldValues<F>, options: UpdateOptions) {
      const revision = options?.revision
      if (!Number.isInteger(revision) || revision < 1) throw new ApiError(0, 'revision_required', 'An update needs the revision that was read.')
      const { signal, dataScope = defaultDataScope() } = options
      return api.patch<BusinessInstance<F>>(apiPath`/business/instances/${structure}/${code}`, { fields, dataScope }, { ifMatch: `"${revision}"`, signal })
    },

    async delete(code: string, { signal }: CallOptions = {}) {
      return api.delete<void>(apiPath`/business/instances/${structure}/${code}`, { signal })
    },
  }
}
