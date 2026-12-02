import { version } from '../package.json'

export { createHorizonClient } from './client'
export type { HorizonClient, HorizonClientOptions, HorizonUser, LoginConfig, RequestOptions } from './client'
export { ApiError } from './errors'
export type { ApiIssue } from './errors'
export { takeSetupToken } from './setupToken'

/** The kit version an application was built with. Show it beside the application version. */
export const KIT_VERSION: string = version
