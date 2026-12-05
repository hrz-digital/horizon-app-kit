import { it } from 'vitest'
import { configured, smoke, type SmokeEnv } from './run'

// This file is the one place that reads the environment; Node's types are not a dependency.
declare const process: { env: SmokeEnv; stdout: { write(text: string): void } }

it.skipIf(!configured(process.env))('runs against the Installation', async () => {
  await smoke(process.env, { log: (line) => process.stdout.write(`${line}\n`) })
})
