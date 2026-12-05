import type { Api, CallOptions, Transfer } from './api'
import { ApiError, apiError } from './errors'
import { apiPath } from './path'

export interface UploadOptions extends CallOptions {
  /** `replace` unless given. `add` appends to a multi-file Field. */
  intent?: 'replace' | 'add'
  /** With `version`, the file of a multi-file Field to replace. */
  assetId?: string
  /** The version of that file that was read. */
  version?: number
  /** The name to save. A File brings its own; a Blob needs one. */
  fileName?: string
}

/** A file of a Field as the API sends it. */
export interface UploadedAsset {
  assetId: string
  fileName: string
  contentType: string
  size: number
  checksum: string
  version: number
  /** The earlier versions that were kept. */
  history: unknown[]
  download: { method: string; href: string }
}

export interface UploadResult {
  asset: UploadedAsset
  /** The revision of the Business Instance after the upload. */
  instanceRevision: number
}

interface Upload {
  uploadId: string
  upload: { method: string; href: string; headers: Record<string, string> }
  complete: { method: string; href: string }
}

/** What a file operation rejects with: its own ApiError or the abort error, and otherwise an ApiError with `code`. */
function reported(failure: unknown, code: string, message: string): unknown {
  if (failure instanceof ApiError || (failure instanceof Error && failure.name === 'AbortError')) return failure
  return new ApiError(0, code, message)
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return `sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** The contents of a file. */
export interface DownloadedFile {
  blob: Blob
  /** Missing when neither the API nor the storage host tells it. */
  fileName?: string
}

/** The name in a Content-Disposition header. The API writes it as UTF-8, which a header gives back byte by byte. */
function attachedName(response: Response): string | undefined {
  const name = /\bfilename="([^"]*)"/i.exec(response.headers.get('Content-Disposition') ?? '')?.[1]
  if (!name) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, (byte) => byte.charCodeAt(0)))
  } catch {
    return name
  }
}

/** The API marks the bytes of a file as an attachment, a JSON file too; its other JSON answer is a link. */
function isLink(response: Response): boolean {
  const type = response.headers.get('Content-Type')?.split(';', 1)[0]!.trim().toLowerCase()
  return type === 'application/json' && !/^\s*attachment\b/i.test(response.headers.get('Content-Disposition') ?? '')
}

async function contents(response: Response): Promise<DownloadedFile> {
  return { blob: await response.blob(), fileName: attachedName(response) }
}

export interface FileDeletion {
  /** The file as it is now. */
  asset: Record<string, unknown> & { assetId: string; fileName: string }
  state: 'soft-deleted'
  /** The revision of the Business Instance after the deletion. */
  instanceRevision: number
}

/** The operations on one file, which the API addresses by its asset id alone. */
export function assetOperations(api: Api, transfer: Transfer) {
  async function download(assetId: string, { signal }: CallOptions = {}): Promise<DownloadedFile> {
    const response = await api.request(apiPath`/business/assets/${assetId}/download`, { signal })
    if (!response.ok) throw await apiError(response)
    try {
      if (!isLink(response)) return await contents(response)
      const { download: link } = (await response.json()) as { download?: { method: string; href?: unknown } }
      if (typeof link?.href !== 'string') throw new ApiError(response.status, 'download_failed', 'The server answered with an invalid download link.')
      const stored = await transfer(link.href, { method: link.method, signal })
      if (!stored.ok) throw await apiError(stored)
      return await contents(stored)
    } catch (failure) {
      throw reported(failure, 'download_failed', 'The file could not be downloaded.')
    }
  }

  /** Deletes one file. The platform keeps its contents, and the file can be restored there. */
  const deleteFile = async (assetId: string, options?: CallOptions) => api.delete<FileDeletion>(apiPath`/business/assets/${assetId}`, options)

  return { download, deleteFile }
}

export function fileOperations(api: Api, transfer: Transfer, structure: string) {
  /**
   * Attaches a file to a file Field: requests the upload, transfers the bytes and completes it.
   * After a failure part way, the upload is cancelled. A multi-file Field needs `intent: 'add'`,
   * or the `assetId` and `version` of the file to replace.
   */
  function upload(code: string, field: string, file: File, options?: UploadOptions): Promise<UploadResult>
  function upload(code: string, field: string, file: Blob, options: UploadOptions & { fileName: string }): Promise<UploadResult>
  async function upload(code: string, field: string, file: Blob, options: UploadOptions = {}): Promise<UploadResult> {
    const { intent = 'replace', assetId, version, signal } = options
    const path = apiPath`/business/instances/${structure}/${code}/assets/${field}/uploads`
    const fileName = options.fileName ?? (file as File).name
    if (!fileName) throw new ApiError(0, 'file_name_required', 'A Blob needs a file name.')
    if (!globalThis.crypto?.subtle) throw new ApiError(0, 'secure_context_required', 'A file can be uploaded only from HTTPS or localhost.')
    signal?.throwIfAborted()
    const bytes = await file.arrayBuffer()
    const declaration = { intent, assetId, version, fileName, contentType: file.type, size: bytes.byteLength, checksum: await sha256(bytes) }
    const accepted = await api.post<Upload>(path, declaration, { signal })

    try {
      const response = await transfer(accepted.upload.href, { method: accepted.upload.method, headers: accepted.upload.headers, body: bytes, signal })
      if (!response.ok) throw await apiError(response)
      return await api.post<UploadResult>(accepted.complete.href, undefined, { signal })
    } catch (failure) {
      // Best effort and without the signal, which may be what stopped the upload. The first failure is the one to report.
      await api.delete(apiPath`/business/asset-uploads/${accepted.uploadId}`).catch(() => {})
      throw reported(failure, 'upload_failed', 'The file could not be uploaded.')
    }
  }

  /**
   * Deletes every file of a multi-file Field, recoverably. Resolves with nothing when the Field had none.
   * The API refuses a single-file Field: delete its file with `deleteFile`.
   */
  const clearFile = async (code: string, field: string, options?: CallOptions) =>
    api.delete<{ instanceRevision: number } | undefined>(apiPath`/business/instances/${structure}/${code}/assets/${field}`, options)

  return { upload, clearFile }
}
