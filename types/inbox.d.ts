import type { Api, CallOptions } from './api.js';
import { ApiError } from './errors.js';
import type { HumanInteractionType } from './interactions.js';
import type { DataScope } from './records.js';
import { type StreamSessionOptions } from './stream.js';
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
/** Options for reading or mutating notifications. */
export interface NotificationCallOptions extends CallOptions {
    /** Explicitly select the Published inbox while previewing a Workspace. */
    metadataContext?: 'published';
}
/** Options for listing a page of notifications. */
export interface NotificationListOptions extends NotificationCallOptions {
    /** Maximum number of items to return (server defaults to 50, max 100). */
    limit?: number;
    /** Zero-based offset into the inbox. */
    offset?: number;
}
/** One page of the signed-in User's notification inbox and its whole-inbox counts. */
export interface NotificationPage {
    items: Notification[];
    unreadCount: number;
    waitingCount: number;
    overdueCount: number;
}
/** A `profile-feedback` Notification with its provenance metadata guaranteed present. */
export interface ProfileFeedbackNotification extends Notification {
    kind: 'profile-feedback';
    profileFeedback: ProfileFeedbackProvenance;
}
/** Outcome of `POST /profile-feedback/visits`. */
export type ProfileFeedbackVisitOutcome = 'delivered' | 'follow-up-delivered' | 'already-delivered' | 'in-progress' | 'ineligible';
/** Per-definition outcome reported by a Profile Feedback visit. */
export interface ProfileFeedbackVisitDefinitionResult {
    code: string;
    outcome: 'included' | 'empty' | 'failed';
    errorCode?: string;
}
/** Reference to the Notification created or found by a Profile Feedback visit. */
export interface ProfileFeedbackVisitNotification {
    id: string;
    links: {
        read: NotificationLink;
    };
}
/** Response returned by `POST /profile-feedback/visits`. */
export interface ProfileFeedbackVisitResult {
    outcome: ProfileFeedbackVisitOutcome;
    localDate?: string;
    notification?: ProfileFeedbackVisitNotification;
    definitions?: ProfileFeedbackVisitDefinitionResult[];
}
/** Shared Profile Feedback snapshot delivered to `subscribeToProfileFeedback` listeners. */
export interface ProfileFeedbackSnapshot {
    items: ProfileFeedbackNotification[];
    unreadCount: number;
    /** The Notification delivered by this subscription's own active visit, once loaded from the inbox. */
    delivered?: ProfileFeedbackNotification;
    /** Outcome of the latest successful `POST /profile-feedback/visits` call. */
    lastVisit?: ProfileFeedbackVisitResult;
    /** Present when the latest inbox fetch or SSE stream encountered an error. */
    error?: ApiError;
}
/** Callback invoked immediately with the current `ProfileFeedbackSnapshot` and on subsequent updates. */
export type ProfileFeedbackListener = (snapshot: ProfileFeedbackSnapshot) => void;
/** Operations on the signed-in User's notifications and Profile Feedback visits. */
export interface NotificationOperations {
    /** Reads a page of the signed-in User's notification inbox. */
    list(options?: NotificationListOptions): Promise<NotificationPage>;
    /** Reads a single notification by id. */
    get(id: string, options?: NotificationCallOptions): Promise<Notification>;
    /** Marks a `process` or `profile-feedback` notification read or unread. */
    markRead(id: string, read?: boolean, options?: NotificationCallOptions): Promise<Notification>;
    /** Removes a `process` or `profile-feedback` notification from the User's inbox. */
    delete(id: string, options?: NotificationCallOptions): Promise<void>;
    /** Reports an active human visit so the Installation can deliver eligible Profile Feedback. */
    recordProfileFeedbackVisit(options?: CallOptions): Promise<ProfileFeedbackVisitResult>;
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
export interface InboxManagerOptions extends StreamSessionOptions {
    fetchInbox: () => Promise<unknown>;
}
export interface ProfileFeedbackManagerOptions extends StreamSessionOptions {
    fetchInbox: () => Promise<unknown>;
    recordVisit: () => Promise<ProfileFeedbackVisitResult>;
}
/** Creates `horizon.notifications` bound to the client API and optional local refresh callback. */
export declare function notificationOperations(api: Api, onMutated?: () => void): NotificationOperations;
/**
 * Coordinates the single shared inbox snapshot, `/notifications` coalesced reader,
 * and `/notifications/stream` SSE subscription for `horizon.subscribeToInbox`.
 */
export declare function createInboxSubscription(options: InboxManagerOptions): {
    subscribe(listener: InboxListener): () => void;
    refresh(): void;
    onSessionEnded(): void;
    onSessionActive(accountChanged: boolean): void;
    close(): void;
};
/**
 * Coordinates the shared Profile Feedback snapshot, `POST /profile-feedback/visits`
 * trigger, Published `/notifications?metadataContext=published` reader, and
 * `/notifications/stream?metadataContext=published` SSE subscription.
 */
export declare function createProfileFeedbackSubscription(options: ProfileFeedbackManagerOptions): {
    subscribe(listener: ProfileFeedbackListener): () => void;
    refresh(): void;
    onSessionEnded(): void;
    onSessionActive(accountChanged: boolean): void;
    close(): void;
};
