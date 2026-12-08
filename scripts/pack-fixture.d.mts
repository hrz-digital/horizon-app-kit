export interface PackedPackageContext {
  workDir: string
  consumerDir: string
  installedPkgDir: string
  tarballPath: string
}

export function withPackedPackage<T>(root: string, fn: (ctx: PackedPackageContext) => T): T
