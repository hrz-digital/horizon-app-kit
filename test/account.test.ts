import { describe, expect, it } from 'vitest'
import { fakeApi, setup, signIn, user } from './setup'
import { createHorizonClient, type HorizonUser } from '../src'

const own = 'GET /users/USR1'
const patch = 'PATCH /users/USR1'
const authentication = 'PUT /users/USR1/authentication'
const uploads = 'POST /business/instances/user/USR1/assets/avatar/uploads'
const refusal = (status: number, code: string) => ({ status, body: { error: { code, message: code } } })
const read = (avatar?: object) => ({ body: { ...user, revision: 7, fields: { ...user.fields, avatar }, authentication: { method: 'local' } } })
const image = () => new File(['abc'], 'me.png', { type: 'image/png' })

async function signedIn(routes: Parameters<typeof setup>[0]) {
  const all = structuredClone(signIn) as Parameters<typeof setup>[0]
  for (const [route, replies] of Object.entries(routes)) all[route] = [...(all[route] ?? []), ...replies]
  const made = setup(all)
  await made.client.login('ana', 'secret')
  made.calls.length = 0
  return made
}

describe('account', () => {
  it('says whether the User has a local password', async () => {
    for (const [authentication, expected] of [[{ method: 'local' }, true], [{ method: 'oidc' }, false], [{ method: 'google' }, false], [null, false]] as const) {
      const { client } = setup({ ...structuredClone(signIn), [own]: [{ body: { ...user, authentication } }] })
      expect((await client.login('ana', 'secret')).hasLocalPassword).toBe(expected)
    }
  })

  it('changes preferences with the revision read just before, and tells listeners', async () => {
    const changed = { ...user, revision: 8, fields: { ...user.fields, locale: 'pt' } }
    const { client, calls } = await signedIn({ [own]: [read()], [patch]: [{ body: changed }] })
    const seen: (HorizonUser | undefined)[] = []
    client.onUserChange((value) => seen.push(value))
    const members = { locale: 'pt', privilege: 'hsa' }
    expect((await client.account.updatePreferences(members)).locale).toBe('pt')
    expect(calls.map((call) => call.route)).toEqual([own, patch])
    expect(calls[1]!.headers.get('If-Match')).toBe('"7"')
    expect(JSON.parse(calls[1]!.body as string)).toEqual({ fields: { locale: 'pt' } })
    expect(client.user?.locale).toBe('pt')
    expect(seen.map((value) => value?.locale)).toEqual(['pt'])
  })

  it('keeps the User when the change is refused', async () => {
    const { client } = await signedIn({ [own]: [read()], [patch]: [refusal(409, 'user_conflict')] })
    await expect(client.account.updatePreferences({ name: 'Bia' })).rejects.toMatchObject({ code: 'user_conflict' })
    expect(client.user?.name).toBe('Ana')
  })

  it('signs out after changing the password', async () => {
    const { client, calls } = await signedIn({ [authentication]: [{ body: user }], 'POST /auth/logout': [{ status: 204 }] })
    const seen: unknown[] = []
    client.onUserChange((value) => seen.push(value))
    await client.account.changePassword('old-secret', 'new-secret')
    expect(calls.map((call) => call.route)).toEqual([authentication, 'POST /auth/logout'])
    expect(JSON.parse(calls[0]!.body as string)).toEqual({ method: 'local', currentPassword: 'old-secret', password: 'new-secret' })
    expect(client.user).toBeUndefined()
    expect(seen).toEqual([undefined])
  })

  it('has changed the password even when the sign-out cannot reach the server', async () => {
    const { client } = await signedIn({ [authentication]: [{ body: user }] })
    await client.account.changePassword('old-secret', 'new-secret')
    expect(client.user).toBeUndefined()
  })

  it.each([[403, 'invalid_current_password'], [422, 'password_policy_failed']])('stays signed in when the API answers %i %s', async (status, code) => {
    const { client, calls } = await signedIn({ [authentication]: [refusal(status, code)] })
    await expect(client.account.changePassword('old-secret', 'new')).rejects.toMatchObject({ status, code })
    expect(client.user?.code).toBe('USR1')
    expect(calls).toHaveLength(1)
  })

  it('refuses every call when nobody is signed in', async () => {
    const { fetch, apiUrl, calls } = fakeApi({})
    const { account } = createHorizonClient({ apiUrl, fetch })
    const attempts = [
      account.updatePreferences({ name: 'Ana' }),
      account.changePassword('old', 'new'),
      account.setAvatar(image()),
      account.removeAvatar(),
      account.avatar(),
    ]
    for (const attempt of attempts) await expect(attempt).rejects.toMatchObject({ code: 'authentication_required' })
    expect(calls).toEqual([])
  })

  it('uploads the avatar to the own User', async () => {
    const storage = 'https://files.example.test/a'
    const { client, calls } = await signedIn({
      [uploads]: [{ status: 201, body: { uploadId: 'upl_1', upload: { method: 'PUT', href: storage, headers: {} }, complete: { method: 'POST', href: '/business/asset-uploads/upl_1/complete' } } }],
      [`PUT ${storage}`]: [{ raw: '' }],
      'POST /business/asset-uploads/upl_1/complete': [{ body: { asset: { assetId: 'AST1' }, instanceRevision: 8 } }],
    })
    await client.account.setAvatar(image())
    expect(calls.map((call) => call.route)).toEqual([uploads, `PUT ${storage}`, 'POST /business/asset-uploads/upl_1/complete'])
    expect(JSON.parse(calls[0]!.body as string)).toMatchObject({ intent: 'replace', fileName: 'me.png', contentType: 'image/png', size: 3 })
  })

  it('gives the API error when the Installation has no avatar Field', async () => {
    const { client } = await signedIn({ [uploads]: [refusal(404, 'not_found')] })
    await expect(client.account.setAvatar(image())).rejects.toMatchObject({ code: 'not_found' })
  })

  it('reads the avatar', async () => {
    const download = 'GET /business/assets/AST1/download'
    const { client } = await signedIn({ [own]: [read({ assetId: 'AST1', version: 2 })], [download]: [{ raw: 'abc', headers: { 'Content-Type': 'image/png' } }] })
    expect(await (await client.account.avatar())!.text()).toBe('abc')
  })

  it.each([[undefined], [{ assetId: 'AST1', version: 2, state: 'deleted' }]])('has no avatar with %j', async (avatar) => {
    const { client, calls } = await signedIn({ [own]: [read(avatar), read(avatar)] })
    expect(await client.account.avatar()).toBeUndefined()
    await client.account.removeAvatar()
    expect(calls.map((call) => call.route)).toEqual([own, own])
  })

  it('deletes the avatar, and reports a refusal', async () => {
    const remove = 'DELETE /business/assets/AST1'
    const avatar = { assetId: 'AST1', version: 2 }
    const { client } = await signedIn({ [own]: [read(avatar), read(avatar)], [remove]: [{ body: {} }, refusal(403, 'permission_denied')] })
    await client.account.removeAvatar()
    await expect(client.account.removeAvatar()).rejects.toMatchObject({ code: 'permission_denied' })
  })
})
