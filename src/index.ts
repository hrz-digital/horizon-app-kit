import { version } from '../package.json'

export type { CallOptions } from './api'
export { createHorizonClient } from './client'
export type { HorizonClient, HorizonClientOptions, HorizonUser, LoginConfig, RequestOptions } from './client'
export { ApiError } from './errors'
export type { ApiIssue } from './errors'
export type { ActionCatalog, ActionItem, ProcessInstance } from './actions'
export type {
  InboxListener,
  InboxSnapshot,
  Notification,
  NotificationHumanInteraction,
  NotificationKind,
  NotificationLink,
  NotificationTarget,
  ProfileFeedbackContribution,
  ProfileFeedbackProvenance,
} from './inbox'
export type {
  HumanInteraction,
  HumanInteractionChoice,
  HumanInteractionContext,
  HumanInteractionResponse,
  HumanInteractionType,
  PendingInteractions,
} from './interactions'
export type { DownloadedFile, FileDeletion, UploadedAsset, UploadOptions, UploadResult } from './files'
export type { BusinessInstance, DataScope, FieldValues, InstanceDataScope, InstanceList, InstanceListItem, InstanceOptions, ListOptions, NewInstance, Pagination, UpdateOptions } from './records'
export type { DataSourceAnswer, DataSourceFilters, FilterRange, AggregateAnswer, CompleteAnswer, HybridAnswer, PagedAnswer, QueryOptions, SortKey } from './datasource'
export type { RelatedInstances, RelatedItem, RelationChange, RelationOptions, RelationOptionsQuery, RelationParent, NewRelatedInstance } from './relations'
export type { StructureHandle } from './structure'
export type {
  ChangeEvent,
  ChangeFilter,
  ChangeListener,
  PublishedStructure,
  RecordReference,
  RuntimeChange,
  RuntimeChangeBatch,
  RuntimeChangeKind,
} from './realtime'
export { takeSetupToken } from './setupToken'

/** The kit version an application was built with. Show it beside the application version. */
export const KIT_VERSION: string = version
