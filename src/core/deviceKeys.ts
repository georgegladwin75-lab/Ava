import { Capacitor, registerPlugin } from '@capacitor/core'

const LEGACY_KEYS = {
  tavily: 'nova-tavily-key',
  backendToken: 'ava-backend-token',
} as const

export type DeviceKeyName = keyof typeof LEGACY_KEYS
export type DeviceKeys = Record<DeviceKeyName, string>

type SecureStoragePlugin = {
  getAll(): Promise<{ values: Partial<DeviceKeys> }>
  setAll(options: { values: DeviceKeys }): Promise<void>
  removeAll(): Promise<void>
}

const SecureStorage = registerPlugin<SecureStoragePlugin>('NovaSecureStorage')
const EMPTY_KEYS: DeviceKeys = { tavily: '', backendToken: '' }
let cachedKeys: DeviceKeys | null = null
let loadPromise: Promise<DeviceKeys> | null = null

function nativeStorageAvailable(): boolean {
  return Capacitor.getPlatform() === 'android'
}

/**
 * Reads the Android Keystore-backed vault. On the first upgraded launch,
 * migrate any legacy WebView values into the vault before deleting plaintext.
 */
export async function getDeviceKeys(): Promise<DeviceKeys> {
  if (cachedKeys) return { ...cachedKeys }
  if (!nativeStorageAvailable()) return { ...EMPTY_KEYS }
  if (loadPromise) return loadPromise

  loadPromise = (async () => {
    const result = await SecureStorage.getAll()
    const values: DeviceKeys = { tavily: result.values.tavily || '', backendToken: result.values.backendToken || '' }
    const legacy: Partial<DeviceKeys> = {}
    for (const name of Object.keys(LEGACY_KEYS) as DeviceKeyName[]) {
      const oldValue = localStorage.getItem(LEGACY_KEYS[name]) || ''
      if (!values[name] && oldValue) legacy[name] = oldValue
    }

    if (Object.keys(legacy).length) {
      const migrated = { ...values, ...legacy }
      await SecureStorage.setAll({ values: migrated })
      cachedKeys = migrated
    } else {
      cachedKeys = values
    }

    // Remove retired cloud AI credentials from legacy plaintext storage.
    localStorage.removeItem('nova-groq-key')
    localStorage.removeItem('nova-nvidia-key')
    // Delete legacy plaintext only after the secure read/migration succeeded.
    for (const key of Object.values(LEGACY_KEYS)) localStorage.removeItem(key)
    return { ...cachedKeys }
  })()

  try {
    return await loadPromise
  } finally {
    loadPromise = null
  }
}

export async function setDeviceKeys(values: DeviceKeys): Promise<void> {
  if (!nativeStorageAvailable()) throw new Error('Encrypted Android storage is available only inside the AVA Android app.')
  const clean: DeviceKeys = {
    tavily: values.tavily.trim(),
    backendToken: values.backendToken.trim(),
  }
  await SecureStorage.setAll({ values: clean })
  for (const key of Object.values(LEGACY_KEYS)) localStorage.removeItem(key)
  localStorage.removeItem('nova-nvidia-key')
  cachedKeys = clean
}

export async function clearDeviceKeys(): Promise<void> {
  if (!nativeStorageAvailable()) throw new Error('Encrypted Android storage is available only inside the AVA Android app.')
  await SecureStorage.removeAll()
  for (const key of Object.values(LEGACY_KEYS)) localStorage.removeItem(key)
  localStorage.removeItem('nova-nvidia-key')
  cachedKeys = { ...EMPTY_KEYS }
}
