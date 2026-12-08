import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export function withPackedPackage(root, fn) {
  const workDir = mkdtempSync(join(tmpdir(), 'horizon-app-kit-pack-'))
  try {
    const packRaw = execFileSync(
      'npm',
      ['pack', '--json', '--ignore-scripts', '--pack-destination', workDir],
      { cwd: root, encoding: 'utf8' },
    )
    const packInfo = JSON.parse(packRaw)
    const tarballPath = resolve(workDir, packInfo[0].filename)
    const consumerDir = join(workDir, 'consumer')
    const installedPkgDir = join(consumerDir, 'node_modules', 'horizon-app-kit')

    mkdirSync(installedPkgDir, { recursive: true })
    execFileSync('tar', ['-xzf', tarballPath, '-C', installedPkgDir, '--strip-components=1'])
    writeFileSync(join(consumerDir, 'package.json'), JSON.stringify({ name: 'consumer-check', private: true, type: 'module' }))

    return fn({ workDir, consumerDir, installedPkgDir, tarballPath })
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}
