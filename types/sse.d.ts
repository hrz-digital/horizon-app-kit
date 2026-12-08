/** A parsed Server-Sent Event. */
export interface SseEvent {
    event: string;
    data: string;
}
/**
 * Incremental SSE parser supporting fragmented lines, CRLF/CR/LF endings, UTF-8 BOM,
 * comments, multi-line `data:` fields, and multiple events per chunk. Unsupported
 * fields are ignored.
 */
export declare function createSseParser(onEvent: (event: SseEvent) => void): {
    push(chunk: Uint8Array): void;
    end(): void;
};
