import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UploadOptions } from '../src'
import { broken, setup, signIn } from './setup'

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
    }, { workspace: 'draft-orders' })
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
    expect(request!.headers.get('Horizon-Workspace')).toBe('draft-orders')
    expect(confirm!.headers.get('Horizon-Workspace')).toBe('draft-orders')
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

  it('takes the file to replace only with its version', () => {
    // @ts-expect-error an assetId needs the version that was read
    const alone: UploadOptions = { assetId: 'AST1' }
    // @ts-expect-error a version belongs to an assetId
    const unpaired: UploadOptions = { version: 2 }
    expect([alone, unpaired]).toHaveLength(2)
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

  it.each([
    ['a file that cannot be read', () => Object.assign(note(), { arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')) })],
    ['a checksum that cannot be computed', () => (vi.stubGlobal('crypto', { subtle: { digest: () => Promise.reject(new Error('no digest')) } }), note())],
  ])('rejects with ApiError for %s, before calling the API', async (_, file) => {
    const { client, calls } = setup({})
    await expect(client.structure('order').upload('ORD-1', 'drawing', file())).rejects.toMatchObject({ name: 'ApiError', status: 0, code: 'file_read_failed' })
    expect(calls).toHaveLength(0)
  })

  it('rejects with the abort reason when aborted while the file is read', async () => {
    const leaving = new AbortController()
    const reason = new Error('left the page')
    const file = Object.assign(note(), {
      arrayBuffer: () => {
        leaving.abort(reason)
        return Promise.reject(new DOMException('gone', 'NotReadableError'))
      },
    })
    const { client, calls } = setup({})
    await expect(client.structure('order').upload('ORD-1', 'drawing', file, { signal: leaving.signal })).rejects.toBe(reason)
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['the transfer', { [transfer]: [] }, transfer],
    ['the completion', { [transfer]: [{ raw: '' }] }, complete],
  ])('cancels and rejects with the abort reason when aborted during %s', async (_, replies, during) => {
    const leaving = new AbortController()
    const reason = new Error('left the page')
    const reply = {
      raw: broken(),
      get status() {
        leaving.abort(reason)
        return 500
      },
    }
    const { client, calls } = setup({ ...structuredClone(replies), [during]: [reply], [uploads]: [{ status: 201, body: accepted() }], [cancel]: [{ status: 204 }] })
    await expect(client.structure('order').upload('ORD-1', 'drawing', note(), { signal: leaving.signal })).rejects.toBe(reason)
    expect(calls.at(-1)?.route).toBe(cancel)
  })

  it('completes with the method the API names', async () => {
    const answer = { ...accepted(), complete: { method: 'PUT', href: '/business/asset-uploads/upl_1/complete' } }
    const confirm = 'PUT /business/asset-uploads/upl_1/complete'
    const { client, calls } = setup({ ...structuredClone(signIn), [uploads]: [{ status: 201, body: answer }], [transfer]: [{ raw: '' }], [confirm]: [{ body: completed }] })
    await client.login('ana', 'secret')
    expect(await client.structure('order').upload('ORD-1', 'drawing', note())).toEqual(completed)
    expect(calls.at(-1)!.route).toBe(confirm)
    expect(calls.at(-1)!.headers.get('Authorization')).toBe('Bearer first')
  })

  it('sends nothing when the signal is already aborted', async () => {
    const { client, calls } = setup({})
    await expect(client.structure('order').upload('ORD-1', 'drawing', note(), { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)
  })
})

const download = 'GET /business/assets/AST1/download'
const object = 'https://files.example.test/objects/AST1'
const link = (href = `${object}?signature=s`) => ({ download: { method: 'GET', href, expiresAt: '2030-01-01T10:01:00Z' } })
const attachment = (disposition: string, type: string) => ({ 'Content-Type': type, 'Content-Disposition': disposition })

describe('download', () => {
  it('returns the bytes the API sends as an attachment, with the file name', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      [download]: [{ raw: 'abc', headers: attachment('attachment; filename="blue note.txt"', 'text/plain') }],
    })
    await client.login('ana', 'secret')
    const result = await client.download('AST1')
    expect(result.fileName).toBe('blue note.txt')
    expect(result.blob.type).toBe('text/plain')
    expect(await result.blob.text()).toBe('abc')
    expect(calls.at(-1)!.headers.get('Authorization')).toBe('Bearer first')
  })
})

describe('download through a link', () => {
  it('fetches the link without token or cookies, in the same result shape', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      [download]: [{ body: link(), headers: { 'Content-Type': 'application/json; charset=utf-8' } }],
      [`GET ${object}`]: [{ raw: 'abc', headers: { 'Content-Type': 'text/plain' } }],
    })
    await client.login('ana', 'secret')
    const result = await client.download('AST1')
    expect(result.fileName).toBeUndefined()
    expect(result.blob.type).toBe('text/plain')
    expect(await result.blob.text()).toBe('abc')
    const bytes = calls.at(-1)!
    expect(bytes.query).toBe('?signature=s')
    expect([...bytes.headers]).toEqual([])
    expect(bytes.credentials).toBe('omit')
  })

  it('returns a JSON file served as an attachment as the file, even when it looks like a link', async () => {
    const contents = JSON.stringify(link())
    const { client, calls } = setup({ [download]: [{ raw: contents, headers: attachment('attachment; filename="links.json"', 'application/json') }] })
    const result = await client.download('AST1')
    expect(result.fileName).toBe('links.json')
    expect(await result.blob.text()).toBe(contents)
    expect(calls).toHaveLength(1)
  })
})

