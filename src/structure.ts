import type { Api, Transfer } from './api.js'
import { actionOperations, type ActionOperations } from './actions.js'
import { dataSourceOperations, type DataSourceOperations } from './datasource.js'
import { fileOperations, type FileOperations } from './files.js'
import { structureInteractionOperations, type StructureInteractionOperations } from './interactions.js'
import { recordOperations, type InstanceDataScope, type RecordOperations } from './records.js'
import { relationOperations, type RelationOperations } from './relations.js'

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
