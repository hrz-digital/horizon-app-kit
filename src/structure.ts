import type { Api, Transfer } from './api'
import { actionOperations } from './actions'
import { dataSourceOperations } from './datasource'
import { fileOperations } from './files'
import { structureInteractionOperations } from './interactions'
import { recordOperations, type InstanceDataScope } from './records'
import { relationOperations } from './relations'

/** The operations on one Structure. Each capability lives in its own module and is added here. */
export function structureHandle<F extends object>(api: Api, transfer: Transfer, structure: string, defaultDataScope: () => InstanceDataScope | undefined) {
  return {
    ...recordOperations<F>(api, structure, defaultDataScope),
    ...dataSourceOperations(api, structure, defaultDataScope),
    ...relationOperations(api, structure),
    ...fileOperations(api, transfer, structure),
    ...actionOperations(api, structure),
    ...structureInteractionOperations(api, structure),
  }
}

export type StructureHandle<F extends object = Record<string, unknown>> = ReturnType<typeof structureHandle<F>>