describe('download failures', () => {
  it.each([
    ['a storage host that refuses', { [`GET ${object}`]: [{ status: 403, raw: '<Error><Code>AccessDenied</Code></Error>' }] }, { status: 403, code: 'request_failed' }],
    ['a storage host that cannot be reached', {}, { status: 0, code: 'server_unreachable' }],
    ['contents that break off', { [`GET ${object}`]: [{ raw: broken() }] }, { status: 0, code: 'download_failed' }],
  ])('rejects with ApiError after %s', async (_, replies, failure) => {
    const { client } = setup({ ...replies, [download]: [{ body: link(), headers: { 'Content-Type': 'application/json' } }] })
    await expect(client.download('AST1')).rejects.toMatchObject({ name: 'ApiError', ...failure })
  })

  it.each([
    ['not JSON', 'not JSON'],
    ['without an address', '{}'],
  ])('rejects with ApiError for a link answer that is %s', async (_, raw) => {
    const { client, calls } = setup({ [download]: [{ raw, headers: { 'Content-Type': 'application/json' } }] })
    await expect(client.download('AST1')).rejects.toMatchObject({ name: 'ApiError', code: 'download_failed' })
    expect(calls).toHaveLength(1)
  })

  it('reports a refusal of the API with its code', async () => {
    const error = { code: 'asset_unavailable', message: 'Asset is unavailable.' }
    const { client, calls } = setup({ [download]: [{ status: 404, body: { error } }] })
    await expect(client.download('AST1')).rejects.toMatchObject({ name: 'ApiError', status: 404, ...error })
    expect(calls).toHaveLength(1)
  })

  it.each([200, 404])('rejects with the abort reason when aborted while a %i answer is read', async (answered) => {
    const leaving = new AbortController()
    const reason = new Error('left the page')
    const reply = {
      raw: broken(),
      get status() {
        leaving.abort(reason)
        return answered
      },
    }
    const { client } = setup({ [download]: [reply] })
    await expect(client.download('AST1', { signal: leaving.signal })).rejects.toBe(reason)
  })

  it('stops with the abort error when the signal aborts before the link is fetched', async () => {
    const leaving = new AbortController()
    const reply = {
      body: link(),
      headers: { 'Content-Type': 'application/json' },
      get status() {
        leaving.abort()
        return 200
      },
    }
    const { client, calls } = setup({ [download]: [reply] })
    await expect(client.download('AST1', { signal: leaving.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(1)
  })
})

describe('file names', () => {
  it('reads a name the API sends as UTF-8', async () => {
    // A header is read byte by byte: these are the two UTF-8 bytes of "é".
    const { client } = setup({ [download]: [{ raw: 'abc', headers: attachment('attachment; filename="caf\u00c3\u00a9.txt"', 'text/plain') }] })
    expect((await client.download('AST1')).fileName).toBe('café.txt')
  })

  it('keeps a name that is not UTF-8 as it was read', async () => {
    const { client } = setup({ [download]: [{ raw: 'abc', headers: attachment('attachment; filename="caf\u00e9.txt"', 'text/plain') }] })
    expect((await client.download('AST1')).fileName).toBe('café.txt')
  })

  it('takes the name a storage host tells, and allows a missing one', async () => {
    const { client } = setup({
      [download]: [{ body: link(), headers: { 'Content-Type': 'application/json' } }, { raw: 'abc' }],
      [`GET ${object}`]: [{ raw: 'abc', headers: attachment('attachment; filename="stored.txt"', 'text/plain') }],
    })
    expect((await client.download('AST1')).fileName).toBe('stored.txt')
    expect((await client.download('AST1')).fileName).toBeUndefined()
  })
})

describe('removing files', () => {
  const remove = 'DELETE /business/assets/AST1'
  const clear = 'DELETE /business/instances/order/ORD%201/assets/photos'
  const removed = { asset: { assetId: 'AST1', fileName: 'note.txt', state: 'deleted' }, state: 'soft-deleted', instanceRevision: 5 }

  it('deletes one file', async () => {
    const { client, calls } = setup({ ...structuredClone(signIn), [remove]: [{ body: removed }] })
    await client.login('ana', 'secret')
    expect(await client.deleteFile('AST1')).toEqual(removed)
    expect(calls.at(-1)!.route).toBe(remove)
    expect(calls.at(-1)!.headers.get('Authorization')).toBe('Bearer first')
    expect(calls.at(-1)!.body).toBeUndefined()
  })

  it('clears a multi-file Field', async () => {
    const { client, calls } = setup({ [clear]: [{ body: { instanceRevision: 6 } }, { status: 204 }] })
    const orders = client.structure('order')
    expect(await orders.clearFile('ORD 1', 'photos')).toEqual({ instanceRevision: 6 })
    expect(await orders.clearFile('ORD 1', 'photos')).toBeUndefined()
    expect(calls.map((call) => call.route)).toEqual([clear, clear])
    expect(calls[0]!.body).toBeUndefined()
  })

  it('reports a refusal with the API code', async () => {
    const error = { code: 'invalid_input', message: 'Clear requires an assetList Field.' }
    const { client } = setup({ [clear]: [{ status: 400, body: { error } }], [remove]: [{ status: 409, body: { error: { code: 'asset_state_conflict', message: 'Changed.' } } }] })
    await expect(client.structure('order').clearFile('ORD 1', 'photos')).rejects.toMatchObject({ name: 'ApiError', status: 400, ...error })
    await expect(client.deleteFile('AST1')).rejects.toMatchObject({ name: 'ApiError', status: 409, code: 'asset_state_conflict' })
  })

  it('encodes ids and codes, and stops on an aborted signal', async () => {
    const { client, calls } = setup({})
    const signal = AbortSignal.abort()
    const orders = client.structure('order')
    for (const call of [() => client.download('AST1', { signal }), () => client.deleteFile('AST1', { signal }), () => orders.clearFile('ORD-1', 'photos', { signal })]) {
      await expect(call()).rejects.toMatchObject({ name: 'AbortError' })
    }
    for (const call of [() => client.download('..'), () => client.deleteFile('a/b'), () => orders.clearFile('ORD-1', '')]) {
      await expect(call()).rejects.toMatchObject({ name: 'ApiError', code: 'invalid_path_segment' })
    }
    expect(calls).toHaveLength(0)
  })
})
