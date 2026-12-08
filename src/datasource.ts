import type { Api, CallOptions } from './api.js'
import type { DataScope, Pagination } from './records.js'
import { apiPath } from './path.js'

/** A bound of a range filter. Give at least one bound when the Filter is required. */
export interface FilterRange<T = string | number> {
  from?: T
  to?: T
}

/** The filters a Data Source declares, by their codes. A range filter takes `{ from, to }`. */
export type DataSourceFilters = Record<string, unknown>

/** Sort order for a Data Source query. */
export interface SortKey {
  field: string
  /** Ascending by default. */
  direction?: 'asc' | 'desc'
}

/** Options of a Data Source query. The SDK can default dataScope for a Test User. */
export interface QueryOptions extends CallOptions {
  filters?: DataSourceFilters
  search?: string
  sort?: SortKey[]
  page?: number
  pageSize?: number
  dataScope?: DataScope
}

/** Rows of a paged Data Source, with its pagination. */
export interface PagedAnswer<T = Record<string, unknown>> {
  items: T[]
  dataScope: DataScope
  dataScopes: DataScope[]
  pagination: Pagination
}

/** Rows of a complete Data Source: all of them, with the total. */
export interface CompleteAnswer<T = Record<string, unknown>> {
  items: T[]
  dataScope: DataScope
  dataScopes: DataScope[]
  completeness: { complete: true; totalItems: number }
}

/** The rows of an aggregate Data Source. */
export interface AggregateAnswer<T = Record<string, unknown>> {
  items: T[]
  dataScope: DataScope
  dataScopes: DataScope[]
}

/** Rows and metrics of a hybrid Data Source, with its pagination. */
export interface HybridAnswer<T = Record<string, unknown>, A = Record<string, unknown>> {
  items: T[]
  aggregates: A
  dataScope: DataScope
  dataScopes: DataScope[]
  pagination: Pagination
}

/** The answer of a query, as the API sends it. Tell the kinds apart by their members: `pagination`, `completeness`, `aggregates`. */
export type DataSourceAnswer<T = Record<string, unknown>, A = Record<string, unknown>> =
  | PagedAnswer<T>
  | CompleteAnswer<T>
  | AggregateAnswer<T>
  | HybridAnswer<T, A>

/** Data Source query operations for one Structure. */
export interface DataSourceOperations {
  /** Queries a Data Source of the Structure with the declared filters, search, sort, and paging. */
  query<T = Record<string, unknown>, A = Record<string, unknown>>(
    dataSource: string,
    options?: QueryOptions,
  ): Promise<DataSourceAnswer<T, A>>
}

export function dataSourceOperations(api: Api, structure: string, defaultDataScope: () => DataScope | undefined): DataSourceOperations {
  return {
    async query<T = Record<string, unknown>, A = Record<string, unknown>>(dataSource: string, options: QueryOptions = {}): Promise<DataSourceAnswer<T, A>> {
      const { signal, ...body } = options
      return api.post<DataSourceAnswer<T, A>>(apiPath`/business/structures/${structure}/datasources/${dataSource}/query`, {
        ...body, dataScope: body.dataScope ?? defaultDataScope(),
      }, { signal })
    },
  }
}
