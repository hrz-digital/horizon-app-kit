import { type State } from './store.js';
import type { MockContext, MockDefinition, MockFields, MockRecord } from './types.js';
export interface Request {
    definition: MockDefinition;
    state: State;
    context: MockContext;
    query: URLSearchParams;
    body: Record<string, any>;
    headers: Headers;
}
export declare function identity({ definition }: Request, structure: string, record: MockRecord): {
    structureCode: string;
    instanceCode: string;
    displayLabel: {};
    dataScope: string;
};
export declare function touch(request: Request, structure: string, record: MockRecord, kind: string): void;
export declare function list(request: Request, structure: string): {
    items: {
        readOnly: boolean;
        revision: number;
        href: string;
        structureCode: string;
        instanceCode: string;
        displayLabel: {};
        dataScope: string;
    }[];
    dataScope: string;
    dataScopes: string[];
    pagination: {
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
    };
};
export declare function read(request: Request, structure: string, code: string): {
    isTestInstance: boolean;
    readOnly: boolean;
    revision: number;
    structureVersion: number;
    fields: MockFields;
    expressions: {};
    createdAt: string;
    updatedAt: string;
    structureCode: string;
    instanceCode: string;
    displayLabel: {};
    dataScope: string;
};
export declare function create(request: Request, structure: string): {
    isTestInstance: boolean;
    readOnly: boolean;
    revision: number;
    structureVersion: number;
    fields: MockFields;
    expressions: {};
    createdAt: string;
    updatedAt: string;
    structureCode: string;
    instanceCode: string;
    displayLabel: {};
    dataScope: string;
};
export declare function update(request: Request, structure: string, code: string): {
    isTestInstance: boolean;
    readOnly: boolean;
    revision: number;
    structureVersion: number;
    fields: MockFields;
    expressions: {};
    createdAt: string;
    updatedAt: string;
    structureCode: string;
    instanceCode: string;
    displayLabel: {};
    dataScope: string;
};
export declare function remove(request: Request, structure: string, code: string): void;
export declare function query(request: Request, structure: string, dataSource: string): {
    items: unknown[];
    completeness: {
        complete: boolean;
        totalItems: number;
    };
    dataScope: string;
    dataScopes: string[];
} | {
    items: unknown[];
    dataScope: string;
    dataScopes: string[];
};
export declare function related(request: Request, structure: string, code: string, relationCode: string): {
    mode: string;
    dataScope: string;
    required: boolean;
    editable: boolean;
    targetReadable: boolean;
    availability: string;
    items: {
        availability: string;
        eligibility: {
            valid: boolean;
        };
        revision: number;
        structureVersion: number;
        fields: MockFields;
        createdAt: string;
        updatedAt: string;
        structureCode: string;
        instanceCode: string;
        displayLabel: {};
        dataScope: string;
    }[];
};
export declare function changeRelation(request: Request, structure: string, code: string, relationCode: string): {
    mode: string;
    dataScope: string;
    required: boolean;
    editable: boolean;
    targetReadable: boolean;
    availability: string;
    items: {
        availability: string;
        eligibility: {
            valid: boolean;
        };
        revision: number;
        structureVersion: number;
        fields: MockFields;
        createdAt: string;
        updatedAt: string;
        structureCode: string;
        instanceCode: string;
        displayLabel: {};
        dataScope: string;
    }[];
};
export declare function options(request: Request, structure: string, relationCode: string): {
    dataScope: string;
    items: {
        availability: string;
        eligibility: {
            valid: boolean;
        };
        revision: number;
        structureVersion: number;
        fields: MockFields;
        createdAt: string;
        updatedAt: string;
        structureCode: string;
        instanceCode: string;
        displayLabel: {};
        dataScope: string;
    }[];
    hasMore: boolean;
};
/** The context of the User for work done on their behalf outside a request. */
export declare function snapshot(definition: MockDefinition, state: State, code: string): MockContext;
