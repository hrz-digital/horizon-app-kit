import type { Api, CallOptions } from './api.js';
/** A Workspace the signed-in User can test in. */
export interface Workspace {
    code: string;
    /** The name by locale. */
    label: Record<string, string>;
    color: string;
    status: string;
}
/**
 * The Workspace the signed-in User works in. The Installation keeps the choice with the User,
 * so it applies in every tab and application, and nothing about it goes into the address.
 */
export interface WorkspaceOperations {
    /** The Workspaces the User belongs to that can still be selected. */
    list(options?: CallOptions): Promise<Workspace[]>;
    /** The code of the selected Workspace, or `undefined` on Published. */
    current(options?: CallOptions): Promise<string | undefined>;
    /** Selects a Workspace for the User. One the User cannot select rejects with `validation_failed`. */
    select(code: string, options?: CallOptions): Promise<void>;
    /** Returns the User to Published. */
    leave(options?: CallOptions): Promise<void>;
    /** Calls the listener after `select` or `leave`, in this tab or another. Returns a function that stops it. */
    onChange(listener: () => void): () => void;
}
export declare function workspaceOperations(api: Api, userCode: () => string | undefined,
/** The code given to `createHorizonClient`, which overrides the saved choice. */
fixed: string | undefined, changed: () => void, listeners: Set<() => void>): WorkspaceOperations;
