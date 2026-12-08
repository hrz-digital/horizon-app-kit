import type { Api, CallOptions, Transfer } from './api.js';
/** The file of a multi-file Field to replace: give both or neither. */
type ReplacedFile = {
    assetId: string;
    /** The version of that file that was read. */
    version: number;
} | {
    assetId?: never;
    version?: never;
};
/** Options for uploading a file or Blob to a file Field. */
export type UploadOptions = CallOptions & ReplacedFile & {
    /** `replace` unless given. `add` appends to a multi-file Field. */
    intent?: 'replace' | 'add';
    /** The name to save. A File brings its own; a Blob needs one. */
    fileName?: string;
};
/** A request the API names for the client to make. */
interface Link {
    method: string;
    href: string;
}
/** A file of a Field as the API sends it. */
export interface UploadedAsset {
    assetId: string;
    fileName: string;
    contentType: string;
    size: number;
    checksum: string;
    version: number;
    /** The earlier versions that were kept. */
    history: unknown[];
    download: Link;
}
/** Result returned after completing a file upload. */
export interface UploadResult {
    asset: UploadedAsset;
    /** The revision of the Business Instance after the upload. */
    instanceRevision: number;
}
/** The contents of a file. */
export interface DownloadedFile {
    blob: Blob;
    /** Missing when neither the API nor the storage host tells it. */
    fileName?: string;
}
/** Result of deleting one file by `assetId`. */
export interface FileDeletion {
    /** The file as it is now. */
    asset: Record<string, unknown> & {
        assetId: string;
        fileName: string;
    };
    state: 'soft-deleted';
    /** The revision of the Business Instance after the deletion. */
    instanceRevision: number;
}
/** Asset operations addressed directly by `assetId`. */
export interface AssetOperations {
    /**
     * Downloads a file by `assetId`, resolving to `{ blob, fileName? }`.
     * On an Installation with file storage `fileName` is normally missing; keep the `fileName` from the record Field.
     */
    download(assetId: string, options?: CallOptions): Promise<DownloadedFile>;
    /** Deletes one file recoverably by `assetId`. The platform keeps its contents, and the file can be restored there. */
    deleteFile(assetId: string, options?: CallOptions): Promise<FileDeletion>;
}
/** File Field operations on Business Instances of one Structure. */
export interface FileOperations {
    /**
     * Attaches a `File` to a file Field: requests the upload, transfers the bytes, and completes it.
     * After a failure part way, the upload is cancelled. A multi-file Field needs `intent: 'add'`,
     * or the `assetId` and `version` of the file to replace.
     */
    upload(code: string, field: string, file: File, options?: UploadOptions): Promise<UploadResult>;
    /**
     * Attaches a `Blob` with an explicit `fileName` to a file Field: requests the upload, transfers the bytes, and completes it.
     * After a failure part way, the upload is cancelled. A multi-file Field needs `intent: 'add'`,
     * or the `assetId` and `version` of the file to replace.
     */
    upload(code: string, field: string, file: Blob, options: UploadOptions & {
        fileName: string;
    }): Promise<UploadResult>;
    /**
     * Deletes every file of a multi-file Field, recoverably. Resolves with nothing when the Field had none.
     * The API refuses a single-file Field: delete its file with `deleteFile`.
     */
    clearFile(code: string, field: string, options?: CallOptions): Promise<{
        instanceRevision: number;
    } | undefined>;
}
/** The operations on one file, which the API addresses by its asset id alone. */
export declare function assetOperations(api: Api, transfer: Transfer): AssetOperations;
export declare function fileOperations(api: Api, transfer: Transfer, structure: string): FileOperations;
export {};
