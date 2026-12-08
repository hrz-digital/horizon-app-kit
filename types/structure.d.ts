import type { Api, Transfer } from './api.js';
import { type ActionOperations } from './actions.js';
import { type DataSourceOperations } from './datasource.js';
import { type FileOperations } from './files.js';
import { type StructureInteractionOperations } from './interactions.js';
import { type InstanceDataScope, type RecordOperations } from './records.js';
import { type RelationOperations } from './relations.js';
/** All Business Data operations on the records of one Structure. `F` optionally describes its Fields. */
export interface StructureHandle<F extends object = Record<string, unknown>> extends RecordOperations<F>, DataSourceOperations, RelationOperations, FileOperations, ActionOperations, StructureInteractionOperations {
}
/** The operations on one Structure. Each capability lives in its own module and is added here. */
export declare function structureHandle<F extends object = Record<string, unknown>>(api: Api, transfer: Transfer, structure: string, defaultDataScope: () => InstanceDataScope | undefined): StructureHandle<F>;
