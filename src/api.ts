import type { RequestOptions } from './client'

/** The client's authenticated calls: what every operation on Business Data is built on. */
export interface Api {
  get<T = unknown>(path: string, options?: RequestOptions): Promise<T>
  post<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>
  put<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>
  patch<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T>
  delete<T = unknown>(path: string, options?: RequestOptions): Promise<T>
  request(path: string, init?: RequestInit): Promise<Response>
}

/** What every operation on Business Data accepts. */
export interface CallOptions {
  signal?: AbortSignal
}
