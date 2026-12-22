import { afterEach, describe, expect, it } from 'vitest'
import { createHorizonClient, type HorizonClient } from '../src'
import { MockError, createMockInstallation, type MockDefinition } from '../src/mock'
import { memoryStorage } from '../src/mock/store'

const definition = (): MockDefinition => ({
  storageKey: 'orders-mock-v1',
  storage: memoryStorage(),
  users: [
    { code: 'ana', username: 'ana', password: 'demo', name: 'Ana', email: 'ana@example.test', profile: 'buyer' },
    { code: 'bia', username: 'bia', password: 'demo', name: 'Bia', email: 'bia@example.test', profile: 'seller' },
  ],
  structures: {
    buyer: { records: [{ code: 'BUY-1', fields: { label: 'Acme' } }, { code: 'BUY-2', fields: { label: 'Globex' } }] },
    line: {},
    order: {
      label: 'title',
      codePrefix: 'ORD',
      relations: { buyer: { target: 'buyer' }, lines: { target: 'line', many: true } },
      files: { drawing: 'one', photos: 'many' },
      records: [
        { code: 'ORD-1', fields: { title: 'Blue chairs', status: 'sent', owner: 'ana' } },
        {
          code: 'ORD-2',
          fields: { title: 'Red table', status: 'draft', owner: 'bia' },
          files: { photos: [{ fileName: 'seed.txt', contentType: 'text/plain', base64: btoa('seeded') }] },
        },
      ],
      visible: (record, user) => user.profile === 'seller' || record.fields.owner === user.code,
      check({ record }) {
        if (!record.fields.title) throw new MockError('validation_failed', 'Give a title.')
      },
      dataSources: { all: (_, { records }) => records('order').map((r) => ({ instanceCode: r.code, ...r.fields })) },
      actions: { cancel: { label: 'Cancel', available: (r) => r.fields.status !== 'cancelled', run: (r) => void (r.fields.status = 'cancelled') } },
    },
  },
  interactions: {
    approve: {
      structure: 'order',
      processDefinition: 'order-approval',
      type: 'approval',
      presentation: 'Approve the order',
      pending: (record, { user }) => user.profile === 'buyer' && record.fields.status === 'sent',
      respond: (record, { value }) => void (record.fields.status = value),
    },
  },
})

const clients: HorizonClient[] = []
afterEach(() => clients.splice(0).forEach((client) => client.close()))

async function signedIn(installation = createMockInstallation(definition()), username = 'ana') {
  const client = createHorizonClient(installation.client)
  clients.push(client)
  await client.login(username, 'demo')
  return { client, installation, orders: client.structure('order') }
}

