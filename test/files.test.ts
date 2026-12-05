import { afterEach, describe, expect, it, vi } from 'vitest'
import { setup, signIn } from './setup'

const uploads = 'POST /business/instances/order/ORD-1/assets/drawing/uploads'
const storage = 'https://files.example.test/staging/upl_1'
const transfer = `PUT ${storage}`
const complete = 'POST /business/asset-uploads/upl_1/complete'

// SHA-256 of "abc", the published test vector.
const checksum = 'sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const storageHeaders = { 'Content-Type': 'text/plain', 'X-Amz-Checksum-Sha256': 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=' }

const accepted = (href = `${storage}?signature=s`) => ({
  uploadId: 'upl_1',
  upload: { method: 'PUT', href, headers: storageHeaders },
  complete: { method: 'POST', href: '/business/asset-uploads/upl_1/complete' },
  expiresAt: '2030-01-01T10:10:00Z',
})
const completed = {
  asset: { assetId: 'AST1', fileName: 'note.txt', contentType: 'text/plain', size: 3, checksum, version: 1, history: [], download: { method: 'GET', href: '/business/assets/AST1/download' } },
  instanceRevision: 4,
}
const cancel = 'DELETE /business/asset-uploads/upl_1'
const note = () => new File(['abc'], 'note.txt', { type: 'text/plain' })

