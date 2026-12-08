import { rmSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const DEFAULT_ROOT = resolve(import.meta.dirname, '..')

function toPosix(path) {
  return path.replace(/\\/g, '/')
}

function normalizeRel(base, full) {
  const normalizedBase = toPosix(base).replace(/\/$/, '')
  const normalizedFull = toPosix(full)
  return normalizedFull.startsWith(`${normalizedBase}/`)
    ? normalizedFull.slice(normalizedBase.length + 1)
    : normalizedFull
}

function toDeclarationRuntimeExt(resolvedFile) {
  if (resolvedFile.endsWith('.d.mts') || resolvedFile.endsWith('.mts')) {
    return resolvedFile.replace(/(?:\.d)?\.mts$/, '.mjs')
  }
  if (resolvedFile.endsWith('.d.cts') || resolvedFile.endsWith('.cts')) {
    return resolvedFile.replace(/(?:\.d)?\.cts$/, '.cjs')
  }
  if (resolvedFile.endsWith('.d.ts')) {
    return resolvedFile.replace(/\.d\.ts$/, '.js')
  }
  if (resolvedFile.endsWith('.tsx') || resolvedFile.endsWith('.ts')) {
    return resolvedFile.replace(/\.tsx?$/, '.js')
  }
  return undefined
}

function collectRelativeModuleLiterals(dtsSourceFile) {
  const literals = []

  function visit(node) {
    let literal
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      literal = node.moduleSpecifier
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      literal = node.argument.literal
    } else if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) {
      literal = node.name
    }

    if (literal && (literal.text.startsWith('./') || literal.text.startsWith('../'))) {
      literals.push(literal)
    }
    ts.forEachChild(node, visit)
  }

  visit(dtsSourceFile)
  return literals
}

function rewriteRelativeDeclarationSpecifiers(fileName, text, containingFile, compilerOptions, host) {
  const dtsSourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const literals = collectRelativeModuleLiterals(dtsSourceFile)
  if (literals.length === 0) return text

  const edits = []
  for (const literal of literals) {
    const specifier = literal.text
    const resolved = ts.resolveModuleName(specifier, containingFile, compilerOptions, host)
    const resolvedFile = resolved.resolvedModule?.resolvedFileName
    if (!resolvedFile) {
      throw new Error(`Unresolved relative declaration specifier "${specifier}" in ${fileName}`)
    }
    const mappedTarget = toDeclarationRuntimeExt(resolvedFile)
    if (!mappedTarget) continue

    let nextSpecifier = toPosix(relative(dirname(containingFile), mappedTarget))
    if (!nextSpecifier.startsWith('./') && !nextSpecifier.startsWith('../')) {
      nextSpecifier = `./${nextSpecifier}`
    }
    if (nextSpecifier !== specifier) {
      edits.push({
        start: literal.getStart(dtsSourceFile) + 1,
        end: literal.getEnd() - 1,
        replacement: nextSpecifier,
      })
    }
  }

  if (edits.length === 0) return text
  edits.sort((a, b) => b.start - a.start)
  let output = text
  for (const edit of edits) {
    output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end)
  }
  return output
}

export function normalizeDeclarationText(text) {
  return text.replace(/[ \t]+$/gm, '')
}

export function emitDeclarations(root = DEFAULT_ROOT) {
  const configPath = resolve(root, 'tsconfig.types.json')
  const readResult = ts.readConfigFile(configPath, ts.sys.readFile)
  if (readResult.error) {
    throw new Error(ts.flattenDiagnosticMessageText(readResult.error.messageText, '\n'))
  }

  const parsed = ts.parseJsonConfigFileContent(readResult.config, ts.sys, root)
  const outDir = parsed.options.outDir ?? resolve(root, 'types')
  const host = ts.createCompilerHost(parsed.options)
  const program = ts.createProgram(parsed.fileNames, parsed.options, host)
  const files = new Map()

  const emitResult = program.emit(undefined, (fileName, text, _writeByteOrderMark, _onError, sourceFiles) => {
    const containingFile = sourceFiles?.[0]?.fileName ?? fileName
    const rewritten = rewriteRelativeDeclarationSpecifiers(fileName, text, containingFile, parsed.options, host)
    files.set(normalizeRel(outDir, fileName), normalizeDeclarationText(rewritten))
  })

  return {
    outDir,
    files,
    diagnostics: [...ts.getPreEmitDiagnostics(program), ...emitResult.diagnostics],
    options: parsed.options,
  }
}

const isCli = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isCli) {
  const { outDir, files, diagnostics, options } = emitDeclarations()
  if (diagnostics.length > 0) {
    console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, ts.createCompilerHost(options)))
    process.exit(1)
  }
  rmSync(outDir, { recursive: true, force: true })
  for (const [relPath, content] of files) {
    const target = resolve(outDir, relPath)
    ts.sys.createDirectory(dirname(target))
    writeFileSync(target, content)
  }
}
