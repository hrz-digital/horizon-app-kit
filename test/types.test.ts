import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { emitDeclarations } from '../scripts/generate-types.mjs'
import { withPackedPackage } from '../scripts/pack-fixture.mjs'

const root = ts.sys.getCurrentDirectory()
const typesDir = `${root}/types`

function readText(relPath: string): string {
  const content = ts.sys.readFile(`${root}/${relPath}`)
  if (content === undefined) throw new Error(`Missing file: ${relPath}`)
  return content
}

function normalizeRel(base: string, full: string): string {
  const normalizedBase = base.replace(/\\/g, '/').replace(/\/$/, '')
  const normalizedFull = full.replace(/\\/g, '/')
  return normalizedFull.startsWith(`${normalizedBase}/`)
    ? normalizedFull.slice(normalizedBase.length + 1)
    : normalizedFull
}

function extractMissingJsDoc(sourceText: string, interfaceName: string): string[] {
  const sf = ts.createSourceFile('check.d.ts', sourceText, ts.ScriptTarget.Latest, true)
  const missing: string[] = []
  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === interfaceName) {
      for (const member of stmt.members) {
        const jsdoc = (member as { jsDoc?: ts.JSDoc[] }).jsDoc
        if (!jsdoc?.length) {
          const name = member.name ? member.name.getText(sf) : '<signature>'
          missing.push(`${interfaceName}.${name}`)
        }
      }
    }
  }
  return missing
}

