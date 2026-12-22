import type { ProfileFeedbackVisitResult } from '../inbox.js';
import type { FieldValues } from '../records.js';
/** Field values of one record in the mock. */
export type MockFields = Record<string, unknown>;
/** A record the mock starts with. */
export interface MockSeedRecord {
    code: string;
    fields: MockFields;
    /** The target codes of each Relation. */
    relations?: Record<string, string[]>;
    /** The files of each file Field. */
    files?: Record<string, MockSeedFile[]>;
}
/** A file a record starts with. */
export interface MockSeedFile {
    fileName: string;
    contentType: string;
    /** The contents in base64. */
    base64: string;
}
/** A record as the mock holds it. A rule or handler may change `fields` and `relations` in place. */
export interface MockRecord {
    code: string;
    fields: MockFields;
    relations: Record<string, string[]>;
    revision: number;
    createdAt: string;
    updatedAt: string;
}
/** A demonstration User. Use invented data only: it ships with the build. */
export interface MockUser {
    /** The User code. Give a record of the `user` Structure this code to give the User Relations. */
    code: string;
    username: string;
    password: string;
    /** `false` for a User who signs in with Google or Microsoft in production, with no password to change. */
    localPassword?: boolean;
    name: string;
    email: string;
    /** The Authorization Profile code. */
    profile?: string;
}
/** What rules and handlers see of the mock. */
export interface MockContext {
    /** The signed-in demonstration User. */
    user: MockUser;
    /** The records of a Structure that the User may see. */
    records(structure: string): MockRecord[];
    /** One record the User may see; rejects with `not_found`. */
    record(structure: string, code: string): MockRecord;
    /** Creates a record, as a platform process would. No rule is checked. */
    create(structure: string, record: {
        code?: string;
        fields: FieldValues;
        relations?: Record<string, string[]>;
    }): MockRecord;
}
/** An Action of a record. */
export interface MockAction {
    label: string;
    /** Offered always unless this answers `false`. */
    available?(record: MockRecord, context: MockContext): boolean;
    /** Does what the Process Definition would do. */
    run(record: MockRecord, inputs: MockFields, context: MockContext): void;
}
export interface MockStructure {
    /** The Field used as the Display Label. `label` by default. */
    label?: string;
    /** The prefix of generated codes. The Structure code by default. */
    codePrefix?: string;
    /** Each Relation by its code. `many` allows more than one record. */
    relations?: Record<string, {
        target: string;
        many?: boolean;
    }>;
    /** Each file Field by its code. */
    files?: Record<string, 'one' | 'many'>;
    records?: MockSeedRecord[];
    /** Which records a User may see. All of them by default. `all` reads any record of a Structure, whoever may see it. */
    visible?(record: MockRecord, user: MockUser, all: (structure: string) => MockRecord[]): boolean;
    /** The business rule: throw a `MockError` to refuse a change a User asked for. Runs before it is saved. */
    check?(change: {
        operation: 'create' | 'update' | 'delete';
        record: MockRecord;
        previous?: MockRecord;
    }, context: MockContext): void;
    /**
     * Each Data Source by its code. Return the rows, or a whole answer (with `pagination` or
     * `aggregates`). Filters, search, sort and paging arrive in `query` for the handler to apply.
     */
    dataSources?: Record<string, (query: Record<string, unknown>, context: MockContext) => unknown[] | {
        items: unknown[];
    }>;
    actions?: Record<string, MockAction>;
}
/** A Human Interaction that is pending for a record while `pending` says so. */
export interface MockInteraction {
    structure: string;
    processDefinition: string;
    type: 'action' | 'approval' | 'review';
    presentation: string;
    /** Whether this record waits for the signed-in User. */
    pending(record: MockRecord, context: MockContext): boolean;
    /** Applies the answer, so that `pending` becomes false. */
    respond(record: MockRecord, response: MockFields, context: MockContext): void;
}
export interface MockDefinition {
    /**
     * Where the mock keeps its state in `localStorage`, such as `orders-mock-v1`. Raise the
     * version when the shape of the data changes.
     */
    storageKey: string;
    users: MockUser[];
    structures: Record<string, MockStructure>;
    /** Each Human Interaction by a name of your own. */
    interactions?: Record<string, MockInteraction>;
    /** The signed-in User's notifications. None by default. */
    notifications?(context: MockContext): Array<Record<string, unknown> & {
        readAt: string | null;
    }>;
    /** Optional handler for `POST /profile-feedback/visits`. */
    profileFeedbackVisit?(context: MockContext): ProfileFeedbackVisitResult;
    /** Replaces `localStorage`, for tests. */
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}
export interface MockInstallation {
    /** Pass to `createHorizonClient`. Its `fetch` answers in the browser and never uses the network. */
    client: {
        apiUrl: string;
        fetch: typeof fetch;
    };
    /** The demonstration Users, for sign-in shortcuts and switching sides. */
    users: readonly MockUser[];
    /** Restores the seed data and signs out. */
    reset(): void;
}
