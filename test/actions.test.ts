import { describe, expect, it } from 'vitest'
import { setup } from './setup'

const catalog = {
  items: [
    {
      code: 'approve',
      definition: 'order-approve',
      label: { en: 'Approve', pt: 'Aprovar' },
      available: true,
      confirmation: { en: 'Approve this order?' },
      method: 'POST',
      href: '/business/instances/order/ORD-1/actions/approve',
      inputSchema: { $ref: '#/components/schemas/ApproveInput' },
      acceptedResponseSchema: { $ref: '#/components/schemas/ProcessInstance' },
      execution: { mode: 'process' },
    },
    {
      code: 'cancel',
      definition: 'order-cancel',
      label: { en: 'Cancel' },
      available: false,
      reason: 'missing-action-grant',
    },
    {
      code: 'humanInteraction:HI-7',
      label: 'Confirm the delivery address',
      available: true,
      kind: 'humanInteraction',
      request: { method: 'GET', href: '/human-interactions/HI-7' },
      execute: { method: 'POST', href: '/human-interactions/HI-7/responses' },
      inputSchema: { type: 'object' },
    },
  ],
}

const accepted = {
  id: 'PI-1',
  definition: 'order-approve',
  definitionRevision: 4,
  definitionVersion: 2,
  state: 'accepted',
  dataScope: 'real',
  acceptedAt: '2030-01-01T10:00:00Z',
  finishedAt: null,
  error: null,
  links: { self: '/process-instances/PI-1' },
  target: { structureCode: 'order', instanceCode: 'ORD-1' },
  inputs: {},
  requestedBy: 'USR1',
}

const summary = {
  id: 'PI-1',
  definition: 'order-approve',
  definitionRevision: 4,
  definitionVersion: 2,
  state: 'completed',
  dataScope: 'real',
  acceptedAt: '2030-01-01T10:00:00Z',
  startedAt: '2030-01-01T10:00:01Z',
  finishedAt: '2030-01-01T10:00:09Z',
  progress: { total: 2, pending: 0, running: 0, completed: 2, failed: 0, skipped: 0 },
  error: null,
  links: { self: '/process-instances/PI-1' },
}

const apiFailure = (status: number, code: string, message = 'refused') => ({ status, body: { error: { code, message } } })

describe('actions', () => {
  it('returns the catalog as sent, Human Interaction entries included', async () => {
    const { client, calls } = setup({ 'GET /business/instances/order/ORD-1/actions': [{ body: catalog }] })
    expect(await client.structure('order').actions('ORD-1')).toEqual(catalog)
    expect(calls[0]?.route).toBe('GET /business/instances/order/ORD-1/actions')
  })

  it('gives an empty list when the catalog is not found', async () => {
    const { client } = setup({ 'GET /business/instances/order/ORD-1/actions': [apiFailure(404, 'not_found', 'Action catalog not found.')] })
    expect(await client.structure('order').actions('ORD-1')).toEqual({ items: [] })
  })

  it('rejects other failures of the catalog, including a route the API does not have', async () => {
    const { client } = setup({
      'GET /business/instances/order/ORD-1/actions': [
        apiFailure(403, 'out-of-scope-instance', 'Out of scope.'),
        { status: 404, raw: '404 page not found' },
      ],
    })
    const orders = client.structure('order')
    await expect(orders.actions('ORD-1')).rejects.toMatchObject({ name: 'ApiError', status: 403, code: 'out-of-scope-instance' })
    await expect(orders.actions('ORD-1')).rejects.toMatchObject({ name: 'ApiError', status: 404, code: 'request_failed' })
  })

  it('sends only the inputs object when executing, and returns the accepted Process Instance', async () => {
    const { client, calls } = setup({ 'POST /business/instances/order/ORD-1/actions/approve': [{ status: 202, body: accepted }] })
    expect(await client.structure('order').execute('ORD-1', 'approve', { reason: 'ok' })).toEqual(accepted)
    expect(calls[0]?.body).toBe('{"inputs":{"reason":"ok"}}')
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
  })

  it('sends an empty inputs object when none is given', async () => {
    const { client, calls } = setup({ 'POST /business/instances/order/ORD-1/actions/approve': [{ status: 202, body: accepted }] })
    await client.structure('order').execute('ORD-1', 'approve')
    expect(calls[0]?.body).toBe('{"inputs":{}}')
  })

  it('rejects a refused or already running Action with the API code', async () => {
    const { client } = setup({
      'POST /business/instances/order/ORD-1/actions/approve': [
        apiFailure(403, 'unavailable-start', 'Not available.'),
        apiFailure(409, 'active-execution-conflict', 'Already running.'),
      ],
    })
    const orders = client.structure('order')
    await expect(orders.execute('ORD-1', 'approve')).rejects.toMatchObject({ name: 'ApiError', status: 403, code: 'unavailable-start' })
    await expect(orders.execute('ORD-1', 'approve')).rejects.toMatchObject({ status: 409, code: 'active-execution-conflict' })
  })

  it('rejects an action code that cannot be addressed without sending anything', async () => {
    const { client, calls } = setup({})
    await expect(client.structure('order').execute('ORD-1', 'a/b')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    expect(calls).toHaveLength(0)
  })

  it('stops a catalog read when its signal is aborted', async () => {
    const { client, calls } = setup({ 'GET /business/instances/order/ORD-1/actions': [{ body: catalog }] })
    const leaving = new AbortController()
    leaving.abort()
    await expect(client.structure('order').actions('ORD-1', { signal: leaving.signal })).rejects.toThrow()
    expect(calls).toHaveLength(0)
  })
})

describe('process instances', () => {
  it('reads a Process Instance summary by id', async () => {
    const { client, calls } = setup({ 'GET /process-instances/PI-1': [{ body: summary }] })
    expect(await client.getRun('PI-1')).toEqual(summary)
    expect(calls[0]?.route).toBe('GET /process-instances/PI-1')
  })

  it('rejects a Process Instance that is not found or not allowed, with the API code', async () => {
    const { client } = setup({ 'GET /process-instances/PI-2': [apiFailure(403, 'process-instance-detail-denied', 'Denied.')] })
    await expect(client.getRun('PI-2')).rejects.toMatchObject({ name: 'ApiError', status: 403, code: 'process-instance-detail-denied' })
  })
})