describe('shipped declaration files', () => {
  it('matches npm run types:generate output without drift', () => {
    const { files, diagnostics } = emitDeclarations(root)
    expect(diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([])

    const diskPaths = ts.sys.readDirectory(typesDir)
    const diskFiles = new Map(diskPaths.map((full) => [normalizeRel(typesDir, full), ts.sys.readFile(full)]))

    expect(Array.from(diskFiles.keys()).sort()).toEqual(Array.from(files.keys()).sort())
    for (const [rel, expected] of files) {
      const actual = diskFiles.get(rel)
      expect(actual, `Declaration drift in types/${rel}. Run npm run types:generate.`).toBe(expected)
      expect(actual, `Trailing whitespace in types/${rel}`).not.toMatch(/[ \t]+$/m)
    }
  })

  it('preserves JSDoc on HorizonClient, StructureHandle, and all operation interfaces', () => {
    const checks: Array<[file: string, iface: string]> = [
      ['client.d.ts', 'HorizonClient'],
      ['api.d.ts', 'Api'],
      ['actions.d.ts', 'ProcessOperations'],
      ['actions.d.ts', 'ActionOperations'],
      ['records.d.ts', 'RecordOperations'],
      ['datasource.d.ts', 'DataSourceOperations'],
      ['relations.d.ts', 'RelationOperations'],
      ['files.d.ts', 'AssetOperations'],
      ['files.d.ts', 'FileOperations'],
      ['interactions.d.ts', 'StructureInteractionOperations'],
      ['interactions.d.ts', 'InteractionOperations'],
      ['workspaces.d.ts', 'WorkspaceOperations'],
      ['account.d.ts', 'AccountOperations'],
    ]

    const missing: string[] = []
    for (const [file, iface] of checks) {
      missing.push(...extractMissingJsDoc(readText(`types/${file}`), iface))
    }
    expect(missing).toEqual([])

    const structureDts = readText('types/structure.d.ts')
    expect(structureDts).toContain('/** All Business Data operations on the records of one Structure.')
    expect(structureDts).toContain(
      'extends RecordOperations<F>, DataSourceOperations, RelationOperations, FileOperations, ActionOperations, StructureInteractionOperations',
    )
  })

  it(
    'type-checks a strict consumer from the packed npm artifact under bundler and nodenext',
    { timeout: 15_000 },
    () => {
      withPackedPackage(root, ({ consumerDir, installedPkgDir }) => {
        for (const required of ['package.json', 'types/index.d.ts', 'src/index.ts', 'README.md', 'llms.txt', 'CHANGELOG.md']) {
          expect(ts.sys.fileExists(`${installedPkgDir}/${required}`), `Missing packed file: ${required}`).toBe(true)
        }
        expect(ts.sys.readDirectory(`${installedPkgDir}/src`, ['.js'])).toEqual([])
        expect(ts.sys.readDirectory(`${installedPkgDir}/types`, ['.js'])).toEqual([])

        const consumerEntry = `${consumerDir}/index.ts`
        const consumerSource = [
          `import {`,
          `  ApiError,`,
          `  KIT_VERSION,`,
          `  createHorizonClient,`,
          `  takeSetupToken,`,
          `  type BusinessInstance,`,
          `  type ChangeEvent,`,
          `  type DataSourceAnswer,`,
          `  type HorizonClient,`,
          `  type HumanInteractionResponse,`,
          `  type InboxSnapshot,`,
          `  type NotificationPage,`,
          `  type ProfileFeedbackSnapshot,`,
          `  type StructureHandle,`,
          `} from 'horizon-app-kit'`,
          `import { createMockInstallation, MockError, type MockDefinition } from 'horizon-app-kit/mock'`,
          ``,
          `export function mocked(definition: MockDefinition) {`,
          `  return { client: createHorizonClient(createMockInstallation(definition).client), MockError }`,
          `}`,
          ``,
          `interface Order { title: string; note?: string }`,
          ``,
          `export async function check(client: HorizonClient = createHorizonClient({ apiUrl: 'https://api.example.com', workspace: 'draft-orders' })) {`,
          `  const token = takeSetupToken()`,
          `  const orders: StructureHandle<Order> = client.structure<Order>('order')`,
          `  const ok: boolean = await client.restore()`,
          `  const list = await orders.list({ page: 1, pageSize: 25 })`,
          `  const item: BusinessInstance<Order> = await orders.get('ORD-1')`,
          `  await orders.update(item.instanceCode, { note: null }, { revision: item.revision })`,
          `  const answer: DataSourceAnswer = await orders.query('open-orders', { search: 'blue' })`,
          `  const rel = await orders.related('ORD-1', 'buyer')`,
          `  await orders.changeRelation('ORD-1', 'buyer', { add: ['BUY-2'] })`,
          `  await orders.relationOptions('buyer', { search: 'Ana' })`,
          `  await orders.execute('ORD-1', 'approve', { reason: 'ok' })`,
          `  await orders.upload('ORD-1', 'drawing', new Blob(['x']), { fileName: 'a.txt' })`,
          `  await orders.clearFile('ORD-1', 'photos')`,
          `  await client.download('asset-1')`,
          `  await client.deleteFile('asset-1')`,
          `  const pending = await orders.pendingInteractions('ORD-1', 'order-approval')`,
          `  const choices: string[] = await client.interaction.choices(pending.items[0]!.id)`,
          `  const responseBody: HumanInteractionResponse = { value: 'approved', comment: 'ok' }`,
          `  await client.interaction.respond('HI-1', responseBody)`,
          `  const events: ChangeEvent[] = []`,
          `  const snapshots: InboxSnapshot[] = []`,
          `  const pfSnapshots: ProfileFeedbackSnapshot[] = []`,
          `  const page: NotificationPage = await client.notifications.list({ metadataContext: 'published', limit: 20, offset: 0 })`,
          `  await client.notifications.markRead(page.items[0]!.id, true)`,
          `  await client.notifications.delete(page.items[0]!.id)`,
          `  await client.notifications.recordProfileFeedbackVisit()`,
          `  const stopChanges = client.subscribeToChanges({ structures: ['order'] }, (e) => events.push(e))`,
          `  const stopInbox = client.subscribeToInbox((s) => snapshots.push(s))`,
          `  const stopPf = client.subscribeToProfileFeedback((s) => pfSnapshots.push(s))`,
          `  stopChanges(); stopInbox(); stopPf()`,
          `  client.close()`,
          `  return { ok, token, list, answer, rel, choices, events, snapshots, pfSnapshots, page, KIT_VERSION, ApiError }`,
          `}`,
        ].join('\n')
        ts.sys.writeFile(consumerEntry, consumerSource)

        const expectedTypesEntry =
          ts.sys.realpath?.(`${installedPkgDir}/types/index.d.ts`) ?? `${installedPkgDir}/types/index.d.ts`

        for (const moduleResolution of [ts.ModuleResolutionKind.Bundler, ts.ModuleResolutionKind.NodeNext]) {
          const options: ts.CompilerOptions = {
            target: ts.ScriptTarget.ES2022,
            module: moduleResolution === ts.ModuleResolutionKind.NodeNext ? ts.ModuleKind.NodeNext : ts.ModuleKind.ESNext,
            moduleResolution,
            strict: true,
            skipLibCheck: false,
            noEmit: true,
            lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
          }
          const host = ts.createCompilerHost(options)
          const resolved = ts.resolveModuleName('horizon-app-kit', consumerEntry, options, host)
          const resolvedPath = resolved.resolvedModule?.resolvedFileName
          const normalizedResolved = resolvedPath ? (ts.sys.realpath?.(resolvedPath) ?? resolvedPath) : undefined
          expect(
            normalizedResolved,
            `Resolved target for moduleResolution=${moduleResolution}`,
          ).toBe(expectedTypesEntry)

          const program = ts.createProgram([consumerEntry], options, host)
          const diagnostics = ts.getPreEmitDiagnostics(program)
          expect(
            diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
            `Consumer diagnostics for moduleResolution=${moduleResolution}`,
          ).toEqual([])
        }
      })
    },
  )

  it('keeps package.json types and exports.types aligned with existing targets', () => {
    const pkg = JSON.parse(readText('package.json')) as {
      types?: string
      exports?: { '.'?: { types?: string; default?: string } }
      files?: string[]
    }
    expect(pkg.types).toBe('./types/index.d.ts')
    expect(pkg.exports?.['.']?.types).toBe('./types/index.d.ts')
    expect(pkg.exports?.['.']?.default).toBe('./src/index.ts')
    expect(ts.sys.fileExists(`${root}/${pkg.types}`)).toBe(true)
    expect(ts.sys.fileExists(`${root}/types/mock/index.d.ts`)).toBe(true)
    expect(pkg.files).toEqual(expect.arrayContaining(['src', 'types', 'README.md', 'llms.txt', 'CHANGELOG.md']))
  })

  it('links only shipped files and valid README anchors from llms.txt', () => {
    const llms = readText('llms.txt')
    const readme = readText('README.md')
    const readmeAnchors = new Set(
      readme
        .split('\n')
        .filter((line) => /^#+\s+/.test(line))
        .map((line) =>
          line
            .replace(/^#+\s+/, '')
            .trim()
            .toLowerCase()
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-'),
        ),
    )

    const links = Array.from(llms.matchAll(/\[[^\]]+\]\(([^)]+)\)/g), (match) => match[1]!)
    expect(links.length).toBeGreaterThan(0)
    for (const target of links) {
      const [filePath, anchor] = target.split('#')
      expect(ts.sys.fileExists(`${root}/${filePath}`), `Missing target file: ${filePath}`).toBe(true)
      if (anchor) {
        expect(readmeAnchors.has(anchor), `Missing README anchor: #${anchor}`).toBe(true)
      }
    }
  })
})
