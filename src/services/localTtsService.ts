import { Capacitor, registerPlugin } from '@capacitor/core'

type LocalTtsPlugin = {
  status(): Promise<{ available: boolean; engine: string; offlineOnly: boolean }>
  speak(options: { text: string; language: string }): Promise<void>
  stop(): Promise<void>
}

const nativeLocalTts = registerPlugin<LocalTtsPlugin>('NovaLocalTts')

export async function getLocalTtsStatus(): Promise<{ available: boolean; engine: string; offlineOnly: boolean }> {
  if (!Capacitor.isNativePlatform()) return { available: false, engine: 'Android TTS is available only in the native app.', offlineOnly: true }
  return nativeLocalTts.status()
}

/** Speak using an installed offline Android voice. No cloud request is made. */
export async function speakLocally(text: string, language = 'en-IN'): Promise<void> {
  if (!Capacitor.isNativePlatform()) throw new Error('Local Android speech requires the AVA Android app.')
  if (!text.trim() || text.length > 8000) throw new Error('Speech text must contain 1–8000 characters.')
  await nativeLocalTts.speak({ text, language })
}

export async function stopLocalSpeech(): Promise<void> {
  if (Capacitor.isNativePlatform()) await nativeLocalTts.stop()
}
