/** One validation problem the API reports against a request. */
export interface ApiIssue {
    /** Request field or dot-separated path the issue refers to. */
    path: string;
    /** Machine-readable issue code from the API. */
    code: string;
    /** Human-readable description of the issue. */
    message: string;
}
/** Every failure of a call to the Installation API. Decide what to show by `code`. */
export declare class ApiError extends Error {
    /** HTTP status code, or `0` for client-side / network failures. */
    readonly status: number;
    /** Machine-readable API or SDK error code (e.g. `validation_failed`, `conflict`, `invalid_response`). */
    readonly code: string;
    /** Field-level validation issues reported by the API, if any. */
    readonly issues: ApiIssue[];
    /** Server correlation identifier for support/debugging, when returned. */
    readonly correlationId?: string | undefined;
    /** How long the API asked the client to wait before retrying, in milliseconds. */
    readonly retryAfterMs?: number | undefined;
    readonly name = "ApiError";
    constructor(
    /** HTTP status code, or `0` for client-side / network failures. */
    status: number, 
    /** Machine-readable API or SDK error code (e.g. `validation_failed`, `conflict`, `invalid_response`). */
    code: string, message: string, 
    /** Field-level validation issues reported by the API, if any. */
    issues?: ApiIssue[], 
    /** Server correlation identifier for support/debugging, when returned. */
    correlationId?: string | undefined, 
    /** How long the API asked the client to wait before retrying, in milliseconds. */
    retryAfterMs?: number | undefined);
}
/**
 * What a failed step rejects with: the abort reason once the signal has aborted, an ApiError
 * or an abort error as it is, and otherwise `otherwise`.
 */
export declare function rejection(cause: unknown, signal: AbortSignal | null | undefined, otherwise: ApiError): unknown;
/** The API could not be reached, or a gateway answered for it. */
export declare function unreachable(status?: number): ApiError;
export declare function apiError(response: Response): Promise<ApiError>;
