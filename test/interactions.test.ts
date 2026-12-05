import { describe, expect, it } from 'vitest'
import { setup } from './setup'

const record = { structureCode: 'order', instanceCode: 'ORD-1' }

/** A pending request as the API sends it; `context` is left out when not given. */
const request = (id: string, processInstanceId: string, context?: { structureCode: string; instanceCode: string }, placement = 'instanceAction') => ({
  id,
  processInstanceId,
  operationInstanceId: `OP-${id}`,
  definition: { presentation: 'Confirm the delivery address', placement, type: 'approval', roles: { approver: 'USR1' }, ...(context && { context }) },
  state: 'pending',
  dataScope: 'real',
  createdAt: '2030-01-01T10:00:00Z',
  answeredAt: null,
  response: null,
  responseSchema: { $ref: `/discovery/contracts/schemas/human-interaction-response-${id}` },
  links: { self: { method: 'GET', href: `/human-interactions/${id}` } },
  dueAt: '2030-01-02T10:00:00Z',
  resolutionReason: null,
  assignmentChanged: false,
  overdue: false,
  role: 'approver',
  round: 1,
})

const run = (id: string, definition: string) => ({ body: { id, definition, state: 'accepted' } })
const page = (...items: unknown[]) => ({ body: { items } })
/** A full page of requests that concern another record. */
const fullPage = () => page(...Array.from({ length: 100 }, (_, i) => request(`HI-other-${i}`, 'PI-other', { structureCode: 'order', instanceCode: 'ORD-2' })))
const apiFailure = (status: number, code: string, issues?: unknown[]) => ({ status, body: { error: { code, message: 'refused', issues } } })