describe('mock Installation', () => {
  it('signs in, restores for another tab and signs out', async () => {
    const { client, installation } = await signedIn()
    expect(client.user).toMatchObject({ code: 'ana', profile: { code: 'buyer' } })
    const second = createHorizonClient(installation.client)
    clients.push(second)
    expect(await second.restore()).toBe(true)
    await client.logout()
    const third = createHorizonClient(installation.client)
    clients.push(third)
    expect(await third.restore()).toBe(false)
    await expect(client.login('ana', 'wrong')).rejects.toMatchObject({ code: 'authentication_failed' })
  })

  it('creates, updates and deletes records, checking the revision and the rule', async () => {
    const { orders } = await signedIn()
    const created = await orders.create({ fields: { title: 'Green desk', owner: 'ana' }, relations: { buyer: ['BUY-1'] } })
    expect(created.instanceCode).toMatch(/^ORD-/)
    expect((await orders.list({ search: 'green' })).items).toHaveLength(1)
    const updated = await orders.update(created.instanceCode, { title: 'Green desks' }, { revision: created.revision })
    expect(updated.revision).toBe(2)
    await expect(orders.update(created.instanceCode, { title: 'x' }, { revision: 1 })).rejects.toMatchObject({ code: 'conflict' })
    await expect(orders.update(created.instanceCode, { title: null }, { revision: 2 })).rejects.toMatchObject({ code: 'validation_failed' })
    expect((await orders.get(created.instanceCode)).fields.title).toBe('Green desks')
    await orders.delete(created.instanceCode)
    await expect(orders.get(created.instanceCode)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('shows each User only their records', async () => {
    const { orders, installation } = await signedIn()
    await expect(orders.get('ORD-2')).rejects.toMatchObject({ code: 'not_found' })
    expect((await orders.query('all')).items).toHaveLength(1)
    const seller = await signedIn(installation, 'bia')
    expect((await seller.orders.query('all')).items).toHaveLength(2)
    const [photo] = (await seller.orders.get('ORD-2')).fields.photos as { assetId: string }[]
    expect(await (await seller.client.download(photo!.assetId)).blob.text()).toBe('seeded')
  })

  it('follows and changes Relations', async () => {
    const { orders } = await signedIn()
    await orders.changeRelation('ORD-1', 'buyer', { add: ['BUY-1'] })
    await expect(orders.changeRelation('ORD-1', 'buyer', { add: ['BUY-2'] })).rejects.toMatchObject({ code: 'relation_state_conflict' })
    await orders.changeRelation('ORD-1', 'lines', { create: [{ fields: { label: 'Chair' } }] })
    expect((await orders.related('ORD-1', 'buyer')).items.map((i) => i.instanceCode)).toEqual(['BUY-1'])
    expect((await orders.related('ORD-1', 'lines')).items).toHaveLength(1)
    expect((await orders.relationOptions('buyer', { search: 'glo' })).items).toHaveLength(1)
  })

  it('keeps files, with their names', async () => {
    const { client, orders } = await signedIn()
    const note = new File(['abc'], 'relatório.txt', { type: 'text/plain' })
    const { asset } = await orders.upload('ORD-1', 'drawing', note)
    const downloaded = await client.download(asset.assetId)
    expect([await downloaded.blob.text(), downloaded.fileName]).toEqual(['abc', 'relatório.txt'])
    await orders.upload('ORD-1', 'photos', note, { intent: 'add' })
    await expect(orders.upload('ORD-1', 'photos', note)).rejects.toMatchObject({ code: 'asset_state_conflict' })
    expect((await orders.get('ORD-1')).fields.photos).toHaveLength(1)
    await client.deleteFile(asset.assetId)
    await orders.clearFile('ORD-1', 'photos')
    expect((await orders.get('ORD-1')).fields).not.toHaveProperty('photos')
    expect((await orders.get('ORD-1')).fields).not.toHaveProperty('drawing')
  })

  it('refuses a file Field in a record write', async () => {
    const { orders } = await signedIn()
    const refused = { code: 'validation_failed', issues: [{ path: 'fields.drawing', code: 'asset_lifecycle_required' }] }
    await expect(orders.update('ORD-1', { drawing: null }, { revision: 1 })).rejects.toMatchObject(refused)
    await expect(orders.create({ fields: { title: 'Lamp', drawing: {} } })).rejects.toMatchObject(refused)
  })

  it('runs Actions', async () => {
    const { client, orders } = await signedIn()
    expect((await orders.actions('ORD-1')).items).toMatchObject([{ code: 'cancel', available: true }])
    const run = await orders.execute('ORD-1', 'cancel')
    expect((await client.getRun(run.id)).state).toBe('completed')
    await expect(orders.execute('ORD-1', 'cancel')).rejects.toMatchObject({ code: 'unavailable-start' })
  })

  it('offers a Human Interaction while the record waits for it', async () => {
    const { client, orders } = await signedIn()
    const { items } = await orders.pendingInteractions('ORD-1', 'order-approval')
    expect(items).toHaveLength(1)
    expect(await client.interaction.choices(items[0]!.id)).toEqual(['approved', 'rejected'])
    await client.interaction.respond(items[0]!.id, { value: 'approved' })
    expect((await orders.get('ORD-1')).fields.status).toBe('approved')
    expect((await orders.pendingInteractions('ORD-1', 'order-approval')).items).toEqual([])
  })

  it('announces changes to subscribers', async () => {
    const { client, orders } = await signedIn()
    const reasons: string[] = []
    client.subscribeToChanges({ structures: ['order'] }, (event) => reasons.push(event.reason))
    await expect.poll(() => reasons).toContain('connected')
    await orders.execute('ORD-1', 'cancel')
    await expect.poll(() => reasons).toContain('businessDataChanged')
  })

  it('reset restores the seed, and no other address is answered', async () => {
    const { orders, installation } = await signedIn()
    await orders.delete('ORD-1')
    installation.reset()
    const again = await signedIn(installation)
    expect((await again.orders.get('ORD-1')).fields.title).toBe('Blue chairs')
    await expect(installation.client.fetch('https://api.example.com/auth/config')).rejects.toThrow('only')
  })

  it('supports notification read, markRead, delete, human-interaction immutability, and profile feedback visits', async () => {
    const pfNotice = {
      id: 'pf-1',
      kind: 'profile-feedback',
      processInstanceId: '',
      operationInstanceId: '',
      dataScope: 'real',
      metadataContext: { type: 'published' },
      subject: 'Daily briefing',
      htmlBody: '<p>Hello, Ana.</p>',
      createdAt: '2030-01-01T08:00:00Z',
      readAt: null,
      profileFeedback: {
        occasion: 'opening',
        localDate: '2030-01-01',
        definitions: ['order_watch'],
        greeting: 'Hello, Ana.',
        contributions: [],
        failed: [],
      },
    }
    const hiNotice = {
      id: 'hi-1',
      kind: 'human-interaction',
      processInstanceId: 'pi-1',
      operationInstanceId: 'op-1',
      dataScope: 'real',
      metadataContext: { type: 'published' },
      subject: 'Approve ORD-1',
      htmlBody: '<p>Please approve.</p>',
      createdAt: '2030-01-01T09:00:00Z',
      readAt: null,
    }
    const base = definition()
    const installation = createMockInstallation({
      ...base,
      notifications: ({ user }) => (user.code === 'ana' ? [pfNotice, hiNotice] : []),
    })
    const { client } = await signedIn(installation)

    const initial = await client.notifications.list({ metadataContext: 'published' })
    expect(initial.items).toHaveLength(2)
    expect(initial.unreadCount).toBe(1)

    const read = await client.notifications.markRead('pf-1', true)
    expect(read.readAt).toBeTruthy()
    expect((await client.notifications.list()).unreadCount).toBe(0)

    await expect(client.notifications.markRead('hi-1', true)).rejects.toMatchObject({ status: 409, code: 'notification-not-mutable' })
    await expect(client.notifications.delete('hi-1')).rejects.toMatchObject({ status: 409, code: 'notification-not-mutable' })

    const visit = await client.notifications.recordProfileFeedbackVisit()
    expect(visit.outcome).toBe('already-delivered')
    expect(visit.notification?.id).toBe('pf-1')

    await client.notifications.delete('pf-1')
    expect((await client.notifications.list()).items.map((i) => i.id)).toEqual(['hi-1'])
    await expect(client.notifications.get('pf-1')).rejects.toMatchObject({ status: 404, code: 'notification-not-found' })
  })

  it('keeps the account: preferences, password and avatar', async () => {
    const seeded = definition()
    seeded.users.push({ code: 'gil@example.test', username: 'gil', password: 'demo', localPassword: false, name: 'Gil', email: 'gil@example.test' })
    const installation = createMockInstallation(seeded)
    const { client } = await signedIn(installation)
    expect(client.user?.hasLocalPassword).toBe(true)

    await client.account.updatePreferences({ name: 'Ana Maria', locale: 'pt', timezone: 'Europe/Lisbon' })
    await client.account.updatePreferences({ timezone: 'UTC' })
    expect(client.user).toMatchObject({ name: 'Ana Maria', locale: 'pt', timezone: 'UTC' })
    await expect(client.account.updatePreferences({ name: ' ' })).rejects.toMatchObject({ code: 'validation_failed' })

    expect(await client.account.avatar()).toBeUndefined()
    await expect(client.account.setAvatar(new File(['x'], 'a.gif', { type: 'image/gif' }))).rejects.toMatchObject({ code: 'invalid_input' })
    await client.account.setAvatar(new File(['one'], 'a.png', { type: 'image/png' }))
    await client.account.setAvatar(new Blob(['two'], { type: 'image/webp' }), { fileName: 'b.webp' })
    expect(await (await client.account.avatar())!.text()).toBe('two')
    await client.account.removeAvatar()
    expect(await client.account.avatar()).toBeUndefined()

    await expect(client.account.changePassword('wrong', 'long-enough')).rejects.toMatchObject({ code: 'invalid_current_password' })
    await expect(client.account.changePassword('demo', 'short')).rejects.toMatchObject({ code: 'password_policy_failed' })
    await client.account.changePassword('demo', 'long-enough')
    expect(client.user).toBeUndefined()
    await expect(client.restore()).resolves.toBe(false)
    await expect(client.login('ana', 'demo')).rejects.toMatchObject({ code: 'authentication_failed' })
    await expect(client.login('ana', 'long-enough')).resolves.toMatchObject({ name: 'Ana Maria' })
    expect(JSON.stringify(seeded.storage!.getItem(seeded.storageKey))).not.toContain('long-enough')

    await client.login('gil', 'demo')
    expect(client.user?.hasLocalPassword).toBe(false)
    await expect(client.account.changePassword('demo', 'long-enough')).rejects.toMatchObject({ code: 'invalid_current_password' })
  })
})
