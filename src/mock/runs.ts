import { touch, type Request } from './data'
import { MockError, notFound, now, structureOf } from './store'
import type { MockInteraction } from './types'

const choices: Record<MockInteraction['type'], string[]> = {
  action: ['done'],
  approval: ['approved', 'rejected'],
  review: ['approved', 'revision', 'denied'],
}

function run(id: string, definition: string) {
  const at = now()
  return {
    id,
    definition,
    definitionRevision: 1,
    definitionVersion: 1,
    state: 'completed',
    dataScope: 'real',
    acceptedAt: at,
    startedAt: at,
    finishedAt: at,
    error: null,
    links: {},
  }
}

export function actions(request: Request, structure: string, code: string) {
  const record = request.context.record(structure, code)
  return {
    items: Object.entries(structureOf(request.definition, structure).actions ?? {}).map(([action, { label, available }]) => ({
      code: action,
      label: { en: label },
      available: available?.(record, request.context) ?? true,
    })),
  }
}

export function execute(request: Request, structure: string, code: string, action: string) {
  const record = request.context.record(structure, code)
  const found = structureOf(request.definition, structure).actions?.[action]
  if (!found || found.available?.(record, request.context) === false) {
    throw new MockError('unavailable-start', 'This Action is not available.', 409)
  }
  found.run(record, request.body.inputs ?? {}, request.context)
  touch(request, structure, record, 'updated')
  const id = `run-${++request.state.sequence}`
  request.state.runs[id] = action
  return run(id, action)
}

/** An interaction is addressed by its name and its record, so it needs no storage of its own. */
const address = (name: string, code: string) => `${name}~${code}`

function interaction(request: Request, name: string, code: string, spec: MockInteraction) {
  return {
    id: address(name, code),
    processInstanceId: `run~${name}`,
    operationInstanceId: `op~${address(name, code)}`,
    definition: {
      presentation: spec.presentation,
      placement: 'assigned',
      type: spec.type,
      context: { structureCode: spec.structure, instanceCode: code },
    },
    state: 'pending',
    dataScope: 'real',
    createdAt: request.context.record(spec.structure, code).updatedAt,
    answeredAt: null,
    response: null,
    responseSchema: { $ref: `/discovery/contracts/schemas/mock-${spec.type}` },
    links: {},
    dueAt: null,
    overdue: false,
    resolutionReason: null,
    assignmentChanged: false,
  }
}

function pendingAll(request: Request) {
  return Object.entries(request.definition.interactions ?? {}).flatMap(([name, spec]) =>
    request.context
      .records(spec.structure)
      .filter((record) => spec.pending(record, request.context))
      .map((record) => interaction(request, name, record.code, spec)),
  )
}

export function interactions(request: Request) {
  const offset = Number(request.query.get('offset') ?? 0)
  return { items: pendingAll(request).slice(offset, offset + Number(request.query.get('limit') ?? 100)) }
}

export function readInteraction(request: Request, id: string) {
  const found = pendingAll(request).find((item) => item.id === id)
  if (!found) throw notFound()
  return found
}

export function respond(request: Request, id: string) {
  const found = pendingAll(request).find((item) => item.id === id)
  if (!found) throw new MockError('human-interaction-already-answered', 'This request is no longer pending.', 409)
  const [name = '', code = ''] = id.split('~')
  const spec = request.definition.interactions![name]!
  const { value, comment } = request.body
  const accepted = spec.type === 'action' ? value === undefined || value === 'done' : choices[spec.type].includes(value)
  const needsComment = (value === 'revision' || value === 'denied') && !String(comment ?? '').trim()
  if (!accepted || needsComment) throw new MockError('invalid-human-interaction-input', 'This answer is not accepted.')
  const record = request.context.record(spec.structure, code)
  spec.respond(record, request.body, request.context)
  touch(request, spec.structure, record, 'updated')
  return { ...found, state: 'answered', answeredAt: now(), response: request.body }
}

export function readRun(request: Request, id: string) {
  const [prefix, name = ''] = id.split('~')
  const definition = prefix === 'run' && name ? request.definition.interactions?.[name]?.processDefinition : request.state.runs[id]
  if (!definition) throw new MockError('process-instance-detail-denied', 'This run cannot be read.', 404)
  return run(id, definition)
}

export function schema(type: string) {
  return { properties: { value: { enum: choices[type as MockInteraction['type']] ?? [] } } }
}
