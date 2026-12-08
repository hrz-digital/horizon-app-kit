import type { Api, CallOptions } from './api.js';
/**
 * One entry of an Action catalog, as the API sends it. A binding carries its `label` by locale;
 * a Human Interaction entry (`kind: 'humanInteraction'`) carries a plain string and has no `definition`.
 */
export interface ActionItem {
    code: string;
    available: boolean;
    label: unknown;
    reason?: string;
    kind?: 'humanInteraction';
    [member: string]: unknown;
}
/** Catalog of Actions and Human Interaction entries available on a Business Instance. */
export interface ActionCatalog {
    items: ActionItem[];
}
/** A Process Instance: the members the summary of `getRun` and the 202 answer of `execute` share, plus the summary's. Others are not typed here. */
export interface ProcessInstance {
    id: string;
    definition: string;
    definitionRevision: number;
    definitionVersion: number;
    state: 'accepted' | 'cancelling' | 'cancelled' | 'completed' | 'failed';
    dataScope: 'real' | 'test';
    acceptedAt: string;
    /** Absent from the answer of `execute`; `null` until the run starts. */
    startedAt?: string | null;
    finishedAt: string | null;
    progress?: {
        total: number;
        pending: number;
        running: number;
        completed: number;
        failed: number;
        skipped: number;
    };
    error: unknown;
    links: Record<string, unknown>;
}
/** Action catalog and execution operations on one Structure's Business Instances. */
export interface ActionOperations {
    /** The Action catalog of a record. A record or unknown Structure with no catalog gives an empty list. */
    actions(code: string, options?: CallOptions): Promise<ActionCatalog>;
    /** Starts an Action. Resolves with the accepted Process Instance; a refused Action rejects with the API code. Only a Process Definition with active-execution protection refuses one already running. */
    execute(code: string, action: string, inputs?: Record<string, unknown>, options?: CallOptions): Promise<ProcessInstance>;
}
/** Operations on Process Instances, not tied to one Structure. */
export interface ProcessOperations {
    /** Reads a Process Instance summary by id. Rejects with `process-instance-detail-denied` when unknown or unauthorized. */
    getRun(id: string, options?: CallOptions): Promise<ProcessInstance>;
}
/** The Actions of one Business Instance. */
export declare function actionOperations(api: Api, structure: string): ActionOperations;
/** The operations on Process Instances, which are not tied to one Structure. */
export declare function processOperations(api: Api): ProcessOperations;
