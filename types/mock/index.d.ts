import type { MockDefinition, MockInstallation } from './types.js';
export { MockError } from './store.js';
export type * from './types.js';
/**
 * A stand-in for an Installation, in the browser, for developing and approving screens. The
 * application's code stays as it is against a real one:
 * `createHorizonClient(createMockInstallation(definition).client)`.
 *
 * It ignores Workspaces and Data Scopes, and its rules are only the ones the definition gives:
 * it proves nothing about authorization. Load it only in a demonstration build.
 */
export declare function createMockInstallation(definition: MockDefinition): MockInstallation;
