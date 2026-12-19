import type { MockContext, MockDefinition, MockRecord, MockStructure, MockUser } from './types.js';
/** A refusal the mock answers as the API would: the client rejects with an `ApiError` of this code. */
export declare class MockError extends Error {
    readonly code: string;
    readonly status: number;
    readonly issues: {
        path: string;
        code: string;
        message: string;
    }[];
    readonly name = "MockError";
    constructor(code: string, message: string, status?: number, issues?: {
        path: string;
        code: string;
        message: string;
    }[]);
}
export declare const notFound: () => MockError;
export interface MockAsset {
    assetId: string;
    structure: string;
    record: string;
    field: string;
    fileName: string;
    contentType: string;
    size: number;
    checksum: string;
    version: number;
    data: string;
}
export interface State {
    /** The signed-in User's code: the stand-in for the refresh cookie, shared by every tab. */
    session?: string;
    records: Record<string, MockRecord[]>;
    assets: MockAsset[];
    runs: Record<string, string>;
    sequence: number;
    /** The last change, which other tabs announce to their subscribers. */
    changes: {
        structureCode: string;
        instanceCode: string;
        kind: string;
    }[];
    /** Per-notification read/deleted overrides applied to `definition.notifications`. */
    notificationState?: Record<string, {
        readAt?: string | null;
        deleted?: boolean;
    }>;
}
export declare const now: () => string;
export declare function memoryStorage(): NonNullable<MockDefinition['storage']>;
/** Puts a file Field's value on its record as the API sends it: one file, or a list. */
export declare function setFileValue(definition: MockStructure, state: State, structure: string, record: MockRecord, field: string): {
    history: never[];
    download: {
        method: string;
        href: string;
    };
    assetId: string;
    fileName: string;
    contentType: string;
    size: number;
    checksum: string;
    version: number;
}[];
/** The state is read for each request and saved after it, so every tab sees the same data. */
export declare function createStore(definition: MockDefinition): {
    key: string;
    load(): State;
    save(state: State): void;
    reset: () => void;
};
export declare function structureOf(definition: MockDefinition, code: string): MockStructure;
export declare function contextOf(definition: MockDefinition, state: State, user: MockUser): MockContext;
