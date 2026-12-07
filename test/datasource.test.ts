import { describe, expect, it } from 'vitest'
import { session, setup, user } from './setup'

const paged = {
  items: [{ structureCode: 'order', instanceCode: 'ORD-1', displayLabel: 'First order', fields: { title: 'First order' } }],
  dataScope: 'real',
  dataScopes: ['real'],
  pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
}

const complete = {
  items: [{ region: 'North', total: 12 }],
  dataScope: 'real',
  dataScopes: ['real'],
  completeness: { complete: true, totalItems: 1 },
}

const aggregate = {
  items: [{ region: 'North', total: 12 }],
  dataScope: 'real',
  dataScopes: ['real'],
}

const hybrid = {
  items: [{ instanceCode: 'ORD-1', displayLabel: 'First order' }],
  aggregates: { total: 12 },
  dataScope: 'real',
  dataScopes: ['real'],
  pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
}

const route = 'POST /business/structures/order/datasources/open-orders/query'

describe('data source query', () => {
  it('posts only the members the caller supplied, and {} with no options', async () => {
    const { client, calls } = setup({ [route]: [{ body: paged }, { body: paged }, { body: paged }] })
    const query = client.structure('order').query
    await query('open-orders')
    await query('open-orders', { page: 2, pageSize: 10, dataScope: 'both' })
    await query('open-orders', { filters: { due: { from: '2030-01-01', to: undefined } }, search: 'blue', sort: [{ field: 'due', direction: 'desc' }] })
    expect(calls.map((call) => call.body)).toEqual([
      '{}',
      '{"page":2,"pageSize":10,"dataScope":"both"}',
      '{"filters":{"due":{"from":"2030-01-01"}},"search":"blue","sort":[{"field":"due","direction":"desc"}]}',
    ])
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
    expect(calls.every((call) => call.query === '')).toBe(true)
  })

  it('never sends the signal in the body', async () => {
    const { client, calls } = setup({ [route]: [{ body: paged }] })
    await client.structure('order').query('open-orders', { page: 1, signal: new AbortController().signal })
    expect(calls[0]?.body).toBe('{"page":1}')
  })

  it.each([
    [true, '{"dataScope":"test"}', 'real'],
    [false, '{}', 'test'],
  ] as const)('uses the signed-in Test User flag %s as the query default', async (testUser, defaultBody, override) => {
    const { client, calls } = setup({
      'POST /auth/login': [{ body: session('first') }],
      'GET /users/USR1': [{ body: { ...user, fields: { ...user.fields, test_user: testUser } } }],
      [route]: [{ body: paged }, { body: paged }],
    })
    const query = client.structure('order').query
    await client.login('ana', 'secret')
    await query('open-orders')
    await query('open-orders', { dataScope: override })
    expect(calls.slice(2).map((call) => call.body)).toEqual([defaultBody, JSON.stringify({ dataScope: override })])
  })

  it('returns a paged answer unchanged', async () => {
    const { client } = setup({ [route]: [{ body: paged }] })
    expect(await client.structure('order').query('open-orders', { page: 1 })).toEqual(paged)
  })

  it('returns a complete answer unchanged', async () => {
    const { client } = setup({ [route]: [{ body: complete }] })
    expect(await client.structure('order').query('open-orders', {})).toEqual(complete)
  })

  it('returns an aggregate answer unchanged, with its scope fields', async () => {
    const { client } = setup({ [route]: [{ body: aggregate }] })
    expect(await client.structure('order').query('open-orders')).toEqual(aggregate)
  })

  it('returns a hybrid answer of rows and metrics unchanged', async () => {
    const { client } = setup({ [route]: [{ body: hybrid }] })
    expect(await client.structure('order').query('open-orders', { page: 1 })).toEqual(hybrid)
  })

  it('rejects a refused filter or sort with the API code and issues', async () => {
    const error = {
      code: 'validation_failed',
      message: 'The query was refused.',
      issues: [{ path: 'filters.colour', code: 'unknown_filter', message: 'Unknown filter.' }],
    }
    const { client } = setup({ [route]: [{ status: 422, body: { error } }] })
    await expect(client.structure('order').query('open-orders', { filters: { colour: 'blue' } })).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      ...error,
    })
  })

  it('stops the call when its signal is aborted, without recording it', async () => {
    const { client, calls } = setup({})
    await expect(client.structure('order').query('open-orders', { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)
  })

  it('places the data source code in the path as one segment', async () => {
    const { client, calls } = setup({ 'POST /business/structures/order/datasources/open%20orders/query': [{ body: paged }] })
    await client.structure('order').query('open orders')
    expect(calls[0]?.route).toBe('POST /business/structures/order/datasources/open%20orders/query')
  })

  it.each(['', '.', '..', 'a/b'])('refuses the data source code %j without calling the API', async (code) => {
    const { client, calls } = setup({})
    await expect(client.structure('order').query(code)).rejects.toMatchObject({ name: 'ApiError', status: 0, code: 'invalid_path_segment' })
    expect(calls).toHaveLength(0)
  })
})
