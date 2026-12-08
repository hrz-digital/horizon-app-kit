import type { Api, CallOptions } from './api.js'
import { apiPath } from './path.js'
import type { DataScope, FieldValues, InstanceIdentity } from './records.js'

/** One Business Instance a Relation reaches. Unavailable items carry only the reduced set. */
export interface RelatedItem<F extends object = Record<string, unknown>> extends InstanceIdentity {
  availability: 'available' | 'unavailable'
  eligibility: { valid: boolean; message?: string }
  visualization?: unknown
  revision?: number
  structureVersion?: number
  fields?: F
  createdAt?: string
  updatedAt?: string
  detailsPage?: unknown
}

/** The records a Relation of one Business Instance reaches, as the API sends them. */
export interface RelatedInstances<F extends object = Record<string, unknown>> {
  /** `single` holds at most one record, `multiple` any number. */
  mode: 'single' | 'multiple'
  dataScope: DataScope
  required: boolean
  editable: boolean
  targetReadable: boolean
  /** Why the Relation cannot be changed, when the API says. */
  disabledReason?: string | null
  availability: 'available' | 'unavailable'
  items: RelatedItem<F>[]
}

/** A record to create and link through a Relation. */
export interface NewRelatedInstance<F extends object = Record<string, unknown>> {
  /** Give it only when the target Structure does not generate codes. */
  code?: string
  fields: FieldValues<F>
  /** The target codes of at most one Relation of the new record. */
  relations?: Record<string, string[]>
}

/** What one request changes in a Relation. Add, create and remove travel together; a race is reported as `relation_state_conflict`. */
export interface RelationChange<F extends object = Record<string, unknown>> {
  /** Target codes to link. */
  add?: string[]
  /** Records to create and link. */
  create?: NewRelatedInstance<F>[]
  /** Target codes to unlink. */
  remove?: string[]
}

/** The Owned parent of a new Owned child: the record and the Owned Relation that holds the child. */
export interface RelationParent {
  structureCode: string
  instanceCode: string
  relationCode: string
}

/** Which options to search. A new record gives neither `instanceCode` nor `parent`; an Owned child gives `parent`. */
export type RelationOptionsQuery = {
  search?: string
  /** One of the Data Sources that target the Relation's target Structure. */
  dataSource?: string
} & ({ instanceCode?: string; parent?: never } | { instanceCode?: never; parent?: RelationParent })

/** The options of a reference Relation. The list is capped at 100 and carries no paging. */
export interface RelationOptions<F extends object = Record<string, unknown>> {
  dataScope: DataScope
  items: RelatedItem<F>[]
  hasMore: boolean
}

/** Relation read, option lookup, and change operations for one Structure. */
export interface RelationOperations {
  /** The records a Relation of one Business Instance reaches. */
  related<F extends object = Record<string, unknown>>(code: string, relation: string, options?: CallOptions): Promise<RelatedInstances<F>>
  /** The options of a reference Relation, for a picker. */
  relationOptions<F extends object = Record<string, unknown>>(
    relation: string,
    query?: RelationOptionsQuery,
    options?: CallOptions,
  ): Promise<RelationOptions<F>>
  /** Adds, creates and removes records of a Relation in one request. Nothing is based on a revision. */
  changeRelation<F extends object = Record<string, unknown>>(
    code: string,
    relation: string,
    change: RelationChange<F>,
    options?: CallOptions,
  ): Promise<RelatedInstances<F>>
}

export function relationOperations(api: Api, structure: string): RelationOperations {
  return {
    async related<F extends object = Record<string, unknown>>(code: string, relation: string, { signal }: CallOptions = {}) {
      return api.get<RelatedInstances<F>>(apiPath`/business/instances/${structure}/${code}/relations/${relation}`, { signal })
    },

    async relationOptions<F extends object = Record<string, unknown>>(relation: string, { search, dataSource, instanceCode, parent }: RelationOptionsQuery = {}, { signal }: CallOptions = {}) {
      const body = { search, dataSource, instanceCode, parent }
      return api.post<RelationOptions<F>>(apiPath`/business/structures/${structure}/relations/${relation}/options`, body, { signal })
    },

    async changeRelation<F extends object = Record<string, unknown>>(code: string, relation: string, { add, create, remove }: RelationChange<F>, { signal }: CallOptions = {}) {
      return api.patch<RelatedInstances<F>>(apiPath`/business/instances/${structure}/${code}/relations/${relation}`, { add, create, remove }, { signal })
    },
  }
}
