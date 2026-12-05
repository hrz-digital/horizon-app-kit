import type { Api } from './api'
import { dataSourceOperations } from './datasource'
import { actionOperations } from './actions'
import { recordOperations } from './records'

/** The operations on one Structure. Each capability lives in its own module and is added here. */
export function structureHandle<F extends object>(api: Api, structure: string) {
  return {
    ...recordOperations<F>(api, structure),
    ...dataSourceOperations(api, structure),
    ...actionOperations(api, structure),
  }
}

export type StructureHandle<F extends object = Record<string, unknown>> = ReturnType<typeof structureHandle<F>>
