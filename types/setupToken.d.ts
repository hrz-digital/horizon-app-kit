/**
 * Reads the token of an emailed first access or reset link, `/login#setup=<token>`, and removes
 * it from the address bar and the history. Call it once, before the router reads the address.
 */
export declare function takeSetupToken(location?: Location, history?: History): string | undefined;
