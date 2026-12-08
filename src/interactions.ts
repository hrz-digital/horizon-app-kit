import { processOperations } from './actions'
import type { Api, CallOptions } from './api'
import { ApiError } from './errors'
import { apiPath } from './path'
import type { DataScope } from './records'

/** The record a Process Definition names in the context of a Human Interaction. It is fixed there, not taken from the run. */
export interface HumanInteractionContext {
  structureCode: string
  instanceCode: string
  relationCode?: string
  relatedStructureCode?: string
  relatedInstanceCode?: string
}

export type HumanInteractionType = 'action' | 'approval' | 'review'

export type HumanInteractionChoice = 'done' | 'approved' | 'rejected' | 'revision' | 'denied'

export type HumanInteractionResponse =
  | { value?: 'done' | 'approved' | 'rejected'; comment?: string }
  | { value: HumanInteractionChoice; comment: string }
  | { value: boolean }
  | { value: 'approved' | 'declined' }
  | (Record<string, unknown> & { value?: never })

/** A Human Interaction, as the API sends it. Members of its `definition` that depend on the kind of request are not typed here. */
export interface HumanInteraction {
  id: string
  processInstanceId: string
  operationInstanceId: string
  responsibleUsers?: string[]
  definition: {
    presentation: string
    placement: 'assigned' | 'instanceAction'
    type?: HumanInteractionType
    roles?: Record<string, unknown>
    maxAttempts?: number
    allowDeny?: boolean
    notify?: boolean
    shape?: 'done' | 'yesNo' | 'approvedDeclined' | 'inputs'
    inputs?: unknown[]
    deadline?: { afterSeconds: number; outcome: string }
    context?: HumanInteractionContext
    [member: string]: unknown
  }
  state: 'pending' | 'answered' | 'cancelled' | 'reassigned' | (string & {})
  dataScope: DataScope
  createdAt: string
  answeredAt: string | null
  response: unknown
  responseSchema: { $ref: string }
  links: Record<string, unknown>
  dueAt: string | null
  overdue: boolean
  resolutionReason: string | null
  assignmentChanged: boolean
  role?: string
  round?: number
  responder?: string
  performedBy?: { type: string; code: string }
  onBehalfOf?: string
  [member: string]: unknown
}

export interface PendingInteractions {
  items: HumanInteraction[]
}

/** The most the API gives in one page. A shorter page is the last one. */
const pageSize = 100

/** The Human Interactions that concern the records of one Structure. */
export function structureInteractionOperations(api: Api, structure: string) {
  const { getRun } = processOperations(api)
  return {
    /**
     * The signed-in User's pending requests whose context names this record and whose run has
     * this Process Definition code. A request whose Process Definition names another record, or
     * none, in its context is not found. Any failed read rejects.
     */
    async pendingInteractions(code: string, processDefinitionCode: string, { signal }: CallOptions = {}): Promise<PendingInteractions> {
      const matches: HumanInteraction[] = []
      for (let offset = 0; ; offset += pageSize) {
        const { items } = await api.get<PendingInteractions>(`/human-interactions?limit=${pageSize}&offset=${offset}`, { signal })
        matches.push(...items.filter(({ definition: { context } }) => context?.structureCode === structure && context.instanceCode === code))
        if (items.length < pageSize) break
      }
      // A request does not name its Process Definition; its run does.
      const definitions = new Map<string, string>()
      for (const { processInstanceId } of matches) {
        if (!definitions.has(processInstanceId)) definitions.set(processInstanceId, (await getRun(processInstanceId, { signal })).definition)
      }
      return { items: matches.filter((item) => definitions.get(item.processInstanceId) === processDefinitionCode) }
    },
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The operations on one Human Interaction, by its id. */
export function interactionOperations(api: Api) {
  return {
    /** Answers a Human Interaction. The body is sent as given: its members depend on the kind of request. */
    async respond(interactionId: string, body: HumanInteractionResponse = {}, { signal }: CallOptions = {}): Promise<HumanInteraction> {
      return api.post<HumanInteraction>(apiPath`/human-interactions/${interactionId}/responses`, body, { signal })
    },

    /** Reads the Human Interaction and its response schema, returning the answer choices for review/approval or `[]` for action. */
    async choices(interactionId: string, { signal }: CallOptions = {}): Promise<string[]> {
      const detail = await api.get<HumanInteraction>(apiPath`/human-interactions/${interactionId}`, { signal })
      const schemaRef = detail?.responseSchema?.$ref
      if (typeof schemaRef !== 'string' || !schemaRef) {
        throw new ApiError(200, 'invalid_response', 'The Human Interaction response schema link is missing.')
      }
      const schema = await api.get<unknown>(schemaRef, { signal })
      if (!isObject(schema)) {
        throw new ApiError(200, 'invalid_response', 'The server answered with an invalid response schema.')
      }
      if (detail.definition?.type === 'action') return []
      const properties = isObject(schema.properties) ? schema.properties : undefined
      const value = properties && isObject(properties.value) ? properties.value : undefined
      return Array.isArray(value?.enum) ? value.enum.filter((choice): choice is string => typeof choice === 'string') : []
    },
  }
}
