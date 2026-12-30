export type AVASettings = {
  language: 'en' | 'ml'
  voiceEnabled: boolean
  darkMode: boolean
}

const SETTINGS_KEY = 'nova-settings'

const DEFAULT_SETTINGS: AVASettings = {
  language: 'en',
  voiceEnabled: true,
  darkMode: true,
}

export function getSettings(): AVASettings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY)
    if (saved) {
      const { aiMode: _legacyMode, ...cleanSaved } = JSON.parse(saved)
      const settings: AVASettings = {
        ...DEFAULT_SETTINGS,
        ...cleanSaved,
      }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
      return settings
    }
  } catch {
    console.warn('[AVA] Could not load settings.')
  }

  return { ...DEFAULT_SETTINGS }
}

export function updateSettings(
  updates: Partial<AVASettings>,
): AVASettings {
  const settings = {
    ...getSettings(),
    ...updates,
  }

  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  return settings
}

export function resetSettings(): AVASettings {
  localStorage.removeItem(SETTINGS_KEY)
  return { ...DEFAULT_SETTINGS }
}
