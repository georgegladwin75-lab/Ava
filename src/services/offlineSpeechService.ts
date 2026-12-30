import { Capacitor, registerPlugin } from '@capacitor/core'

type OfflineSpeechPlugin = {
  status(): Promise<{ supported: boolean; apiLevel: number; engine: string }>
  listen(options: { language: string }): Promise<{ text: string; engine: string }>
  stop(): Promise<void>
}

const nativeOfflineSpeech = registerPlugin<OfflineSpeechPlugin>('NovaOfflineSpeech')

export type OfflineSpeechStatus = {
  supported: boolean
  apiLevel: number
  engine: string
}

export async function getOfflineSpeechStatus(): Promise<OfflineSpeechStatus> {
  if (!Capacitor.isNativePlatform()) {
    return { supported: false, apiLevel: 0, engine: 'Android on-device recognition requires the AVA Android app.' }
  }
  try {
    return await nativeOfflineSpeech.status()
  } catch {
    return { supported: false, apiLevel: 0, engine: 'Offline recognition status unavailable.' }
  }
}

/** Explicit offline-only transcription. It never falls back to a network recognizer. */
export async function listenOfflineOnce(language = 'en-IN'): Promise<string> {
  if (!Capacitor.isNativePlatform()) throw new Error('Offline speech recognition requires the AVA Android app.')
  const status = await getOfflineSpeechStatus()
  if (!status.supported) throw new Error('This device does not provide Android on-device speech recognition. Install an offline language pack or use the regular voice mode.')
  const result = await nativeOfflineSpeech.listen({ language })
  const transcript = result.text?.trim()
  if (!transcript) throw new Error('No speech was recognised.')
  return transcript
}

export async function stopOfflineListening(): Promise<void> {
  if (Capacitor.isNativePlatform()) await nativeOfflineSpeech.stop()
}
