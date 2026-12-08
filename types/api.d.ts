import type { RequestOptions } from './client.js';
/** The client's authenticated calls: what every operation on Business Data is built on. */
export interface Api {
    /** Sends an authenticated `GET` request and parses the JSON body, or `undefined` when empty. */
    get<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
    /** Sends an authenticated `POST` request and parses the JSON body, or `undefined` when empty. */
    post<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
    /** Sends an authenticated `PUT` request and parses the JSON body, or `undefined` when empty. */
    put<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
    /** Sends an authenticated `PATCH` request and parses the JSON body, or `undefined` when empty. */
    patch<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
    /** Sends an authenticated `DELETE` request and parses the JSON body, or `undefined` when empty. */
    delete<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
    /**
     * An authenticated call that returns the `Response`, for downloads or response headers.
     * An expired access token is renewed once. Use `get`, `post`, `put`, `patch`, or `delete` for JSON.
     */
    request(path: string, init?: RequestInit): Promise<Response>;
}
/**
 * Sends file bytes to, or fetches them from, an address the API handed out: relative to the
 * API's origin or on a storage host. It never carries the access token or cookies.
 */
export type Transfer = (href: string, init: RequestInit) => Promise<Response>;
/** What every operation on Business Data accepts. */
export interface CallOptions {
    /** Cancels the operation when aborted; rejects with the signal's reason. */
    signal?: AbortSignal;
}
