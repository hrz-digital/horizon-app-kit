import type { Api, Transfer } from './api'
import { actionOperations } from './actions'
import { dataSourceOperations } from './datasource'
import { fileOperations } from './files'
import { structureInteractionOperations } from './interactions'
import { recordOperations } from './records'
import { relationOperations } from './relations'

/** The operations on one Structure. Each capability lives in its own module and is added here. */
export function structureHandle<F extends object>(api: Api, transfer: Transfer, structure: string) {
  return {
    ...recordOperations<F>(api, structure),
    ...dataSourceOperations(api, structure),
    ...relationOperations(api, structure),
    ...fileOperations(api, transfer, structure),
    ...actionOperations(api, structure),
    ...structureInteractionOperations(api, structure),
  }
}

export type StructureHandle<F extends object = Record<string, unknown>> = ReturnType<typeof structureHandle<F>>
