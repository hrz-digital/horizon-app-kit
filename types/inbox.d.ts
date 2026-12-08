import { ApiError } from './errors.js';
import type { HumanInteractionType } from './interactions.js';
import type { DataScope } from './records.js';
/** Kind of notification returned by the Installation inbox API. */
export type NotificationKind = 'process' | 'human-interaction' | 'profile-feedback';
/** HTTP action link attached to a notification or embedded Human Interaction. */
export interface NotificationLink {
    method: string;
    href: string;
}
/** Business Instance target referenced by a notification. */
export interface NotificationTarget {
    structureCode: string;
    instanceCode: string;
    structureLabel?: Record<string, string>;
    label: string | Record<string, string>;
}
/** Embedded Human Interaction state carried by a notification item. */
export interface NotificationHumanInteraction {
    id: string;
    type: HumanInteractionType;
    state: 'pending' | 'answered' | 'cancelled' | 'reassigned' | (string & {});
    waiting: boolean;
    dueAt?: string;
    overdue: boolean;
    options?: string[];
    respond?: NotificationLink;
    answeredAt?: string;
    answer?: string;
    comment?: string;
    responder?: string;
    responsibleUsers?: string[];
    [member: string]: unknown;
}
/** One feedback contribution inside a `profile-feedback` notification. */
export interface ProfileFeedbackContribution {
    definition: string;
    label: Record<string, string>;
    text: string;
    facts: string[];
    comparedWith?: string;
}
/** Provenance metadata for a `profile-feedback` notification. */
export interface ProfileFeedbackProvenance {
    occasion: 'opening' | 'follow-up';
    localDate: string;
    definitions: string[];
    greeting: string;
    contributions: ProfileFeedbackContribution[];
    failed: Array<{
        definition: string;
        label: Record<string, string>;
    }>;
}
/** A Notification item, preserving the shape sent by the Installation API. */
export interface Notification {
    id: string;
    kind: NotificationKind;
    processInstanceId: string;
    operationInstanceId: string;
    dataScope: DataScope;
    metadataContext: {
        type: string;
        workspace?: string;
    };
    subject: string;
    htmlBody: string;
    createdAt: string;
    readAt: string | null;
    links?: Record<string, NotificationLink>;
    humanInteractionType?: HumanInteractionType;
    humanInteraction?: NotificationHumanInteraction;
    target?: NotificationTarget;
    contentUnavailable?: boolean;
    profileFeedback?: ProfileFeedbackProvenance;
    [member: string]: unknown;
}
/** Shared notification inbox snapshot delivered to `subscribeToInbox` listeners. */
export interface InboxSnapshot {
    items: Notification[];
    unreadCount: number;
    waitingCount: number;
    overdueCount: number;
    /** Present when the latest inbox fetch or SSE stream encountered an error. */
    error?: ApiError;
}
/** Callback invoked immediately with the current `InboxSnapshot` and on subsequent updates. */
export type InboxListener = (snapshot: InboxSnapshot) => void;
export interface InboxManagerOptions {
    fetchInbox: () => Promise<unknown>;
    connect: (path: string, signal: AbortSignal) => Promise<Response>;
    renew: () => Promise<boolean>;
    isAuthenticated: () => boolean;
    getToken?: () => string | undefined;
    getGeneration: () => number;
}
/**
 * Coordinates the single shared inbox snapshot, `/notifications` coalesced reader,
 * and `/notifications/stream` SSE subscription for `horizon.subscribeToInbox`.
 */
export declare function createInboxSubscription(options: InboxManagerOptions): {
    subscribe(listener: InboxListener): () => void;
    onSessionEnded(): void;
    onSessionActive(accountChanged: boolean): void;
    close(): void;
};
