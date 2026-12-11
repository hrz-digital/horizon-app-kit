import type { Api, CallOptions } from './api'
import { ApiError } from './errors'
import { apiPath } from './path'

/** A Workspace the signed-in User can test in. */
export interface Workspace {
  code: string
  /** The name by locale. */
  label: Record<string, string>
  color: string
  status: string
}

/**
 * The Workspace the signed-in User works in. The Installation keeps the choice with the User,
 * so it applies in every tab and application, and nothing about it goes into the address.
 */
export interface WorkspaceOperations {
  /** The Workspaces the User belongs to that can still be selected. */
  list(options?: CallOptions): Promise<Workspace[]>
  /** The code of the selected Workspace, or `undefined` on Published. */
  current(options?: CallOptions): Promise<string | undefined>
  /** Selects a Workspace for the User. One the User cannot select rejects with `validation_failed`. */
  select(code: string, options?: CallOptions): Promise<void>
  /** Returns the User to Published. */
  leave(options?: CallOptions): Promise<void>
  /** Calls the listener after `select` or `leave`, in this tab or another. Returns a function that stops it. */
  onChange(listener: () => void): () => void
}

type Context = { type: 'published' } | { type: 'workspace'; workspace: string }

const closedStatuses = ['publishing', 'published', 'cancelled']

export function workspaceOperations(
  api: Api,
  userCode: () => string | undefined,
  /** The code given to `createHorizonClient`, which overrides the saved choice. */
  fixed: string | undefined,
  changed: () => void,
  listeners: Set<() => void>,
): WorkspaceOperations {
  function contextPath() {
    const code = userCode()
    if (!code) throw new ApiError(0, 'not_signed_in', 'Sign in before using Workspaces.')
    return apiPath`/users/${code}/metadata-context`
  }

  async function save(context: Context, signal: AbortSignal | undefined) {
    if (fixed) throw new ApiError(0, 'workspace_fixed', 'This client was created for one Workspace.')
    await api.patch(contextPath(), context, { signal })
    changed()
  }

  return {
    async list({ signal }: CallOptions = {}) {
      const { items } = await api.get<{ items: Workspace[] }>('/workspaces', { signal })
      // Only these members: the rest of the answer is not for the application.
      return items
        .filter((item) => !closedStatuses.includes(item.status))
        .map(({ code, label, color, status }) => ({ code, label, color, status }))
    },

    async current({ signal }: CallOptions = {}) {
      if (fixed) return fixed
      const context = await api.get<Context>(contextPath(), { signal })
      return context.type === 'workspace' ? context.workspace : undefined
    },

    async select(code: string, { signal }: CallOptions = {}) {
      await save({ type: 'workspace', workspace: code }, signal)
    },

    async leave({ signal }: CallOptions = {}) {
      await save({ type: 'published' }, signal)
    },

    onChange(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
