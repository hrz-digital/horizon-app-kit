import type { Request } from './data.js';
import { type MockAsset } from './store.js';
export interface PendingUpload {
    asset: MockAsset;
    replaces?: string;
}
export declare function requestUpload(request: Request, pending: Map<string, PendingUpload>, structure: string, code: string, field: string): {
    uploadId: string;
    upload: {
        method: string;
        href: string;
        headers: {};
    };
    complete: {
        method: string;
        href: string;
    };
};
export declare function store(pending: Map<string, PendingUpload>, id: string, bytes: ArrayBuffer): void;
export declare function complete(request: Request, pending: Map<string, PendingUpload>, id: string): {
    asset: {
        history: never[];
        download: {
            method: string;
            href: string;
        };
        assetId: string;
        fileName: string;
        contentType: string;
        size: number;
        checksum: string;
        version: number;
    } | undefined;
    instanceRevision: number;
};
export declare function download(request: Request, assetId: string): Response;
export declare function deleteFile(request: Request, assetId: string): {
    asset: {
        assetId: string;
        fileName: string;
    };
    state: string;
    instanceRevision: number;
};
export declare function clearFile(request: Request, structure: string, code: string, field: string): {
    instanceRevision: number;
} | undefined;
