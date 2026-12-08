import type { Api, CallOptions } from './api.js';
import type { DataScope } from './records.js';
/** The record a Process Definition names in the context of a Human Interaction. It is fixed there, not taken from the run. */
export interface HumanInteractionContext {
    structureCode: string;
    instanceCode: string;
    relationCode?: string;
    relatedStructureCode?: string;
    relatedInstanceCode?: string;
}
/** Kind of Human Interaction request. */
export type HumanInteractionType = 'action' | 'approval' | 'review';
/** Named response values accepted across Human Interaction kinds. */
export type HumanInteractionChoice = 'done' | 'approved' | 'rejected' | 'revision' | 'denied';
/**
 * Payload sent to `horizon.interaction.respond`.
 * Supports `action` (`{}` or `{ value: 'done', comment? }`), `approval` (`{ value: 'approved' | 'rejected', comment? }`),
 * `review` (`{ value: 'approved', comment? }`, `{ value: 'revision' | 'denied', comment }` with nonblank `comment`, or `{ value: 'done', comment? }` for `revision` role),
 * and legacy request shapes.
 */
export type HumanInteractionResponse = {
    value?: 'done' | 'approved' | 'rejected';
    comment?: string;
} | {
    value: HumanInteractionChoice;
    comment: string;
} | {
    value: boolean;
} | {
    value: 'approved' | 'declined';
} | (Record<string, unknown> & {
    value?: never;
});
/** A Human Interaction, as the API sends it. Members of its `definition` that depend on the kind of request are not typed here. */
export interface HumanInteraction {
    id: string;
    processInstanceId: string;
    operationInstanceId: string;
    responsibleUsers?: string[];
    definition: {
        presentation: string;
        placement: 'assigned' | 'instanceAction';
        type?: HumanInteractionType;
        roles?: Record<string, unknown>;
        maxAttempts?: number;
        allowDeny?: boolean;
        notify?: boolean;
        shape?: 'done' | 'yesNo' | 'approvedDeclined' | 'inputs';
        inputs?: unknown[];
        deadline?: {
            afterSeconds: number;
            outcome: string;
        };
        context?: HumanInteractionContext;
        [member: string]: unknown;
    };
    state: 'pending' | 'answered' | 'cancelled' | 'reassigned' | (string & {});
    dataScope: DataScope;
    createdAt: string;
    answeredAt: string | null;
    response: unknown;
    responseSchema: {
        $ref: string;
    };
    links: Record<string, unknown>;
    dueAt: string | null;
    overdue: boolean;
    resolutionReason: string | null;
    assignmentChanged: boolean;
    role?: string;
    round?: number;
    responder?: string;
    performedBy?: {
        type: string;
        code: string;
    };
    onBehalfOf?: string;
    [member: string]: unknown;
}
/** Pending Human Interactions matched for one record and Process Definition. */
export interface PendingInteractions {
    items: HumanInteraction[];
}
/** Human Interaction queries scoped to one Structure. */
export interface StructureInteractionOperations {
    /**
     * The signed-in User's pending requests whose context names this record and whose run has
     * this Process Definition code. A request whose Process Definition names another record, or
     * none, in its context is not found. Any failed read rejects.
     */
    pendingInteractions(code: string, processDefinitionCode: string, options?: CallOptions): Promise<PendingInteractions>;
}
/** Operations on a single Human Interaction by id. */
export interface InteractionOperations {
    /**
     * Answers a Human Interaction. Sends `body` as given (default `{}`) to `POST /human-interactions/{id}/responses`
     * and resolves with the updated request.
     */
    respond(interactionId: string, body?: HumanInteractionResponse, options?: CallOptions): Promise<HumanInteraction>;
    /**
     * Reads the Human Interaction and returns `[]` immediately for `action`, or follows `responseSchema.$ref`
     * to return `properties.value.enum` for `approval` and `review` (including `['done']` when `role === 'revision'`).
     */
    choices(interactionId: string, options?: CallOptions): Promise<string[]>;
}
/** The Human Interactions that concern the records of one Structure. */
export declare function structureInteractionOperations(api: Api, structure: string): StructureInteractionOperations;
/** The operations on one Human Interaction, by its id. */
export declare function interactionOperations(api: Api): InteractionOperations;
