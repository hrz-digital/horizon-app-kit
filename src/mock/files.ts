import type { Request } from './data'
import { MockError, notFound, now, structureOf, type MockAsset } from './store'

/** Files live in browser storage, so they are kept small. */
const maxBytes = 500 * 1024

export interface PendingUpload {
  asset: MockAsset
  replaces?: string
}

function fieldKind(request: Request, structure: string, field: string) {
  const kind = structureOf(request.definition, structure).files?.[field]
  if (!kind) throw new MockError('not_found', `The mock has no file Field "${field}" on "${structure}".`, 404)
  return kind
}

/** The Field value as the API sends it: one file, or a list. */
function write(request: Request, structure: string, code: string, field: string) {
  const record = request.context.record(structure, code)
  const files = request.state.assets
    .filter((asset) => asset.structure === structure && asset.record === code && asset.field === field)
    .map(({ data: _, structure: __, record: ___, field: ____, ...asset }) => ({
      ...asset,
      history: [],
      download: { method: 'GET', href: `/business/assets/${asset.assetId}/download` },
    }))
  const value = fieldKind(request, structure, field) === 'many' ? files : files[0]
  if (value && (!Array.isArray(value) || value.length)) record.fields[field] = value
  else delete record.fields[field]
  record.revision += 1
  record.updatedAt = now()
  request.state.changes.push({ structureCode: structure, instanceCode: code, kind: 'updated' })
  return { files, instanceRevision: record.revision }
}

export function requestUpload(request: Request, pending: Map<string, PendingUpload>, structure: string, code: string, field: string) {
  const kind = fieldKind(request, structure, field)
  request.context.record(structure, code)
  const { intent, assetId, fileName, contentType, size, checksum } = request.body
  if (!contentType) throw new MockError('validation_failed', 'The file needs a content type.')
  if (size > maxBytes) throw new MockError('validation_failed', 'The demonstration accepts files up to 500 KB.')
  const held = request.state.assets.some((asset) => asset.structure === structure && asset.record === code && asset.field === field)
  if (kind === 'many' && intent === 'replace' && !assetId && held) {
    throw new MockError('asset_state_conflict', 'Give intent "add", or the file to replace.', 409)
  }
  const id = `upl-${++request.state.sequence}`
  const asset = { assetId: `asset-${request.state.sequence}`, structure, record: code, field, fileName, contentType, size, checksum, version: 1, data: '' }
  pending.set(id, { asset, replaces: intent === 'add' ? undefined : (assetId ?? (kind === 'one' ? '*' : undefined)) })
  return {
    uploadId: id,
    upload: { method: 'PUT', href: `/mock-storage/${id}`, headers: {} },
    complete: { method: 'POST', href: `/business/asset-uploads/${id}/complete` },
  }
}

export function store(pending: Map<string, PendingUpload>, id: string, bytes: ArrayBuffer) {
  const upload = pending.get(id)
  if (!upload) throw notFound()
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  upload.asset.data = btoa(binary)
}

export function complete(request: Request, pending: Map<string, PendingUpload>, id: string) {
  const upload = pending.get(id)
  if (!upload) throw notFound()
  pending.delete(id)
  const { asset, replaces } = upload
  const { structure, record, field } = asset
  request.state.assets = request.state.assets.filter(
    (held) => !(held.structure === structure && held.record === record && held.field === field && (replaces === '*' || held.assetId === replaces)),
  )
  request.state.assets.push(asset)
  const written = write(request, structure, record, field)
  return { asset: written.files.find((file) => file.assetId === asset.assetId), instanceRevision: written.instanceRevision }
}

function assetOf(request: Request, assetId: string) {
  const asset = request.state.assets.find((held) => held.assetId === assetId)
  if (!asset) throw new MockError('asset_unavailable', 'The file is not available.', 404)
  request.context.record(asset.structure, asset.record)
  return asset
}

export function download(request: Request, assetId: string) {
  const asset = assetOf(request, assetId)
  // A header holds bytes, so the name travels as UTF-8, as the API sends it.
  const name = String.fromCharCode(...new TextEncoder().encode(asset.fileName.replace(/["\r\n]/g, '_')))
  return new Response(Uint8Array.from(atob(asset.data), (char) => char.charCodeAt(0)), {
    headers: { 'Content-Type': asset.contentType, 'Content-Disposition': `attachment; filename="${name}"` },
  })
}

export function deleteFile(request: Request, assetId: string) {
  const asset = assetOf(request, assetId)
  request.state.assets.splice(request.state.assets.indexOf(asset), 1)
  const { instanceRevision } = write(request, asset.structure, asset.record, asset.field)
  return { asset: { assetId, fileName: asset.fileName }, state: 'soft-deleted', instanceRevision }
}

export function clearFile(request: Request, structure: string, code: string, field: string) {
  if (fieldKind(request, structure, field) !== 'many') throw new MockError('invalid_input', 'This Field holds one file.')
  const kept = request.state.assets.filter((asset) => !(asset.structure === structure && asset.record === code && asset.field === field))
  if (kept.length === request.state.assets.length) return undefined
  request.state.assets = kept
  return { instanceRevision: write(request, structure, code, field).instanceRevision }
}
