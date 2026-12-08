import type ts from 'typescript'

export interface EmittedDeclarations {
  outDir: string
  files: Map<string, string>
  diagnostics: ts.Diagnostic[]
  options: ts.CompilerOptions
}

export function normalizeDeclarationText(text: string): string
export function emitDeclarations(root?: string): EmittedDeclarations
