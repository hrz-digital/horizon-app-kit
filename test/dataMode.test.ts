import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDataModeSwitch } from '../src'
import { createMockInstallation } from '../src/mock'
import { memoryStorage } from '../src/mock/store'

function browser(hash = '', stored: Record<string, string> = {}) {
  const storage = memoryStorage()
  for (const [key, value] of Object.entries(stored)) storage.setItem(key, value)
  const reload = vi.fn()
  const listeners: ((event: { key: string; newValue: string | null }) => void)[] = []
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('location', { hash, reload })
  vi.stubGlobal('window', { addEventListener: (_: string, listener: (typeof listeners)[number]) => listeners.push(listener) })
  return { storage, reload, change: (key: string, newValue: string | null) => listeners.forEach((l) => l({ key, newValue })) }
}

afterEach(() => void vi.unstubAllGlobals())

describe('data mode', () => {
  it('starts on the mock, or on the remembered mode', () => {
    browser()
    expect(createDataModeSwitch({ key: 'mode' }).current).toBe('mock')
    expect(createDataModeSwitch({ key: 'mode', initial: 'core' }).current).toBe('core')
    browser('', { mode: 'core' })
    expect(createDataModeSwitch({ key: 'mode' }).current).toBe('core')
  })

  it('opens an emailed password link against the Installation', () => {
    const { storage } = browser('#setup=abc', { mode: 'mock' })
    expect(createDataModeSwitch({ key: 'mode' }).current).toBe('core')
    expect(storage.getItem('mode')).toBe('core')
  })

  it('signs out before it switches, even when signing out fails', async () => {
    const { storage, reload } = browser()
    const mode = createDataModeSwitch({ key: 'mode' })
    const logout = vi.fn().mockRejectedValue(new Error('offline'))
    await mode.select('mock', { logout })
    expect(logout).not.toHaveBeenCalled()
    await mode.select('core', { logout })
    expect(logout).toHaveBeenCalledOnce()
    expect([storage.getItem('mode'), reload.mock.calls.length]).toEqual(['core', 1])
  })

  it('reloads when another tab switches', () => {
    const { reload, change } = browser()
    createDataModeSwitch({ key: 'mode' })
    change('other', 'core')
    change('mode', 'mock')
    expect(reload).not.toHaveBeenCalled()
    change('mode', 'core')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads the mock when another tab resets it', () => {
    const { reload, change } = browser()
    createMockInstallation({ storageKey: 'data', users: [], structures: {} })
    change('data', null)
    expect(reload).toHaveBeenCalledOnce()
  })
})
