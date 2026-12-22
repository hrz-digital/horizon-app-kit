import type { Request } from './data.js';
import { type MockAccount } from './store.js';
import type { MockUser } from './types.js';
export declare function passwordMatches(user: MockUser, account: MockAccount | undefined, password: unknown): Promise<boolean>;
/** The digest to keep for a new password, after the checks the API makes. */
export declare function newPassword(user: MockUser, account: MockAccount | undefined, body: Record<string, unknown>): Promise<string>;
export declare const revisionOf: (request: Request) => number;
/** Records a change to the signed-in User and returns the new revision. */
export declare function changeAccount(request: Request, change: MockAccount): number;
export declare function readUser(request: Request, code: string): {
    instanceCode: string;
    revision: number;
    fields: {
        name: string;
        email: string;
        locale: string | undefined;
        timezone: string | undefined;
        avatar: {
            assetId: string;
            version: number;
        } | undefined;
    };
    authentication: {
        method: string;
        loginEnabled: boolean;
    };
    authorizationProfile: {
        code: string;
        label: {
            en: string;
        };
    } | undefined;
};
export declare function updateUser(request: Request, code: string): {
    instanceCode: string;
    revision: number;
    fields: {
        name: string;
        email: string;
        locale: string | undefined;
        timezone: string | undefined;
        avatar: {
            assetId: string;
            version: number;
        } | undefined;
    };
    authentication: {
        method: string;
        loginEnabled: boolean;
    };
    authorizationProfile: {
        code: string;
        label: {
            en: string;
        };
    } | undefined;
};
