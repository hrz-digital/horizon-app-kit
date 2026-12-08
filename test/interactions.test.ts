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
  it('exposes respond under interaction and removes top-level respond', async () => {
    const answered = { ...request('HI-1', 'PI-1', record), state: 'answered', response: { value: 'approved', comment: 'Looks right' } }
    const { client, calls } = setup({
      'POST /human-interactions/HI-1/responses': [{ body: answered }],
      'POST /human-interactions/HI-2/responses': [{ body: { ...request('HI-2', 'PI-1', record), state: 'answered', response: { value: 'done' } } }],
    })
    expect('respond' in client).toBe(false)
    expect(await client.interaction.respond('HI-1', { value: 'approved', comment: 'Looks right' })).toEqual(answered)
    await client.interaction.respond('HI-2')
    expect(calls[0]?.body).toBe('{"value":"approved","comment":"Looks right"}')
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
    expect(calls[1]?.body).toBe('{}')
  })

  it('supports action, approval, review, optional/required comments and legacy dictionaries', async () => {
    const { client, calls } = setup({
      'POST /human-interactions/HI-1/responses': [
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
        { body: request('HI-1', 'PI-1', record) },
      ],
    })
    await client.interaction.respond('HI-1', { value: 'done', comment: 'Completed' })
    await client.interaction.respond('HI-1', { value: 'approved' })
    await client.interaction.respond('HI-1', { value: 'rejected', comment: 'Missing invoice' })
    await client.interaction.respond('HI-1', { value: 'revision', comment: 'Clarify scope' })
    await client.interaction.respond('HI-1', { value: 'denied', comment: 'Out of policy' })
    await client.interaction.respond('HI-1', { value: true })
    await client.interaction.respond('HI-1', { value: 'declined' })
    await client.interaction.respond('HI-1', { quantity: 3, note: 'Legacy input' })
    expect(calls.map((call) => call.body)).toEqual([
      '{"value":"done","comment":"Completed"}',
      '{"value":"approved"}',
      '{"value":"rejected","comment":"Missing invoice"}',
      '{"value":"revision","comment":"Clarify scope"}',
      '{"value":"denied","comment":"Out of policy"}',
      '{"value":true}',
      '{"value":"declined"}',
      '{"quantity":3,"note":"Legacy input"}',
    ])
  })

  it('rejects an invalid, blank comment, late or already answered response with the API code and issues', async () => {
    const issues = [{ path: 'value', code: 'invalid-human-interaction-input', message: 'Response does not match the declared choices.' }]
    const commentIssues = [{ path: 'comment', code: 'invalid-human-interaction-input', message: 'A comment is required for revision and denial.' }]
    const { client } = setup({
      'POST /human-interactions/HI-1/responses': [
        apiFailure(400, 'invalid-human-interaction-input', issues),
        apiFailure(400, 'invalid-human-interaction-input', commentIssues),
        apiFailure(409, 'response-deadline-exceeded'),
        apiFailure(409, 'human-interaction-already-answered'),
        apiFailure(403, 'human-interaction-wrong-responder'),
      ],
    })
    await expect(client.interaction.respond('HI-1', { value: 'maybe' } as never)).rejects.toMatchObject({ name: 'ApiError', status: 400, code: 'invalid-human-interaction-input', issues })
    await expect(client.interaction.respond('HI-1', { value: 'revision', comment: '   ' })).rejects.toMatchObject({ name: 'ApiError', status: 400, code: 'invalid-human-interaction-input', issues: commentIssues })
    await expect(client.interaction.respond('HI-1', { value: 'approved' })).rejects.toMatchObject({ status: 409, code: 'response-deadline-exceeded' })
    await expect(client.interaction.respond('HI-1', { value: 'approved' })).rejects.toMatchObject({ status: 409, code: 'human-interaction-already-answered' })
    await expect(client.interaction.respond('HI-1', { value: 'done' })).rejects.toMatchObject({ status: 403, code: 'human-interaction-wrong-responder' })
  })

  it('sends nothing for an id that cannot be addressed or once aborted', async () => {
    const { client, calls } = setup({})
    await expect(client.interaction.respond('..', { value: 'done' })).rejects.toMatchObject({ code: 'invalid_path_segment' })
    const leaving = new AbortController()
    leaving.abort()
    await expect(client.interaction.respond('HI-1', { value: 'done' }, { signal: leaving.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)
  })

  it('checks typed response shapes at compile time while keeping legacy shapes', () => {
    const { client } = setup({})
    const verifyTypes = () => {
      void client.interaction.respond('HI-1')
      void client.interaction.respond('HI-1', {})
      void client.interaction.respond('HI-1', { value: 'done' })
      void client.interaction.respond('HI-1', { value: 'approved' })
      void client.interaction.respond('HI-1', { value: 'rejected', comment: 'No' })
      void client.interaction.respond('HI-1', { value: 'revision', comment: 'Fix it' })
      void client.interaction.respond('HI-1', { value: 'denied', comment: 'Denied' })
      void client.interaction.respond('HI-1', { value: true })
      void client.interaction.respond('HI-1', { value: 'declined' })
      void client.interaction.respond('HI-1', { customInput: 'value' })
      // @ts-expect-error unknown choice is rejected
      void client.interaction.respond('HI-1', { value: 'maybe' })
      // @ts-expect-error review revision requires comment
      void client.interaction.respond('HI-1', { value: 'revision' })
      // @ts-expect-error review denied requires comment
      void client.interaction.respond('HI-1', { value: 'denied' })
    }
    expect(typeof verifyTypes).toBe('function')
  })
})

