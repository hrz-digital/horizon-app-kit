import { version } from '../package.json'

export type { Api, CallOptions } from './api.js'
export { createHorizonClient } from './client.js'
export type { HorizonClient, HorizonClientOptions, HorizonUser, LoginConfig, RequestOptions } from './client.js'
export { ApiError } from './errors.js'
export type { ApiIssue } from './errors.js'
export type { ActionCatalog, ActionItem, ActionOperations, ProcessInstance, ProcessOperations } from './actions.js'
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
} from './inbox.js'
export type {
  HumanInteraction,
  HumanInteractionChoice,
  HumanInteractionContext,
  HumanInteractionResponse,
  HumanInteractionType,
  InteractionOperations,
  PendingInteractions,
  StructureInteractionOperations,
} from './interactions.js'
export type { AssetOperations, DownloadedFile, FileDeletion, FileOperations, UploadedAsset, UploadOptions, UploadResult } from './files.js'
export type {
  BusinessInstance,
  DataScope,
  FieldValues,
  InstanceDataScope,
  InstanceIdentity,
  InstanceList,
  InstanceListItem,
  InstanceOptions,
  ListOptions,
  NewInstance,
  Pagination,
  RecordOperations,
  UpdateOptions,
} from './records.js'
export type {
  AggregateAnswer,
  CompleteAnswer,
  DataSourceAnswer,
  DataSourceFilters,
  DataSourceOperations,
  FilterRange,
  HybridAnswer,
  PagedAnswer,
  QueryOptions,
  SortKey,
} from './datasource.js'
export type {
  NewRelatedInstance,
  RelatedInstances,
  RelatedItem,
  RelationChange,
  RelationOperations,
  RelationOptions,
  RelationOptionsQuery,
  RelationParent,
} from './relations.js'
export type { StructureHandle } from './structure.js'
export type {
  ChangeEvent,
  ChangeFilter,
  ChangeListener,
  PublishedStructure,
  RecordReference,
  RuntimeChange,
  RuntimeChangeBatch,
  RuntimeChangeKind,
} from './realtime.js'
export { takeSetupToken } from './setupToken.js'

/** The kit version an application was built with. Show it beside the application version. */
export const KIT_VERSION: string = version
