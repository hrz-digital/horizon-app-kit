/**
 * Reads the token of an emailed first access or reset link, `/login#setup=<token>`, and removes
 * it from the address bar and the history. Call it once, before the router reads the address.
 */
export function takeSetupToken(location: Location = window.location, history: History = window.history): string | undefined {
  const match = /^#setup=([A-Za-z0-9_-]+)$/.exec(location.hash)
  if (!match) return undefined
  history.replaceState(history.state, '', location.pathname + location.search)
  return match[1]
}
