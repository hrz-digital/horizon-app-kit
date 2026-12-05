import { describe, expect, it } from 'vitest'
import { setup } from './setup'

const related = {
  mode: 'multiple',
  dataScope: 'real',
  required: false,
  editable: true,
  targetReadable: true,
  availability: 'available',
  items: [
    {
      structureCode: 'buyer',
      instanceCode: 'BUY-1',
      displayLabel: 'Ana Shop',
      dataScope: 'real',
      availability: 'available',
      eligibility: { valid: true },
    },
  ],
}

describe('relations', () => {
  const options = { dataScope: 'real', items: related.items, hasMore: false }

  it('searches the options of a reference Relation for a new record', async () => {
    const { client, calls } = setup({ 'POST /business/structures/order/relations/buyer/options': [{ body: options }, { body: options }] })
    const orders = client.structure('order')
    expect(await orders.relationOptions('buyer', { search: 'Ana', dataSource: 'active-buyers' })).toEqual(options)
    await orders.relationOptions('buyer')
    expect(calls[0]?.body).toBe('{"search":"Ana","dataSource":"active-buyers"}')
    expect(calls[1]?.body).toBe('{}')
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
  })

  it('searches the options for an existing record by its code', async () => {
    const { client, calls } = setup({ 'POST /business/structures/order/relations/buyer/options': [{ body: options }] })
    await client.structure('order').relationOptions('buyer', { instanceCode: 'ORD-1', search: 'Ana' })
    expect(calls[0]?.body).toBe('{"search":"Ana","instanceCode":"ORD-1"}')
  })

  it('searches the options for an Owned child through its parent', async () => {
    const parent = { structureCode: 'order', instanceCode: 'ORD-1', relationCode: 'lines' }
    const { client, calls } = setup({ 'POST /business/structures/line/relations/order/options': [{ body: options }] })
    await client.structure('line').relationOptions('order', { parent })
    expect(calls[0]?.body).toBe('{"parent":{"structureCode":"order","instanceCode":"ORD-1","relationCode":"lines"}}')
  })

  it('leaves the existing record and the parent apart at compile time', async () => {
    const { client } = setup({})
    const orders = client.structure('line')
    // @ts-expect-error instanceCode and parent exclude each other
    const both = () => orders.relationOptions('order', { instanceCode: 'ORD-1', parent: { structureCode: 'order', instanceCode: 'ORD-1', relationCode: 'lines' } })
    expect(typeof both).toBe('function')
  })

  it('stops an options search when its signal is aborted', async () => {
    const { client, calls } = setup({})
    await expect(client.structure('order').relationOptions('buyer', {}, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)
  })

  it('refuses a code that cannot be addressed, without calling the API', async () => {
    const { client, calls } = setup({})
    await expect(client.structure('order').related('a/b', 'buyer')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    await expect(client.structure('order').changeRelation('ORD-1', '..', { add: ['BUY-2'] })).rejects.toMatchObject({ code: 'invalid_path_segment' })
    expect(calls).toHaveLength(0)
  })

  it('changes a Relation with add, create and remove in one request, without If-Match', async () => {
    const { client, calls } = setup({ 'PATCH /business/instances/order/ORD-1/relations/buyer': [{ body: related }] })
    const change = { add: ['BUY-2'], create: [{ fields: { title: 'Kick-off' } }], remove: ['BUY-1'] }
    expect(await client.structure('order').changeRelation('ORD-1', 'buyer', change)).toEqual(related)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toBe('{"add":["BUY-2"],"create":[{"fields":{"title":"Kick-off"}}],"remove":["BUY-1"]}')
    expect(calls[0]?.headers.has('If-Match')).toBe(false)
  })

  it('sends a created record with its code and its one relation, leaving out what is not supplied', async () => {
    const { client, calls } = setup({ 'PATCH /business/instances/order/ORD-1/relations/tasks': [{ body: related }] })
    await client.structure('order').changeRelation('ORD-1', 'tasks', { create: [{ code: 'TSK-1', fields: {}, relations: { order: ['ORD-1'] } }] })
    expect(calls[0]?.body).toBe('{"create":[{"code":"TSK-1","fields":{},"relations":{"order":["ORD-1"]}}]}')
  })

  it('reports a Relation change rejected by the API with its code', async () => {
    const error = { code: 'relation_state_conflict', message: 'The Relation changed.', retryable: true }
    const { client } = setup({ 'PATCH /business/instances/order/ORD-1/relations/buyer': [{ status: 409, body: { error } }] })
    await expect(client.structure('order').changeRelation('ORD-1', 'buyer', { add: ['BUY-2'] })).rejects.toMatchObject({ name: 'ApiError', status: 409, code: 'relation_state_conflict' })
  })

  it('reads the related Business Instances of a Relation as sent', async () => {
    const { client, calls } = setup({ 'GET /business/instances/order/ORD-1/relations/buyer': [{ body: related }] })
    expect(await client.structure('order').related('ORD-1', 'buyer')).toEqual(related)
    expect(calls[0]).toMatchObject({ route: 'GET /business/instances/order/ORD-1/relations/buyer', query: '', body: undefined })
  })
})
