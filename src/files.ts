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

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return `sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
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
      if (failure instanceof ApiError || (failure instanceof Error && failure.name === 'AbortError')) throw failure
      throw new ApiError(0, 'upload_failed', 'The file could not be uploaded.')
    }
  }

  return { upload }
}
