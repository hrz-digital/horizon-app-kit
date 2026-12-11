/** Where the screens' data comes from: the mock Installation, or the Installation API. */
export type DataMode = 'mock' | 'core'

export interface DataModeSwitch {
  /** The mode this page runs in. It changes only with a reload. */
  readonly current: DataMode
  /**
   * Signs the User out, remembers the mode and reloads the page, so the other mode always asks
   * for a new sign-in. Give the client in use. Every other tab of the application reloads too.
   */
  select(mode: DataMode, client: { logout(): Promise<void> }): Promise<void>
}

export interface DataModeOptions {
  /** Where the choice is kept in `localStorage`, such as `orders-data-mode`. */
  key: string
  /** The mode of a browser that has not chosen. `mock` by default, which touches nothing. */
  initial?: DataMode
}

/**
 * Lets a testing build offer both modes. Create it only in builds that may contain the mock:
 * a production build has no switch.
 */
export function createDataModeSwitch({ key, initial = 'mock' }: DataModeOptions): DataModeSwitch {
  const saved = globalThis.localStorage?.getItem(key)
  // An emailed password link belongs to the Installation. Read before `takeSetupToken` removes it.
  const passwordLink = globalThis.location?.hash.startsWith('#setup=')
  const current: DataMode = passwordLink ? 'core' : saved === 'mock' || saved === 'core' ? saved : initial
  if (passwordLink) globalThis.localStorage?.setItem(key, current)

  globalThis.window?.addEventListener?.('storage', (event) => {
    if (event.key === key && event.newValue !== current) globalThis.location.reload()
  })

  return {
    current,
    async select(mode, client) {
      if (mode === current) return
      // The session ends in this browser even when the server cannot be reached.
      await client.logout().catch(() => {})
      globalThis.localStorage.setItem(key, mode)
      globalThis.location.reload()
    },
  }
}