describe('Human Interaction choices', () => {
  const detail = (id: string, type: 'action' | 'approval' | 'review', role?: string) => ({
    ...request(id, 'PI-1', record),
    definition: { presentation: 'Review order', placement: 'assigned', type },
    ...(role ? { role } : {}),
  })

  it.each([
    ['approval', undefined, ['approved', 'rejected'], ['approved', 'rejected']],
    ['review', 'reviewer', ['approved', 'revision', 'denied'], ['approved', 'revision', 'denied']],
    ['review', 'revision', ['done'], ['done']],
  ] as const)('reads %s (role %s) detail and schema choices', async (type, role, schemaEnum, expected) => {
    const { client, calls } = setup({
      'GET /human-interactions/HI-1': [{ body: detail('HI-1', type, role) }],
      'GET /discovery/contracts/schemas/human-interaction-response-HI-1': [
        { body: { type: 'object', properties: { value: { type: 'string', enum: schemaEnum } } } },
      ],
    })
    expect(await client.interaction.choices('HI-1')).toEqual(expected)
    expect(calls.map((call) => call.route)).toEqual([
      'GET /human-interactions/HI-1',
      'GET /discovery/contracts/schemas/human-interaction-response-HI-1',
    ])
  })

  it('returns [] immediately for action without fetching responseSchema', async () => {
    const { client, calls } = setup({
      'GET /human-interactions/HI-1': [{ body: { ...detail('HI-1', 'action', 'responsible'), responseSchema: {} } }],
      'GET /discovery/contracts/schemas/human-interaction-response-HI-1': [apiFailure(404, 'not_found')],
    })
    expect(await client.interaction.choices('HI-1')).toEqual([])
    expect(calls.map((call) => call.route)).toEqual(['GET /human-interactions/HI-1'])
  })

  it('enforces same-origin paths on the schema link and id segment checks', async () => {
    const { client, calls } = setup({
      'GET /human-interactions/HI-1': [
        { body: { ...detail('HI-1', 'approval'), responseSchema: { $ref: 'https://evil.example.test/schema' } } },
        { body: { ...detail('HI-1', 'approval'), responseSchema: { $ref: '//evil.example.test/schema' } } },
        { body: { ...detail('HI-1', 'approval'), responseSchema: { $ref: 'relative/schema' } } },
        { body: { ...detail('HI-1', 'approval'), responseSchema: {} } },
      ],
    })
    await expect(client.interaction.choices('..')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    await expect(client.interaction.choices('HI-1')).rejects.toThrow('not an API path')
    await expect(client.interaction.choices('HI-1')).rejects.toThrow('not an API path')
    await expect(client.interaction.choices('HI-1')).rejects.toThrow('not an API path')
    await expect(client.interaction.choices('HI-1')).rejects.toMatchObject({ code: 'invalid_response' })
    expect(calls.every((call) => call.route === 'GET /human-interactions/HI-1')).toBe(true)
  })

  it('preserves AbortSignal and API errors across detail and schema requests', async () => {
    const preAborted = new AbortController()
    preAborted.abort()
    const between = new AbortController()
    const { client, calls } = setup({
      'GET /human-interactions/HI-1': [
        apiFailure(403, 'human-interaction-wrong-responder'),
        { body: detail('HI-1', 'approval') },
        abortingAfter(between, { body: detail('HI-1', 'approval') }),
      ],
      'GET /discovery/contracts/schemas/human-interaction-response-HI-1': [
        apiFailure(404, 'not_found'),
        { body: {} },
      ],
    })
    await expect(client.interaction.choices('HI-1', { signal: preAborted.signal })).rejects.toMatchObject({ name: 'AbortError' })
    await expect(client.interaction.choices('HI-1')).rejects.toMatchObject({ status: 403, code: 'human-interaction-wrong-responder' })
    await expect(client.interaction.choices('HI-1')).rejects.toMatchObject({ status: 404, code: 'not_found' })
    await expect(client.interaction.choices('HI-1', { signal: between.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls.filter((call) => call.route === 'GET /discovery/contracts/schemas/human-interaction-response-HI-1')).toHaveLength(1)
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
