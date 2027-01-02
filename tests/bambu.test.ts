import { existsSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bambuLocations } from '../src/main/bambu'

vi.mock('node:fs', () => ({ existsSync: vi.fn() }))

beforeEach(() => vi.mocked(existsSync).mockReset())

describe('Bambu Studio locations', () => {
  it('finds the Mac executable, bundled profiles and user preferences', () => {
    vi.mocked(existsSync).mockImplementation((path) =>
      path === '/Applications/BambuStudio.app/Contents/MacOS/BambuStudio'
    )
    expect(bambuLocations('darwin', '/Users/test', {})).toEqual({
      executable: '/Applications/BambuStudio.app/Contents/MacOS/BambuStudio',
      profiles: '/Applications/BambuStudio.app/Contents/Resources/profiles',
      config: '/Users/test/Library/Application Support/BambuStudio/BambuStudio.conf'
    })
  })

  it('uses a per-user Mac install when there is no system install', () => {
    vi.mocked(existsSync).mockImplementation((path) =>
      path === '/Users/test/Applications/BambuStudio.app/Contents/MacOS/BambuStudio'
    )
    expect(bambuLocations('darwin', '/Users/test', {})?.profiles).toBe(
      '/Users/test/Applications/BambuStudio.app/Contents/Resources/profiles'
    )
  })

  it('keeps Windows resources and APPDATA separate', () => {
    expect(bambuLocations('win32', 'C:\\Users\\test', {
      ProgramFiles: 'D:\\Apps', APPDATA: 'C:\\Users\\test\\Roaming'
    })).toEqual({
      executable: 'D:\\Apps\\Bambu Studio\\bambu-studio.exe',
      profiles: 'D:\\Apps\\Bambu Studio\\resources\\profiles',
      config: 'C:\\Users\\test\\Roaming\\BambuStudio\\BambuStudio.conf'
    })
  })

  it('does not search the working directory when APPDATA is absent', () => {
    expect(bambuLocations('win32', 'C:\\Users\\test', {})?.config).toBe(
      'C:\\Users\\test\\AppData\\Roaming\\BambuStudio\\BambuStudio.conf'
    )
  })

  it('does not mistake an unsupported platform for Windows', () => {
    expect(bambuLocations('linux', '/home/test', {})).toBeNull()
  })
})
