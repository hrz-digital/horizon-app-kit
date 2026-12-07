import { describe, expect, it } from 'vitest'
import { session, setup, signIn, user } from './setup'

const order = {
  structureCode: 'order',
  instanceCode: 'ORD-1',
  displayLabel: 'First order',
  dataScope: 'real',
  isTestInstance: false,
  readOnly: false,
  revision: 3,
  structureVersion: 1,
  fields: { title: 'First order', due: '2030-01-31', note: null },
  expressions: {},
  createdAt: '2030-01-01T10:00:00Z',
  updatedAt: '2030-01-02T10:00:00Z',
}

const page = {
  items: [{ structureCode: 'order', instanceCode: 'ORD-1', displayLabel: { en: 'First order' }, dataScope: 'real', readOnly: false, revision: 3, href: '/business/instances/order/ORD-1' }],
  dataScope: 'real',
  dataScopes: ['real'],
  pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
}

describe('records', () => {
  it('lists the Business Instances as sent, with no query string without options', async () => {
    const { client, calls } = setup({ 'GET /business/instances/order': [{ body: page }, { body: page }] })
    const orders = client.structure('order')
    expect(await orders.list()).toEqual(page)
    await orders.list({ page: undefined, search: undefined })
    expect(calls.map((call) => call.query)).toEqual(['', ''])
  })

  it('puts only the supplied list options in the query string', async () => {
    const { client, calls } = setup({ 'GET /business/instances/order': [{ body: page }, { body: page }] })
    const orders = client.structure('order')
    await orders.list({ page: 2, pageSize: 50, search: 'blue & green', dataScope: 'both' })
    await orders.list({ search: '' })
    expect(calls.map((call) => call.query)).toEqual(['?page=2&pageSize=50&search=blue+%26+green&dataScope=both', '?search='])
  })

  it.each([
    [true, '?dataScope=test', 'real'],
    [false, '', 'test'],
  ] as const)('uses the signed-in Test User flag %s as the list default', async (testUser, defaultQuery, override) => {
    const { client, calls } = setup({
      'POST /auth/login': [{ body: session('first') }],
      'GET /users/USR1': [{ body: { ...user, fields: { ...user.fields, test_user: testUser } } }],
      'GET /business/instances/order': [{ body: page }, { body: page }],
    })
    const orders = client.structure('order')
    await client.login('ana', 'secret')
    await orders.list()
    await orders.list({ dataScope: override })
    expect(calls.slice(2).map((call) => call.query)).toEqual([defaultQuery, `?dataScope=${override}`])
  })

  it.each([
    [true, '?dataScope=test', '{"fields":{},"dataScope":"test"}', 'real'],
    [false, '', '{"fields":{}}', 'test'],
  ] as const)('uses the signed-in Test User flag %s as the scope default for get, create and update', async (testUser, defaultQuery, defaultBody, override) => {
    const { client, calls } = setup({
      'POST /auth/login': [{ body: session('first') }],
      'GET /users/USR1': [{ body: { ...user, fields: { ...user.fields, test_user: testUser } } }],
      'GET /business/instances/order/ORD-1': [{ body: order }, { body: order }],
      'POST /business/instances/order': [{ status: 201, body: order }, { status: 201, body: order }],
      'PATCH /business/instances/order/ORD-1': [{ body: order }, { body: order }],
    })
    const orders = client.structure('order')
    await client.login('ana', 'secret')
    await orders.get('ORD-1')
    await orders.create({ fields: {} })
    await orders.update('ORD-1', {}, { revision: 3 })
    await orders.get('ORD-1', { dataScope: override })
    await orders.create({ fields: {} }, { dataScope: override })
    await orders.update('ORD-1', {}, { revision: 3, dataScope: override })
    const overrideBody = JSON.stringify({ fields: {}, dataScope: override })
    expect(calls.slice(2).map(({ query, body }) => [query, body])).toEqual([
      [defaultQuery, undefined],
      ['', defaultBody],
      ['', defaultBody],
      [`?dataScope=${override}`, undefined],
      ['', overrideBody],
      ['', overrideBody],
    ])
    expect(calls.at(-1)?.headers.get('If-Match')).toBe('"3"')
  })

  it('surfaces a refused Test create without retrying in Real scope', async () => {
    const { client, calls } = setup({
      'POST /auth/login': [{ body: session('first') }],
      'GET /users/USR1': [{ body: { ...user, fields: { ...user.fields, test_user: true } } }],
      'POST /business/instances/order': [{ status: 400, body: { error: { code: 'data_scope_unavailable' } } }],
    })
    await client.login('ana', 'secret')
    await expect(client.structure('order').create({ fields: {} })).rejects.toMatchObject({ status: 400, code: 'data_scope_unavailable' })
    expect(calls.filter(({ route }) => route === 'POST /business/instances/order')).toHaveLength(1)
  })

  it('creates a Business Instance with a supplied code, Fields and reference Relations', async () => {
    const { client, calls } = setup({ 'POST /business/instances/order': [{ status: 201, body: order }] })
    expect(await client.structure('order').create({ code: 'ORD-1', fields: { title: 'First order', note: null }, relations: { buyer: ['BUY-1'] } })).toEqual(order)
    expect(calls[0]?.body).toBe('{"code":"ORD-1","fields":{"title":"First order","note":null},"relations":{"buyer":["BUY-1"]}}')
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
  })

  it('leaves out the code and Relations that are not supplied', async () => {
    const { client, calls } = setup({ 'POST /business/instances/order': [{ status: 201, body: order }] })
    await client.structure('order').create({ fields: {} })
    expect(calls[0]?.body).toBe('{"fields":{}}')
  })

  it('updates the supplied Fields against the revision read, sending null as null', async () => {
    const saved = { ...order, revision: 4 }
    const { client, calls } = setup({ 'PATCH /business/instances/order/ORD-1': [{ body: saved }] })
    expect(await client.structure('order').update('ORD-1', { note: null }, { revision: 3 })).toEqual(saved)
    expect(calls[0]?.body).toBe('{"fields":{"note":null}}')
    expect(calls[0]?.headers.get('If-Match')).toBe('"3"')
  })

  it('refuses an update without a revision', async () => {
    const { client, calls } = setup({})
    const orders = client.structure('order')
    // @ts-expect-error the revision is required
    await expect(orders.update('ORD-1', {})).rejects.toMatchObject({ name: 'ApiError', code: 'revision_required' })
    for (const revision of [0, 1.5, Number.NaN]) {
      await expect(orders.update('ORD-1', {}, { revision })).rejects.toMatchObject({ code: 'revision_required' })
    }
    expect(calls).toHaveLength(0)
  })

  it('reports a stale revision with the API code and issues', async () => {
    const error = { code: 'conflict', message: 'Business Instance revision changed.', issues: [{ path: 'revision', code: 'revision_mismatch', message: 'Business Instance revision changed.' }] }
    const { client } = setup({ 'PATCH /business/instances/order/ORD-1': [{ status: 409, body: { error } }] })
    await expect(client.structure('order').update('ORD-1', { title: 'x' }, { revision: 2 })).rejects.toMatchObject({ name: 'ApiError', status: 409, ...error })
  })

  it('deletes a Business Instance without a revision', async () => {
    const { client, calls } = setup({ 'DELETE /business/instances/order/ORD-1': [{ status: 204 }] })
    expect(await client.structure('order').delete('ORD-1')).toBeUndefined()
    expect(calls[0]?.headers.has('If-Match')).toBe(false)
    expect(calls[0]?.body).toBeUndefined()
  })

  it('uses the signed-in session and renews it once', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /business/instances/order/ORD-1': [{ status: 401 }, { body: order }],
      'POST /auth/refresh': [{ body: session('second') }],
      'GET /users/USR1': [{ body: user }, { body: user }],
    })
    await client.login('ana', 'secret')
    expect(await client.structure('order').get('ORD-1')).toEqual(order)
    expect(calls.at(-1)?.headers.get('Authorization')).toBe('Bearer second')
  })

  it('stops every call when its signal is aborted', async () => {
    const { client, calls } = setup({})
    const orders = client.structure('order')
    const signal = AbortSignal.abort()
    for (const call of [
      () => orders.list({ signal }),
      () => orders.get('ORD-1', { signal }),
      () => orders.create({ fields: {} }, { signal }),
      () => orders.update('ORD-1', {}, { revision: 3, signal }),
      () => orders.delete('ORD-1', { signal }),
    ]) {
      await expect(call()).rejects.toMatchObject({ name: 'AbortError' })
    }
    expect(calls).toHaveLength(0)
  })

  it('accepts the Field types of the application', async () => {
    interface Order {
      title: string
      note?: string
    }
    const { client } = setup({ 'GET /business/instances/order/ORD-1': [{ body: order }], 'PATCH /business/instances/order/ORD-1': [{ body: order }] })
    const orders = client.structure<Order>('order')
    const title: string = (await orders.get('ORD-1')).fields.title
    await orders.update('ORD-1', { note: null }, { revision: 3 })
    // @ts-expect-error not a Field of an Order
    const wrong = () => orders.create({ fields: { colour: 'blue' } })
    expect([title, typeof wrong]).toEqual(['First order', 'function'])
  })

  it('reads one Business Instance as sent', async () => {
    const { client, calls } = setup({ 'GET /business/instances/order/ORD-1': [{ body: order }] })
    expect(await client.structure('order').get('ORD-1')).toEqual(order)
    expect(calls[0]).toMatchObject({ route: 'GET /business/instances/order/ORD-1', query: '', body: undefined })
  })

  it.each([
    ['a b', 'a%20b'],
    ['a?b=1', 'a%3Fb=1'],
    ['a#b', 'a%23b'],
    ['100%', '100%25'],
    ['%2F', '%252F'],
    ['café', 'caf%C3%A9'],
    ["a!'()*", 'a%21%27%28%29%2A'],
    ['a@b:c+d$e&f=g,h;i', 'a@b:c+d$e&f=g,h;i'],
    ['...', '...'],
  ])('places the code %j in the path as one segment the API decodes', async (code, segment) => {
    const { client, calls } = setup({ [`GET /business/instances/order%20line/${segment}`]: [{ body: order }] })
    await client.structure('order line').get(code)
    expect(calls[0]?.query).toBe('')
  })

  it.each(['', '.', '..', 'a/b', '../user'])('refuses the code %j without calling the API', async (code) => {
    const { client, calls } = setup({})
    await expect(client.structure('order').get(code)).rejects.toMatchObject({ name: 'ApiError', status: 0, code: 'invalid_path_segment' })
    await expect(client.structure(code).get('ORD-1')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    expect(calls).toHaveLength(0)
  })
})
