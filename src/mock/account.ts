import type { Request } from './data'
import { MockError, notFound, type MockAccount } from './store'
import type { MockUser } from './types'

/** The shortest new password the demonstration accepts. An Installation has its own policy. */
const minPasswordLength = 8

async function digest(user: MockUser, password: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${user.code}:${password}`))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function passwordMatches(user: MockUser, account: MockAccount | undefined, password: unknown): Promise<boolean> {
  if (typeof password !== 'string') return false
  return account?.password ? account.password === (await digest(user, password)) : user.password === password
}

/** The digest to keep for a new password, after the checks the API makes. */
export async function newPassword(user: MockUser, account: MockAccount | undefined, body: Record<string, unknown>): Promise<string> {
  if (user.localPassword === false || !(await passwordMatches(user, account, body.currentPassword))) {
    throw new MockError('invalid_current_password', 'Current credential is invalid.', 403)
  }
  if (typeof body.password !== 'string' || body.password.length < minPasswordLength) {
    throw new MockError('password_policy_failed', 'New password does not satisfy current Platform Setup policy.')
  }
  return digest(user, body.password)
}

function own(request: Request, code: string): MockUser {
  if (code !== request.context.user.code) throw notFound()
  return request.context.user
}

export const revisionOf = (request: Request) => request.state.accounts?.[request.context.user.code]?.revision ?? 1

/** Records a change to the signed-in User and returns the new revision. */
export function changeAccount(request: Request, change: MockAccount): number {
  const revision = revisionOf(request) + 1
  request.state.accounts ??= {}
  request.state.accounts[request.context.user.code] = { ...request.state.accounts[request.context.user.code], ...change, revision }
  return revision
}

export function readUser(request: Request, code: string) {
  const user = own(request, code)
  const { name = user.name, locale, timezone } = request.state.accounts?.[code] ?? {}
  const avatar = request.state.assets.find((asset) => asset.structure === 'user' && asset.record === code && asset.field === 'avatar')
  return {
    instanceCode: code,
    revision: revisionOf(request),
    fields: {
      name,
      email: user.email,
      locale,
      timezone,
      avatar: avatar && { assetId: avatar.assetId, version: avatar.version },
    },
    authentication: { method: user.localPassword === false ? 'oidc' : 'local', loginEnabled: true },
    authorizationProfile: user.profile ? { code: user.profile, label: { en: user.profile } } : undefined,
  }
}

export function updateUser(request: Request, code: string) {
  own(request, code)
  if (request.headers.get('If-Match') !== `"${revisionOf(request)}"`) {
    throw new MockError('user_conflict', 'User revision, privilege, or state changed.', 409, [
      { path: 'revision', code: 'revision_mismatch', message: 'User state changed.' },
    ])
  }
  const { name, locale, timezone } = (request.body.fields ?? {}) as Record<string, string | undefined>
  if (name !== undefined && !name.trim()) {
    throw new MockError('validation_failed', 'The request is invalid.', 422, [{ path: 'fields.name', code: 'required', message: 'Name is required.' }])
  }
  changeAccount(request, JSON.parse(JSON.stringify({ name: name?.trim(), locale, timezone })))
  return readUser(request, code)
}
