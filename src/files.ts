import type { Api, CallOptions, Transfer } from './api.js'
import { ApiError, apiError, rejection } from './errors.js'
import { apiPath } from './path.js'

/** The file of a multi-file Field to replace: give both or neither. */
type ReplacedFile =
  | {
      assetId: string
      /** The version of that file that was read. */
      version: number
    }
  | { assetId?: never; version?: never }

/** Options for uploading a file or Blob to a file Field. */
export type UploadOptions = CallOptions &
  ReplacedFile & {
    /** `replace` unless given. `add` appends to a multi-file Field. */
    intent?: 'replace' | 'add'
    /** The name to save. A File brings its own; a Blob needs one. */
    fileName?: string
  }

/** A request the API names for the client to make. */
interface Link {
  method: string
  href: string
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
  download: Link
}

/** Result returned after completing a file upload. */
export interface UploadResult {
  asset: UploadedAsset
  /** The revision of the Business Instance after the upload. */
  instanceRevision: number
}

interface Upload {
  uploadId: string
  upload: Link & { headers: Record<string, string> }
  complete: Link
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

/** Result of deleting one file by `assetId`. */
export interface FileDeletion {
  /** The file as it is now. */
  asset: Record<string, unknown> & { assetId: string; fileName: string }
  state: 'soft-deleted'
  /** The revision of the Business Instance after the deletion. */
  instanceRevision: number
}

/** Asset operations addressed directly by `assetId`. */
export interface AssetOperations {
  /**
   * Downloads a file by `assetId`, resolving to `{ blob, fileName? }`.
   * On an Installation with file storage `fileName` is normally missing; keep the `fileName` from the record Field.
   */
  download(assetId: string, options?: CallOptions): Promise<DownloadedFile>
  /** Deletes one file recoverably by `assetId`. The platform keeps its contents, and the file can be restored there. */
  deleteFile(assetId: string, options?: CallOptions): Promise<FileDeletion>
}

/** File Field operations on Business Instances of one Structure. */
export interface FileOperations {
  /**
   * Attaches a `File` to a file Field: requests the upload, transfers the bytes, and completes it.
   * After a failure part way, the upload is cancelled. A multi-file Field needs `intent: 'add'`,
   * or the `assetId` and `version` of the file to replace.
   */
  upload(code: string, field: string, file: File, options?: UploadOptions): Promise<UploadResult>
  /**
   * Attaches a `Blob` with an explicit `fileName` to a file Field: requests the upload, transfers the bytes, and completes it.
   * After a failure part way, the upload is cancelled. A multi-file Field needs `intent: 'add'`,
   * or the `assetId` and `version` of the file to replace.
   */
  upload(code: string, field: string, file: Blob, options: UploadOptions & { fileName: string }): Promise<UploadResult>
  /**
   * Deletes every file of a multi-file Field, recoverably. Resolves with nothing when the Field had none.
   * The API refuses a single-file Field: delete its file with `deleteFile`.
   */
  clearFile(code: string, field: string, options?: CallOptions): Promise<{ instanceRevision: number } | undefined>
}

/** The operations on one file, which the API addresses by its asset id alone. */
export function assetOperations(api: Api, transfer: Transfer): AssetOperations {
  async function download(assetId: string, { signal }: CallOptions = {}): Promise<DownloadedFile> {
    const response = await api.request(apiPath`/business/assets/${assetId}/download`, { signal })
    try {
      if (!response.ok) throw await apiError(response)
      if (!isLink(response)) return await contents(response)
      const { download: link } = (await response.json()) as { download?: Partial<Link> }
      if (typeof link?.href !== 'string') throw new ApiError(response.status, 'download_failed', 'The server answered with an invalid download link.')
      const stored = await transfer(link.href, { method: link.method, signal })
      if (!stored.ok) throw await apiError(stored)
      return await contents(stored)
    } catch (cause) {
      throw rejection(cause, signal, new ApiError(0, 'download_failed', 'The file could not be downloaded.'))
    }
  }

  const deleteFile = async (assetId: string, options?: CallOptions) => api.delete<FileDeletion>(apiPath`/business/assets/${assetId}`, options)

  return { download, deleteFile }
}

export function fileOperations(api: Api, transfer: Transfer, structure: string): FileOperations {
  function upload(code: string, field: string, file: File, options?: UploadOptions): Promise<UploadResult>
  function upload(code: string, field: string, file: Blob, options: UploadOptions & { fileName: string }): Promise<UploadResult>
  async function upload(code: string, field: string, file: Blob, options: UploadOptions = {}): Promise<UploadResult> {
    const { intent = 'replace', assetId, version, signal } = options
    const path = apiPath`/business/instances/${structure}/${code}/assets/${field}/uploads`
    const fileName = options.fileName ?? (file as File).name
    if (!fileName) throw new ApiError(0, 'file_name_required', 'A Blob needs a file name.')
    if (!globalThis.crypto?.subtle) throw new ApiError(0, 'secure_context_required', 'A file can be uploaded only from HTTPS or localhost.')
    signal?.throwIfAborted()
    let bytes: ArrayBuffer
    let checksum: string
    try {
      bytes = await file.arrayBuffer()
      checksum = await sha256(bytes)
    } catch (cause) {
      throw rejection(cause, signal, new ApiError(0, 'file_read_failed', 'The file could not be read.'))
    }
    const declaration = { intent, assetId, version, fileName, contentType: file.type, size: bytes.byteLength, checksum }
    const accepted = await api.post<Upload>(path, declaration, { signal })

    try {
      const response = await transfer(accepted.upload.href, { method: accepted.upload.method, headers: accepted.upload.headers, body: bytes, signal })
      if (!response.ok) throw await apiError(response)
      const completion = await api.request(accepted.complete.href, { method: accepted.complete.method, signal })
      if (!completion.ok) throw await apiError(completion)
      return (await completion.json()) as UploadResult
    } catch (cause) {
      const failure = rejection(cause, signal, new ApiError(0, 'upload_failed', 'The file could not be uploaded.'))
      // Best effort and without the signal, which may be what stopped the upload. The first failure is the one to report.
      await api.delete(apiPath`/business/asset-uploads/${accepted.uploadId}`).catch(() => {})
      throw failure
    }
  }

  const clearFile = async (code: string, field: string, options?: CallOptions) =>
    api.delete<{ instanceRevision: number } | undefined>(apiPath`/business/instances/${structure}/${code}/assets/${field}`, options)

  return { upload, clearFile }
}