describe('files', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('requests the upload, transfers the bytes and completes it, in that order', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      [uploads]: [{ status: 201, body: accepted() }],
      [transfer]: [{ raw: '' }],
      [complete]: [{ body: completed }],
    })
    await client.login('ana', 'secret')
    calls.length = 0

    expect(await client.structure('order').upload('ORD-1', 'drawing', note())).toEqual(completed)

    expect(calls.map((call) => call.route)).toEqual([uploads, transfer, complete])
    const [request, bytes, confirm] = calls
    expect(JSON.parse(request!.body as string)).toEqual({ intent: 'replace', fileName: 'note.txt', contentType: 'text/plain', size: 3, checksum })
    expect(bytes!.query).toBe('?signature=s')
    expect(new TextDecoder().decode(bytes!.body as ArrayBuffer)).toBe('abc')
    expect(Object.fromEntries(bytes!.headers)).toEqual({ 'content-type': 'text/plain', 'x-amz-checksum-sha256': storageHeaders['X-Amz-Checksum-Sha256'] })
    expect(bytes!.credentials).toBe('omit')
    expect(request!.headers.get('Authorization')).toBe('Bearer first')
    expect(confirm!.headers.get('Authorization')).toBe('Bearer first')
    expect(confirm!.body).toBeUndefined()
  })

  it('sends neither token nor cookies to an address relative to the API origin', async () => {
    const staging = '/business/asset-uploads/upl_1/staging/t'
    const { client, calls } = setup({
      ...structuredClone(signIn),
      [uploads]: [{ status: 201, body: accepted(staging) }],
      [`PUT ${staging}`]: [{ status: 204 }],
      [complete]: [{ body: completed }],
    })
    await client.login('ana', 'secret')
    await client.structure('order').upload('ORD-1', 'drawing', note())
    const bytes = calls.find((call) => call.route === `PUT ${staging}`)!
    expect(bytes.headers.has('Authorization')).toBe(false)
    expect(bytes.credentials).toBe('omit')
  })

  it.each([
    [{ intent: 'add' } as const, { intent: 'add' }],
    [{ assetId: 'AST1', version: 2 }, { intent: 'replace', assetId: 'AST1', version: 2 }],
  ])('asks for the upload with %j', async (options, members) => {
    const { client, calls } = setup({ [uploads]: [{ status: 201, body: accepted() }], [transfer]: [{ raw: '' }], [complete]: [{ body: completed }] })
    await client.structure('order').upload('ORD-1', 'drawing', note(), options)
    expect(JSON.parse(calls[0]!.body as string)).toEqual({ ...members, fileName: 'note.txt', contentType: 'text/plain', size: 3, checksum })
  })

  it('accepts a Blob with a name', async () => {
    const { client, calls } = setup({ [uploads]: [{ status: 201, body: accepted() }], [transfer]: [{ raw: '' }], [complete]: [{ body: completed }] })
    await client.structure('order').upload('ORD-1', 'drawing', new Blob(['abc'], { type: 'text/plain' }), { fileName: 'sketch.txt' })
    expect(JSON.parse(calls[0]!.body as string)).toMatchObject({ fileName: 'sketch.txt', contentType: 'text/plain', size: 3, checksum })
  })

  it('refuses a Blob without a name', async () => {
    const { client, calls } = setup({})
    const orders = client.structure('order')
    // @ts-expect-error a Blob needs a name
    await expect(orders.upload('ORD-1', 'drawing', new Blob(['abc']))).rejects.toMatchObject({ name: 'ApiError', code: 'file_name_required' })
    expect(calls).toHaveLength(0)
  })

  it('reports a context without checksums, before calling the API', async () => {
    vi.stubGlobal('crypto', {})
    const { client, calls } = setup({})
    await expect(client.structure('order').upload('ORD-1', 'drawing', note())).rejects.toMatchObject({ name: 'ApiError', code: 'secure_context_required' })
    expect(calls).toHaveLength(0)
  })

  it('reports a refused upload request with the API code, with nothing to cancel', async () => {
    const error = { code: 'invalid_input', message: 'Content type is not accepted.' }
    const { client, calls } = setup({ [uploads]: [{ status: 400, body: { error } }] })
    await expect(client.structure('order').upload('ORD-1', 'drawing', note())).rejects.toMatchObject({ name: 'ApiError', status: 400, ...error })
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['a storage host that refuses the bytes', { [transfer]: [{ status: 403, raw: '<Error><Code>AccessDenied</Code></Error>' }] }, { status: 403, code: 'request_failed' }],
    ['a storage host that cannot be reached', {}, { status: 0, code: 'server_unreachable' }],
    ['a refused completion', { [transfer]: [{ raw: '' }], [complete]: [{ status: 410, body: { error: { code: 'upload_expired', message: 'Upload expired.' } } }] }, { status: 410, code: 'upload_expired' }],
    ['a completion that cannot be read', { [transfer]: [{ raw: '' }], [complete]: [{ raw: 'not JSON' }] }, { status: 0, code: 'upload_failed' }],
  ])('cancels the upload after %s', async (_, replies, failure) => {
    for (const cancelling of [{ status: 204 }, { status: 404, body: { error: { code: 'not_found', message: 'Not found.' } } }, undefined]) {
      const { client, calls } = setup({ ...structuredClone(replies), [uploads]: [{ status: 201, body: accepted() }], [cancel]: cancelling ? [cancelling] : [] })
      await expect(client.structure('order').upload('ORD-1', 'drawing', note())).rejects.toMatchObject({ name: 'ApiError', ...failure })
      expect(calls.at(-1)?.route).toBe(cancel)
    }
  })

  it('never sends the token to a completion address on another host, and cancels', async () => {
    const answer = { ...accepted(), complete: { method: 'POST', href: 'https://files.example.test/complete' } }
    const { client, calls } = setup({ ...structuredClone(signIn), [uploads]: [{ status: 201, body: answer }], [transfer]: [{ raw: '' }], [cancel]: [{ status: 204 }] })
    await client.login('ana', 'secret')
    calls.length = 0
    await expect(client.structure('order').upload('ORD-1', 'drawing', note())).rejects.toMatchObject({ name: 'ApiError', code: 'upload_failed' })
    expect(calls.map((call) => call.route)).toEqual([uploads, transfer, cancel])
  })

  it('cancels an upload that is aborted part way, and rejects with the abort error', async () => {
    const leaving = new AbortController()
    const reply = {
      raw: '',
      get status() {
        leaving.abort()
        return 200
      },
    }
    const { client, calls } = setup({ [uploads]: [{ status: 201, body: accepted() }], [transfer]: [reply], [cancel]: [{ status: 204 }] })
    await expect(client.structure('order').upload('ORD-1', 'drawing', note(), { signal: leaving.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls.map((call) => call.route)).toEqual([uploads, transfer, cancel])
  })

  it('sends nothing when the signal is already aborted', async () => {
    const { client, calls } = setup({})
    await expect(client.structure('order').upload('ORD-1', 'drawing', note(), { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)
  })
})
