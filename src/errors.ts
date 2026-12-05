/** One validation problem the API reports against a request. */
export interface ApiIssue {
  path: string
  code: string
  message: string
}

/** Every failure of a call to the Installation API. Decide what to show by `code`. */
export class ApiError extends Error {
  override readonly name = 'ApiError'
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: ApiIssue[] = [],
    readonly correlationId?: string,
    /** How long the API asked the client to wait before retrying. */
    readonly retryAfterMs?: number,
  ) {
    super(message)
  }
}

/**
 * What a failed step rejects with: the abort reason once the signal has aborted, an ApiError
 * or an abort error as it is, and otherwise `otherwise`.
 */
export function rejection(cause: unknown, signal: AbortSignal | null | undefined, otherwise: ApiError): unknown {
  if (signal?.aborted) return signal.reason
  if (cause instanceof ApiError || (cause instanceof Error && cause.name === 'AbortError')) return cause
  return otherwise
}

/** The API could not be reached, or a gateway answered for it. */
export function unreachable(status = 0): ApiError {
  return new ApiError(status, 'server_unreachable', 'The server could not be reached.')
}

export async function apiError(response: Response): Promise<ApiError> {
  const seconds = Number(response.headers.get('Retry-After'))
  const retryAfterMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined
  let error: Record<string, unknown> | undefined
  try {
    error = ((await response.json()) as { error?: Record<string, unknown> }).error
  } catch {
    if ([502, 503, 504].includes(response.status)) return unreachable(response.status)
  }
  return new ApiError(
    response.status,
    typeof error?.code === 'string' ? error.code : 'request_failed',
    typeof error?.message === 'string' ? error.message : 'The request failed.',
    Array.isArray(error?.issues) ? (error.issues as ApiIssue[]) : [],
    typeof error?.correlationId === 'string' ? error.correlationId : undefined,
    retryAfterMs,
  )
}
