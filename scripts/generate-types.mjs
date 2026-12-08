import { rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '..')
const configPath = resolve(root, 'tsconfig.types.json')
const readResult = ts.readConfigFile(configPath, ts.sys.readFile)
if (readResult.error) throw new Error(ts.flattenDiagnosticMessageText(readResult.error.messageText, '\n'))

const parsed = ts.parseJsonConfigFileContent(readResult.config, ts.sys, root)
const outDir = parsed.options.outDir ?? resolve(root, 'types')
rmSync(outDir, { recursive: true, force: true })

const program = ts.createProgram(parsed.fileNames, parsed.options)
const diagnostics = [...ts.getPreEmitDiagnostics(program)]
const emitResult = program.emit(undefined, (fileName, text) => {
  ts.sys.createDirectory(dirname(fileName))
  writeFileSync(fileName, text.replace(/[ \t]+$/gm, ''))
})
diagnostics.push(...emitResult.diagnostics)

if (diagnostics.length > 0) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, ts.createCompilerHost(parsed.options)))
  process.exit(1)
}
