import { describe, expect, it } from 'vitest'
import { createHorizonClient } from '../src'
import { createMockInstallation } from '../src/mock'
import { memoryStorage } from '../src/mock/store'
import { setup, signIn } from './setup'

const context = '/users/USR1/metadata-context'
const entry = (code: string, status = 'draft') => ({ code, label: { en: code }, color: 'blue', status, users: [{ userCode: 'OTHER' }], changes: [{}] })

describe('Workspaces', () => {
  it('lists the Workspaces still open, without the other members of the answer', async () => {
    const { client } = setup({
      ...structuredClone(signIn),
      'GET /workspaces': [{ body: { items: [entry('a'), entry('b', 'published'), entry('c', 'cancelled'), entry('d', 'publishing')] } }],
    })
    await client.login('ana', 'secret')
    expect(await client.workspaces.list()).toEqual([{ code: 'a', label: { en: 'a' }, color: 'blue', status: 'draft' }])
  })

  it('reads, selects and leaves the saved Workspace, and tells listeners', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      [`GET ${context}`]: [{ body: { type: 'published' } }, { body: { type: 'workspace', workspace: 'a' } }],
      [`PATCH ${context}`]: [{ body: {} }, { body: {} }, { status: 422, body: { error: { code: 'validation_failed' } } }],
    })
    await client.login('ana', 'secret')
    let changes = 0
    client.workspaces.onChange(() => changes++)
    expect(await client.workspaces.current()).toBeUndefined()
    await client.workspaces.select('a')
    expect(await client.workspaces.current()).toBe('a')
    await client.workspaces.leave()
    await expect(client.workspaces.select('x')).rejects.toMatchObject({ code: 'validation_failed' })
    expect(calls.filter((call) => call.route === `PATCH ${context}`).map((call) => call.body)).toEqual([
      '{"type":"workspace","workspace":"a"}',
      '{"type":"published"}',
      '{"type":"workspace","workspace":"x"}',
    ])
    expect(changes).toBe(2)
  })

  it('keeps the Workspace the client was created with', async () => {
    const { client } = setup(structuredClone(signIn), { workspace: 'fixed' })
    await client.login('ana', 'secret')
    expect(await client.workspaces.current()).toBe('fixed')
    await expect(client.workspaces.select('a')).rejects.toMatchObject({ code: 'workspace_fixed' })
  })

  it('needs a signed-in User', async () => {
    const { client, calls } = setup({})
    await expect(client.workspaces.current()).rejects.toMatchObject({ code: 'not_signed_in' })
    expect(calls).toEqual([])
  })

  it('is empty in the mock', async () => {
    const { client: options } = createMockInstallation({
      storageKey: 'x',
      storage: memoryStorage(),
      users: [{ code: 'ana', username: 'ana', password: 'demo', name: 'Ana', email: 'ana@example.test' }],
      structures: {},
    })
    const client = createHorizonClient(options)
    await client.login('ana', 'demo')
    expect([await client.workspaces.list(), await client.workspaces.current()]).toEqual([[], undefined])
    client.close()
  })
})
