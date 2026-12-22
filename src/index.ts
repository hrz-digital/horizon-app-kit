import { version } from '../package.json'

export type { AccountOperations, AvatarOptions, Preferences } from './account'
export type { Api, CallOptions } from './api'
export { createHorizonClient } from './client'
export type { HorizonClient, HorizonClientOptions, HorizonUser, LoginConfig, RequestOptions } from './client'
export { ApiError } from './errors'
export type { ApiIssue } from './errors'
export type { ActionCatalog, ActionItem, ActionOperations, ProcessInstance, ProcessOperations } from './actions'
export type {
  InboxListener,
  InboxSnapshot,
  Notification,
  NotificationCallOptions,
  NotificationHumanInteraction,
  NotificationKind,
  NotificationLink,
  NotificationListOptions,
  NotificationOperations,
  NotificationPage,
  NotificationTarget,
  ProfileFeedbackContribution,
  ProfileFeedbackListener,
  ProfileFeedbackNotification,
  ProfileFeedbackProvenance,
  ProfileFeedbackSnapshot,
  ProfileFeedbackVisitDefinitionResult,
  ProfileFeedbackVisitNotification,
  ProfileFeedbackVisitOutcome,
  ProfileFeedbackVisitResult,
} from './inbox'
export type {
  HumanInteraction,
  HumanInteractionChoice,
  HumanInteractionContext,
  HumanInteractionResponse,
  HumanInteractionType,
  InteractionOperations,
  PendingInteractions,
  StructureInteractionOperations,
} from './interactions'
export type { AssetOperations, DownloadedFile, FileDeletion, FileOperations, UploadedAsset, UploadOptions, UploadResult } from './files'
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
} from './records'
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
} from './datasource'
export type {
  NewRelatedInstance,
  RelatedInstances,
  RelatedItem,
  RelationChange,
  RelationOperations,
  RelationOptions,
  RelationOptionsQuery,
  RelationParent,
} from './relations'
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
export type { Workspace, WorkspaceOperations } from './workspaces'
export { createDataModeSwitch } from './dataMode'
export type { DataMode, DataModeOptions, DataModeSwitch } from './dataMode'
export { takeSetupToken } from './setupToken'

/** The kit version an application was built with. Show it beside the application version. */
export const KIT_VERSION: string = version
