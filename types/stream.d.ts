import { ApiError } from './errors.js';
import { type SseEvent } from './sse.js';
export interface StreamSessionOptions {
    connect: (path: string, signal: AbortSignal) => Promise<Response>;
    renew: () => Promise<boolean>;
    isAuthenticated: () => boolean;
    getToken: () => string | undefined;
    getGeneration: () => number;
}
export interface EventStreamOptions extends StreamSessionOptions {
    path: string;
    onOpen: (isReconnect: boolean) => void;
    onEvent: (event: SseEvent) => void;
    onError?: (error: ApiError) => void;
    onFocus?: () => void;
    baseDelayMs?: number;
    maxDelayMs?: number;
    random?: () => number;
}
/** Parses an HTTP `Retry-After` header (seconds or HTTP-date) into milliseconds. */
export declare function parseRetryAfterMs(response: Response, now?: number): number | undefined;
/**
 * Shared resilient SSE connection lifecycle: single connection while active and authenticated,
 * 401 refresh via the client's deduplicated `renew()`, bounded jitter/backoff honoring
 * `Retry-After`, visible tab/focus wakeup, and immediate abort on stop.
 */
export declare function createEventStream(options: EventStreamOptions): {
    start(): void;
    stop(): void;
};
