import { MockError, contextOf, notFound, now, structureOf, type State } from './store'
import type { MockContext, MockDefinition, MockFields, MockRecord } from './types'

export interface Request {
  definition: MockDefinition
  state: State
  context: MockContext
  query: URLSearchParams
  body: Record<string, any>
  headers: Headers
}

export function identity({ definition }: Request, structure: string, record: MockRecord) {
  return {
    structureCode: structure,
    instanceCode: record.code,
    displayLabel: record.fields[structureOf(definition, structure).label ?? 'label'] ?? record.code,
    dataScope: 'real',
  }
}

function instance(request: Request, structure: string, record: MockRecord) {
  return {
    ...identity(request, structure, record),
    isTestInstance: false,
    readOnly: false,
    revision: record.revision,
    structureVersion: 1,
    fields: record.fields,
    expressions: {},
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function matches(request: Request, structure: string, record: MockRecord, search: unknown) {
  if (typeof search !== 'string' || !search) return true
  return String(identity(request, structure, record).displayLabel).toLowerCase().includes(search.toLowerCase())
}

export function touch(request: Request, structure: string, record: MockRecord, kind: string) {
  record.revision += 1
  record.updatedAt = now()
  request.state.changes.push({ structureCode: structure, instanceCode: record.code, kind })
}

function check(request: Request, structure: string, operation: 'create' | 'update' | 'delete', record: MockRecord, previous?: MockRecord) {
  structureOf(request.definition, structure).check?.({ operation, record, previous }, request.context)
}

export function list(request: Request, structure: string) {
  const page = Number(request.query.get('page') ?? 1)
  const pageSize = Number(request.query.get('pageSize') ?? 25)
  const found = request.context.records(structure).filter((record) => matches(request, structure, record, request.query.get('search')))
  return {
    items: found.slice((page - 1) * pageSize, page * pageSize).map((record) => ({
      ...identity(request, structure, record),
      readOnly: false,
      revision: record.revision,
      href: `/business/instances/${structure}/${record.code}`,
    })),
    dataScope: 'real',
    dataScopes: ['real'],
    pagination: { page, pageSize, totalItems: found.length, totalPages: Math.ceil(found.length / pageSize) },
  }
}

export function read(request: Request, structure: string, code: string) {
  return instance(request, structure, request.context.record(structure, code))
}

/** As the API: a file Field takes no value in a record write, `null` included. */
function refuseFiles(request: Request, structure: string, fields: MockFields) {
  const { files = {} } = structureOf(request.definition, structure)
  const issues = Object.keys(fields)
    .filter((name) => name in files)
    .map((name) => ({ path: `fields.${name}`, code: 'asset_lifecycle_required', message: 'File Fields change only through the file operations.' }))
  if (issues.length) throw new MockError('validation_failed', 'The request is invalid.', 422, issues)
}

function add(request: Request, structure: string, input: { code?: string; fields?: MockFields; relations?: Record<string, string[]> }) {
  refuseFiles(request, structure, input.fields ?? {})
  for (const [relation, codes] of Object.entries(input.relations ?? {})) targets(request, structure, relation, codes)
  const record = request.context.create(structure, { ...input, fields: input.fields ?? {} })
  check(request, structure, 'create', record)
  return record
}

export function create(request: Request, structure: string) {
  return instance(request, structure, add(request, structure, request.body))
}

export function update(request: Request, structure: string, code: string) {
  const record = request.context.record(structure, code)
  if (request.headers.get('If-Match') !== `"${record.revision}"`) {
    throw new MockError('conflict', 'The record changed since it was read.', 409, [
      { path: 'revision', code: 'revision_mismatch', message: 'Read the record again.' },
    ])
  }
  const previous = structuredClone(record)
  refuseFiles(request, structure, request.body.fields ?? {})
  for (const [name, value] of Object.entries((request.body.fields ?? {}) as MockFields)) {
    if (value === null) delete record.fields[name]
    else record.fields[name] = value
  }
  touch(request, structure, record, 'updated')
  check(request, structure, 'update', record, previous)
  return instance(request, structure, record)
}

export function remove(request: Request, structure: string, code: string) {
  const record = request.context.record(structure, code)
  check(request, structure, 'delete', record)
  const all = request.state.records[structure]!
  all.splice(all.indexOf(record), 1)
  request.state.changes.push({ structureCode: structure, instanceCode: code, kind: 'deleted' })
}

export function query(request: Request, structure: string, dataSource: string) {
  const handler = structureOf(request.definition, structure).dataSources?.[dataSource]
  if (!handler) throw new MockError('not_found', `The mock has no Data Source "${dataSource}" on "${structure}".`, 404)
  const answer = handler(request.body, request.context)
  const scope = { dataScope: 'real', dataScopes: ['real'] }
  return Array.isArray(answer) ? { ...scope, items: answer, completeness: { complete: true, totalItems: answer.length } } : { ...scope, ...answer }
}

function relationOf(request: Request, structure: string, code: string) {
  const relation = structureOf(request.definition, structure).relations?.[code]
  if (!relation) throw new MockError('not_found', `The mock has no Relation "${code}" on "${structure}".`, 404)
  return relation
}

/** The records the given codes name, which the User must be able to see and the Relation must hold. */
function targets(request: Request, structure: string, code: string, codes: string[]) {
  const relation = relationOf(request, structure, code)
  if (!relation.many && codes.length > 1) throw new MockError('relation_state_conflict', 'This Relation holds one record.', 409)
  return codes.map((target) => request.context.record(relation.target, target))
}

const item = (request: Request, structure: string, record: MockRecord) => ({
  ...identity(request, structure, record),
  availability: 'available',
  eligibility: { valid: true },
  revision: record.revision,
  structureVersion: 1,
  fields: record.fields,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
})

export function related(request: Request, structure: string, code: string, relationCode: string) {
  const relation = relationOf(request, structure, relationCode)
  const held = request.context.record(structure, code).relations[relationCode] ?? []
  return {
    mode: relation.many ? 'multiple' : 'single',
    dataScope: 'real',
    required: false,
    editable: true,
    targetReadable: true,
    availability: 'available',
    items: request.context
      .records(relation.target)
      .filter((record) => held.includes(record.code))
      .map((record) => item(request, relation.target, record)),
  }
}

export function changeRelation(request: Request, structure: string, code: string, relationCode: string) {
  const relation = relationOf(request, structure, relationCode)
  const record = request.context.record(structure, code)
  const previous = structuredClone(record)
  const { add: added = [], create: created = [], remove: removed = [] } = request.body
  const codes = (record.relations[relationCode] ?? []).filter((held) => !removed.includes(held))
  for (const input of created) codes.push(add(request, relation.target, input).code)
  for (const target of added) if (!codes.includes(target)) codes.push(target)
  targets(request, structure, relationCode, codes)
  record.relations[relationCode] = codes
  touch(request, structure, record, 'relationChanged')
  check(request, structure, 'update', record, previous)
  return related(request, structure, code, relationCode)
}

export function options(request: Request, structure: string, relationCode: string) {
  const { target } = relationOf(request, structure, relationCode)
  const found = request.context.records(target).filter((record) => matches(request, target, record, request.body.search))
  return { dataScope: 'real', items: found.slice(0, 100).map((record) => item(request, target, record)), hasMore: found.length > 100 }
}

/** The context of the User for work done on their behalf outside a request. */
export function snapshot(definition: MockDefinition, state: State, code: string) {
  const user = definition.users.find((candidate) => candidate.code === code)
  if (!user) throw notFound()
  return contextOf(definition, state, user)
}
