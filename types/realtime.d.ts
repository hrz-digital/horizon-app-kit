import type { ApiError } from './errors.js';
/** A record reference used to filter realtime change subscriptions. */
export interface RecordReference {
    structureCode: string;
    instanceCode: string;
}
/** Filter for `horizon.subscribeToChanges`. An empty filter follows all ordinary supported changes. */
export interface ChangeFilter {
    /** Watch only specific Business Instances. */
    records?: RecordReference[];
    /** Watch all records of the listed Structure codes. */
    structures?: string[];
    /** Include `processRunChanged` notices in addition to Business Data and metadata changes. */
    includeProcessRuns?: boolean;
}
/** Known kinds of record-level change emitted on the runtime change stream. */
export type RuntimeChangeKind = 'created' | 'updated' | 'deleted' | 'relationChanged' | 'expressionsChanged';
/** One Business Data or Process Run change item delivered in a `ChangeEvent`. */
export interface RuntimeChange {
    structureCode: string;
    instanceCode: string;
    kind: RuntimeChangeKind | (string & {});
    relationCode?: string;
}
/** Group of runtime changes produced by a single mutation. */
export interface RuntimeChangeBatch {
    mutationId: string;
    changes: RuntimeChange[];
}
/** Structure version entry reported in a `metadataPublished` change event. */
export interface PublishedStructure {
    structureCode: string;
    version: number;
}
/** Best-effort realtime change or lifecycle notice delivered to `subscribeToChanges` listeners. */
export type ChangeEvent = {
    reason: 'businessDataChanged';
    changes: RuntimeChange[];
    batches: RuntimeChangeBatch[];
} | {
    reason: 'processRunChanged';
    changes: RuntimeChange[];
} | {
    reason: 'metadataPublished';
    publicationBatch: string;
    structures: PublishedStructure[];
} | {
    reason: 'authorizationChanged';
} | {
    reason: 'workspaceChanged';
} | {
    reason: 'connected' | 'reconnected' | 'focus';
};
/** Callback invoked with coalesced realtime change events. */
export type ChangeListener = (event: ChangeEvent) => void;
export interface ChangesManagerOptions {
    connect: (path: string, signal: AbortSignal) => Promise<Response>;
    renew: () => Promise<boolean>;
    isAuthenticated: () => boolean;
    getToken?: () => string | undefined;
    getGeneration: () => number;
    onError?: (error: ApiError) => void;
}
/**
 * Coordinates the single shared `/events/stream` runtime connection and delivers filtered,
 * burst-coalesced `ChangeEvent` notifications to registered subscribers.
 */
export declare function createChangesSubscription(options: ChangesManagerOptions): {
    subscribe(filter: ChangeFilter, listener: ChangeListener): () => void;
    onSessionEnded(): void;
    onSessionActive(accountChanged: boolean): void;
    close(): void;
};
