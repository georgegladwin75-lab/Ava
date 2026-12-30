import { Capacitor } from '@capacitor/core'
import { speakLocally, stopLocalSpeech, getLocalTtsStatus } from './localTtsService'
import { speakText, stopSpeaking } from './speechService'

export type VoiceStudioStatus = {
  available: boolean
  engine: string
  offlineOnly: boolean
}

/** AVA Voice Studio: local-first speech with no cloud TTS provider. */
export async function getVoiceStudioStatus(): Promise<VoiceStudioStatus> {
  if (Capacitor.isNativePlatform()) return getLocalTtsStatus()
  const available = typeof window !== 'undefined' && !!window.speechSynthesis
  return { available, engine: available ? 'Browser speech synthesis' : 'No speech engine available', offlineOnly: true }
}

export async function speakWithVoiceStudio(
  text: string,
  language = 'en-IN',
  onStarted?: () => void,
): Promise<void> {
  if (!text.trim()) return
  if (Capacitor.isNativePlatform()) {
    await speakLocally(text, language)
    onStarted?.()
    return
  }
  await speakText(text, onStarted)
}

export async function stopVoiceStudio(): Promise<void> {
  if (Capacitor.isNativePlatform()) await stopLocalSpeech()
  stopSpeaking()
}
