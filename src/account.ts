import type { Api, CallOptions, Transfer } from './api'
import type { HorizonUser } from './client'
import { ApiError } from './errors'
import { assetOperations, fileOperations, type UploadResult } from './files'
import { apiPath } from './path'

/** The User as `GET /users/{user}` sends it, as far as the kit reads it. */
export interface UserAnswer {
  instanceCode: string
  revision: number
  fields: {
    name: string
    email: string
    locale?: string
    timezone?: string
    test_user?: boolean
    avatar?: { assetId: string; version: number; state?: string } | null
  }
  authentication?: { method?: string } | null
  authorizationProfile?: HorizonUser['profile']
}

export function toUser(answer: UserAnswer): HorizonUser {
  return {
    code: answer.instanceCode,
    name: answer.fields.name,
    email: answer.fields.email,
    locale: answer.fields.locale,
    timezone: answer.fields.timezone,
    testUser: answer.fields.test_user,
    hasLocalPassword: answer.authentication?.method === 'local',
    profile: answer.authorizationProfile ?? undefined,
  }
}

/** What a User may change about themselves. A member that is left out stays as it is. */
export interface Preferences {
  name?: string
  /** One of the `availableLocales` of `loginConfig()`. */
  locale?: string
  /** An IANA time zone, such as `Europe/Lisbon`, among those the Installation's Users may choose. */
  timezone?: string
}

/** Options for uploading an avatar. */
export interface AvatarOptions extends CallOptions {
  /** The name to save. A File brings its own; a Blob needs one. */
  fileName?: string
}

/**
 * The signed-in User's own account. Every call rejects with `authentication_required` when nobody
 * is signed in.
 */
export interface AccountOperations {
  /**
   * Changes the signed-in User's name, locale or time zone, then updates `user` and calls the
   * `onUserChange` listeners. Rejects with `user_conflict` when the User changed meanwhile.
   */
  updatePreferences(preferences: Preferences, options?: CallOptions): Promise<HorizonUser>
  /**
   * Changes the local password. The Installation then ends every session of the User, so the client
   * signs out, here and in other tabs: sign in again with the new password. A refusal, such as
   * `invalid_current_password` or `password_policy_failed`, leaves the User signed in.
   */
  changePassword(currentPassword: string, newPassword: string, options?: CallOptions): Promise<void>
  /**
   * Replaces the User's avatar with a PNG, JPEG or WebP image of up to 2,000,000 bytes.
   * Needs an Installation whose Users have the `avatar` Field.
   */
  setAvatar(file: File, options?: AvatarOptions): Promise<UploadResult>
  /** The same for a `Blob`, such as a cropped image, with the name to save it under. */
  setAvatar(file: Blob, options: AvatarOptions & { fileName: string }): Promise<UploadResult>
  /** Deletes the User's avatar, recoverably. Does nothing when there is none. */
  removeAvatar(options?: CallOptions): Promise<void>
  /**
   * The contents of the User's avatar, or `undefined` when there is none. Make an object URL to show
   * it, and revoke the URL when done.
   */
  avatar(options?: CallOptions): Promise<Blob | undefined>
}

/** What the account operations need from the client's session. */
export interface AccountSession {
  user(): HorizonUser | undefined
  /** Advances with each sign-in and sign-out. */
  generation(): number
  /** Shows a newer read of the signed-in User, unless a sign-in or sign-out began meanwhile. */
  update(user: HorizonUser, attempt: number): void
  /** Signs out when this User is still the signed-in one. Never rejects. */
  end(code: string): Promise<void>
}

export function accountOperations(api: Api, transfer: Transfer, session: AccountSession): AccountOperations {
  function own(): string {
    const code = session.user()?.code
    if (code === undefined) throw new ApiError(0, 'authentication_required', 'Sign in first.')
    return code
  }

  const read = (code: string, signal?: AbortSignal) => api.get<UserAnswer>(apiPath`/users/${code}`, { signal })

  /** The avatar Field value, unless there is no file to show. */
  async function held(signal?: AbortSignal) {
    const { avatar } = (await read(own(), signal)).fields
    return avatar && avatar.state !== 'deleted' ? avatar : undefined
  }

  function setAvatar(file: File, options?: AvatarOptions): Promise<UploadResult>
  function setAvatar(file: Blob, options: AvatarOptions & { fileName: string }): Promise<UploadResult>
  async function setAvatar(file: Blob, { fileName, signal }: AvatarOptions = {}): Promise<UploadResult> {
    // The overload of `upload` for a Blob also serves a File: without a name it takes the File's.
    return fileOperations(api, transfer, 'user').upload(own(), 'avatar', file, { fileName: fileName!, signal })
  }

  return {
    async updatePreferences({ name, locale, timezone }, { signal } = {}) {
      const code = own()
      const attempt = session.generation()
      const { revision } = await read(code, signal)
      const answer = await api.patch<UserAnswer>(
        apiPath`/users/${code}`,
        { fields: { name, locale, timezone } },
        { ifMatch: `"${revision}"`, signal },
      )
      const user = toUser(answer)
      session.update(user, attempt)
      return user
    },

    async changePassword(currentPassword, newPassword, { signal } = {}) {
      const code = own()
      await api.put(apiPath`/users/${code}/authentication`, { method: 'local', currentPassword, password: newPassword }, { signal })
      await session.end(code)
    },

    setAvatar,

    async removeAvatar({ signal } = {}) {
      const avatar = await held(signal)
      if (avatar) await assetOperations(api, transfer).deleteFile(avatar.assetId, { signal })
    },

    async avatar({ signal } = {}) {
      const avatar = await held(signal)
      return avatar && (await assetOperations(api, transfer).download(avatar.assetId, { signal })).blob
    },
  }
}
