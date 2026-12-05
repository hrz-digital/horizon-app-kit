import { processOperations } from './actions'
import type { Api, CallOptions } from './api'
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

/** A Human Interaction, as the API sends it. Members of its `definition` that depend on the kind of request are not typed here. */
export interface HumanInteraction {
  id: string
  processInstanceId: string
  operationInstanceId: string
  definition: {
    presentation: string
    placement: 'assigned' | 'instanceAction'
    context?: HumanInteractionContext
    [member: string]: unknown
  }
  state: string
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

/** The operations on one Human Interaction, by its id. */
export function interactionOperations(api: Api) {
  return {
    /** Answers a Human Interaction. The body is sent as given: its members depend on the kind of request. */
    async respond(interactionId: string, body: object, { signal }: CallOptions = {}) {
      return api.post<HumanInteraction>(apiPath`/human-interactions/${interactionId}/responses`, body, { signal })
    },
  }
}
