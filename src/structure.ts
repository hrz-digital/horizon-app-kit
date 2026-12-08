import type { Api, Transfer } from './api'
import { actionOperations, type ActionOperations } from './actions'
import { dataSourceOperations, type DataSourceOperations } from './datasource'
import { fileOperations, type FileOperations } from './files'
import { structureInteractionOperations, type StructureInteractionOperations } from './interactions'
import { recordOperations, type InstanceDataScope, type RecordOperations } from './records'
import { relationOperations, type RelationOperations } from './relations'

/** All Business Data operations on the records of one Structure. `F` optionally describes its Fields. */
export interface StructureHandle<F extends object = Record<string, unknown>>
  extends RecordOperations<F>,
    DataSourceOperations,
    RelationOperations,
    FileOperations,
    ActionOperations,
    StructureInteractionOperations {}

/** The operations on one Structure. Each capability lives in its own module and is added here. */
export function structureHandle<F extends object = Record<string, unknown>>(
  api: Api,
  transfer: Transfer,
  structure: string,
  defaultDataScope: () => InstanceDataScope | undefined,
): StructureHandle<F> {
  return {
    ...recordOperations<F>(api, structure, defaultDataScope),
    ...dataSourceOperations(api, structure, defaultDataScope),
    ...relationOperations(api, structure),
    ...fileOperations(api, transfer, structure),
    ...actionOperations(api, structure),
    ...structureInteractionOperations(api, structure),
  }
}