describe('pending Human Interactions', () => {
  it('returns, as sent, the requests of this record whose run has this Process Definition', async () => {
    const placed = request('HI-1', 'PI-1', record)
    const assigned = request('HI-2', 'PI-1', record, 'assigned')
    const { client, calls } = setup({
      'GET /human-interactions': [
        page(
          placed,
          request('HI-3', 'PI-3', { structureCode: 'order', instanceCode: 'ORD-2' }),
          request('HI-4', 'PI-4', { structureCode: 'invoice', instanceCode: 'ORD-1' }),
          request('HI-5', 'PI-5'),
          request('HI-6', 'PI-6', record),
          assigned,
        ),
      ],
      'GET /process-instances/PI-1': [run('PI-1', 'order-approve')],
      'GET /process-instances/PI-6': [run('PI-6', 'order-cancel')],
    })
    expect(await client.structure('order').pendingInteractions('ORD-1', 'order-approve')).toEqual({ items: [placed, assigned] })
    expect(calls.map((call) => call.route + call.query)).toEqual([
      'GET /human-interactions?limit=100&offset=0',
      'GET /process-instances/PI-1',
      'GET /process-instances/PI-6',
    ])
  })

  it('reads every page until one is shorter than 100', async () => {
    const found = request('HI-1', 'PI-1', record)
    const { client, calls } = setup({
      'GET /human-interactions': [fullPage(), fullPage(), page(found)],
      'GET /process-instances/PI-1': [run('PI-1', 'order-approve')],
    })
    expect(await client.structure('order').pendingInteractions('ORD-1', 'order-approve')).toEqual({ items: [found] })
    expect(calls.map((call) => call.query).filter(Boolean)).toEqual(['?limit=100&offset=0', '?limit=100&offset=100', '?limit=100&offset=200'])
  })

  it('reads no run when no request concerns the record', async () => {
    const { client, calls } = setup({ 'GET /human-interactions': [fullPage(), page()] })
    expect(await client.structure('order').pendingInteractions('ORD-1', 'order-approve')).toEqual({ items: [] })
    expect(calls).toHaveLength(2)
  })

  it('rejects when a page cannot be read', async () => {
    const { client } = setup({ 'GET /human-interactions': [fullPage(), apiFailure(500, 'internal_error')] })
    await expect(client.structure('order').pendingInteractions('ORD-1', 'order-approve')).rejects.toMatchObject({ name: 'ApiError', status: 500, code: 'internal_error' })
  })

  it('rejects when a run cannot be read, even after another one matched', async () => {
    const { client } = setup({
      'GET /human-interactions': [page(request('HI-1', 'PI-1', record), request('HI-2', 'PI-2', record))],
      'GET /process-instances/PI-1': [run('PI-1', 'order-approve')],
      'GET /process-instances/PI-2': [apiFailure(403, 'process-instance-detail-denied')],
    })
    await expect(client.structure('order').pendingInteractions('ORD-1', 'order-approve')).rejects.toMatchObject({ status: 403, code: 'process-instance-detail-denied' })
  })

  it('reads nothing more once aborted between pages', async () => {
    const leaving = new AbortController()
    const { client, calls } = setup({ 'GET /human-interactions': [abortingAfter(leaving, fullPage()), page()] })
    await expect(client.structure('order').pendingInteractions('ORD-1', 'order-approve', { signal: leaving.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(1)
  })

  it('reads no further run once aborted', async () => {
    const leaving = new AbortController()
    const { client, calls } = setup({
      'GET /human-interactions': [page(request('HI-1', 'PI-1', record), request('HI-2', 'PI-2', record))],
      'GET /process-instances/PI-1': [abortingAfter(leaving, run('PI-1', 'order-approve'))],
      'GET /process-instances/PI-2': [run('PI-2', 'order-approve')],
    })
    await expect(client.structure('order').pendingInteractions('ORD-1', 'order-approve', { signal: leaving.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls.map((call) => call.route)).toEqual(['GET /human-interactions', 'GET /process-instances/PI-1'])
  })
})

describe('responding to a Human Interaction', () => {
  it('posts the body as given and returns the updated request', async () => {
    const answered = { ...request('HI-1', 'PI-1', record), state: 'answered', response: { value: 'approved', comment: 'Looks right' } }
    const { client, calls } = setup({ 'POST /human-interactions/HI-1/responses': [{ body: answered }] })
    expect(await client.respond('HI-1', { value: 'approved', comment: 'Looks right' })).toEqual(answered)
    expect(calls[0]?.body).toBe('{"value":"approved","comment":"Looks right"}')
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
  })

  it('rejects an invalid, late or already answered response with the API code and issues', async () => {
    const issues = [{ path: 'value', code: 'invalid-human-interaction-input', message: 'Response does not match the declared choices.' }]
    const { client } = setup({
      'POST /human-interactions/HI-1/responses': [
        apiFailure(400, 'invalid-human-interaction-input', issues),
        apiFailure(409, 'response-deadline-exceeded'),
        apiFailure(409, 'human-interaction-already-answered'),
      ],
    })
    await expect(client.respond('HI-1', { value: 'maybe' })).rejects.toMatchObject({ name: 'ApiError', status: 400, code: 'invalid-human-interaction-input', issues })
    await expect(client.respond('HI-1', { value: 'approved' })).rejects.toMatchObject({ status: 409, code: 'response-deadline-exceeded' })
    await expect(client.respond('HI-1', { value: 'approved' })).rejects.toMatchObject({ status: 409, code: 'human-interaction-already-answered' })
  })

  it('sends nothing for an id that cannot be addressed or once aborted', async () => {
    const { client, calls } = setup({})
    await expect(client.respond('..', { value: 'done' })).rejects.toMatchObject({ code: 'invalid_path_segment' })
    const leaving = new AbortController()
    leaving.abort()
    await expect(client.respond('HI-1', { value: 'done' }, { signal: leaving.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)
  })
})

/** A reply whose request is answered, after which the caller leaves. */
function abortingAfter(leaving: AbortController, reply: { body: unknown }) {
  return {
    get body() {
      leaving.abort()
      return reply.body
    },
  }
}
