import { type AccountOperations } from './account.js';
import type { Api } from './api.js';
import { type ProcessOperations } from './actions.js';
import { type AssetOperations } from './files.js';
import { type InboxListener, type NotificationOperations, type ProfileFeedbackListener } from './inbox.js';
import { type InteractionOperations } from './interactions.js';
import { type ChangeFilter, type ChangeListener } from './realtime.js';
import { type StructureHandle } from './structure.js';
import { type WorkspaceOperations } from './workspaces.js';
/** The signed-in User. */
export interface HorizonUser {
    code: string;
    name: string;
    email: string;
    locale?: string;
    timezone?: string;
    /** The Test User flag from the User's Fields. */
    testUser?: boolean;
    /** Whether this User has a local password to change: `false` for one who signs in with Google or Microsoft. */
    hasLocalPassword: boolean;
    /** The Authorization Profile that grants this User's access, when there is one. */
    profile?: {
        code: string;
        label: Record<string, string>;
    };
}
/** What a sign-in page may read before anyone is signed in. */
export interface LoginConfig {
    installation: {
        label: string;
        customerLabel?: string;
    };
    userMethods: string[];
    passwordSetup: {
        available: boolean;
    };
    defaultLocale: string;
    availableLocales: string[];
}
/** Per-request options for low-level `Api` calls (`get`, `post`, `put`, `patch`, `delete`). */
export interface RequestOptions {
    /** Cancels the request when aborted; rejects with the signal's reason. */
    signal?: AbortSignal;
    /** The ETag or revision the change is based on. */
    ifMatch?: string;
}
/** Configuration for `createHorizonClient`. */
export interface HorizonClientOptions {
    /** The HTTPS origin of the Installation API. */
    apiUrl: string;
    /** The code of the Workspace to preview on Installation API requests. */
    workspace?: string;
    /** Replaces the global fetch, for tests. */
    fetch?: typeof fetch;
}
/**
 * A client of one Installation API for a browser application. Keeps the access token in memory,
 * shares session state across tabs, and provides Structure, Process, Interaction, Asset, realtime, and inbox APIs.
 */
export interface HorizonClient extends Api, ProcessOperations, AssetOperations {
    /** The operations on the Business Instances of one Structure. `F` optionally describes its Fields. */
    structure<F extends object = Record<string, unknown>>(code: string): StructureHandle<F>;
    /** The operations on Human Interactions by id. */
    interaction: InteractionOperations;
    /** The operations on the signed-in User's notifications and Profile Feedback visits. */
    notifications: NotificationOperations;
    /** The signed-in User's own preferences, password and avatar. */
    account: AccountOperations;
    /** The Workspaces the signed-in User can test in, and the selected one. */
    workspaces: WorkspaceOperations;
    /** The signed-in User, if any. */
    readonly user: HorizonUser | undefined;
    /** Calls the listener whenever the User signs in or out, here or in another tab. Returns a function that stops it. */
    onUserChange(listener: (user: HorizonUser | undefined) => void): () => void;
    /** Reads the sign-in capabilities and locales configured for the Installation before signing in. */
    loginConfig(): Promise<LoginConfig>;
    /** Signs a User in with a local username and password and returns the signed-in User. */
    login(username: string, password: string): Promise<HorizonUser>;
    /** Subscribes to best-effort runtime change notices over a shared authenticated `/events/stream` SSE connection. */
    subscribeToChanges(filter: ChangeFilter, listener: ChangeListener): () => void;
    /** Subscribes to the signed-in User's notification inbox over a shared snapshot and `/notifications/stream` SSE connection. */
    subscribeToInbox(listener: InboxListener): () => void;
    /** Subscribes to the signed-in User's Profile Feedback briefings over the Published inbox stream and reports active visits. */
    subscribeToProfileFeedback(listener: ProfileFeedbackListener): () => void;
    /** Resumes the session after a reload using the refresh cookie. Resolves `false` when nobody is signed in. */
    restore(): Promise<boolean>;
    /** Signs the current User out across tabs and ends active streams. */
    logout(): Promise<void>;
    /** Asks for a first access or password reset link. The API answers the same for any address. */
    requestPasswordLink(email: string): Promise<void>;
    /** Sets the password with the token of an emailed link. It does not sign the User in. */
    setPassword(setupToken: string, password: string): Promise<void>;
    /** Stops active realtime and inbox streams, user change listeners, and the cross-tab channel. */
    close(): void;
}
/**
 * A client of one Installation API for a browser application. The access token stays in
 * memory; the session survives a reload through the refresh cookie the API sets for the
 * application's registered origin. Create one client per application.
 */
export declare function createHorizonClient(options: HorizonClientOptions): HorizonClient;
