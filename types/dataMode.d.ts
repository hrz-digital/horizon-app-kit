/** Where the screens' data comes from: the mock Installation, or the Installation API. */
export type DataMode = 'mock' | 'core';
export interface DataModeSwitch {
    /** The mode this page runs in. It changes only with a reload. */
    readonly current: DataMode;
    /**
     * Signs the User out, remembers the mode and reloads the page, so the other mode always asks
     * for a new sign-in. Give the client in use. Every other tab of the application reloads too.
     */
    select(mode: DataMode, client: {
        logout(): Promise<void>;
    }): Promise<void>;
}
export interface DataModeOptions {
    /** Where the choice is kept in `localStorage`, such as `orders-data-mode`. */
    key: string;
    /** The mode of a browser that has not chosen. `mock` by default, which touches nothing. */
    initial?: DataMode;
}
/**
 * Lets a testing build offer both modes. Create it only in builds that may contain the mock:
 * a production build has no switch.
 */
export declare function createDataModeSwitch({ key, initial }: DataModeOptions): DataModeSwitch;
