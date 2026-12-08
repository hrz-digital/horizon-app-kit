import ts from 'typescript'
import { describe, expect, it } from 'vitest'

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

function emitDeclarations(): { files: Map<string, string>; diagnostics: ts.Diagnostic[] } {
  const configPath = `${root}/tsconfig.types.json`
  const readResult = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path))
  if (readResult.error) throw new Error(ts.flattenDiagnosticMessageText(readResult.error.messageText, '\n'))

  const parsed = ts.parseJsonConfigFileContent(readResult.config, ts.sys, root)
  const program = ts.createProgram(parsed.fileNames, parsed.options)
  const files = new Map<string, string>()

  const emitResult = program.emit(undefined, (fileName, text) => {
    files.set(normalizeRel(typesDir, fileName), text.replace(/[ \t]+$/gm, ''))
  })

  return {
    files,
    diagnostics: [...ts.getPreEmitDiagnostics(program), ...emitResult.diagnostics],
  }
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
  it('matches tsc -p tsconfig.types.json output without drift', () => {
    const { files, diagnostics } = emitDeclarations()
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

  it('type-checks a strict consumer without skipLibCheck under bundler and nodenext', () => {
    const sampleSource = [
      `import { ApiError, KIT_VERSION, createHorizonClient, takeSetupToken } from './types/index.js'`,
      `const client = createHorizonClient({ apiUrl: 'https://api.example.com', workspace: 'draft-orders' })`,
      `const orders = client.structure<{ title: string; note?: string }>('order')`,
      `const check = async () => {`,
      `  const ok: boolean = await client.restore()`,
      `  const list = await orders.list({ page: 1, pageSize: 25 })`,
      `  const item = await orders.get('ORD-1')`,
      `  await orders.update(item.instanceCode, { note: null }, { revision: item.revision })`,
      `  await orders.query('open-orders', { search: 'blue' })`,
      `  await orders.execute('ORD-1', 'approve', { reason: 'ok' })`,
      `  await orders.upload('ORD-1', 'drawing', new Blob(['x']), { fileName: 'a.txt' })`,
      `  const choices: string[] = await client.interaction.choices('HI-1')`,
      `  await client.interaction.respond('HI-1', { value: 'approved', comment: 'ok' })`,
      `  const stopChanges = client.subscribeToChanges({ structures: ['order'] }, () => {})`,
      `  const stopInbox = client.subscribeToInbox(() => {})`,
      `  stopChanges(); stopInbox()`,
      `  return { ok, list, choices, KIT_VERSION, takeSetupToken, ApiError }`,
      `}`,
      `export { check }`,
    ].join('\n')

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
      const consumerFile = `${root}/__consumer_check__.ts`
      const host = ts.createCompilerHost(options)
      const originalGetSourceFile = host.getSourceFile.bind(host)
      const originalFileExists = host.fileExists.bind(host)
      host.fileExists = (fileName) => (fileName === consumerFile ? true : originalFileExists(fileName))
      host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
        if (fileName === consumerFile) {
          return ts.createSourceFile(fileName, sampleSource, languageVersion)
        }
        return originalGetSourceFile(fileName, languageVersion, onError, shouldCreate)
      }
      const program = ts.createProgram([consumerFile], options, host)
      const diagnostics = ts.getPreEmitDiagnostics(program)
      expect(
        diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
        `Consumer diagnostics for moduleResolution=${moduleResolution}`,
      ).toEqual([])
    }
  })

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
