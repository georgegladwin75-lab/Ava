import { Capacitor, registerPlugin } from '@capacitor/core'
import { apiFetch } from './api'
import { getDeviceKeys } from '../core/deviceKeys'

type NativeAudioPlugin = {
  playMp3(options: { data: string }): Promise<void>
  stop(): Promise<void>
}
const NativeAudio = registerPlugin<NativeAudioPlugin>('NovaAudio')

export type VoiceStudioStatus = {
  available: boolean
  engine: string
  offlineOnly: boolean
}

let activeAudio: HTMLAudioElement | null = null
let activeUrl: string | null = null

async function configured(): Promise<boolean> {
  try {
    const url = localStorage.getItem('ava-server-url') || ''
    const keys = await getDeviceKeys()
    return !!url && keys.backendToken.length >= 16
  } catch {
    return false
  }
}

/** AVA speech output uses the authenticated server-side Fish Audio proxy only. */
export async function getVoiceStudioStatus(): Promise<VoiceStudioStatus> {
  const ready = await configured()
  return {
    available: ready,
    engine: ready ? 'Fish Audio s3-pro-free · AVA server' : 'Connect an AVA server in Settings',
    offlineOnly: false,
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export async function speakWithVoiceStudio(
  text: string,
  language = 'en-IN',
  onStarted?: () => void,
): Promise<void> {
  const clean = text.trim()
  if (!clean) return
  if (new TextEncoder().encode(clean).byteLength > 65536) {
    throw new Error('This speech segment is too long for Fish Audio free tier. It must be split into smaller sentences.')
  }

  const response = await apiFetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: clean, language: language.toLowerCase().startsWith('ml') ? 'ml' : 'en' }),
  })
  if (!response.ok) {
    let message = 'Fish Audio speech generation failed.'
    try {
      const data = await response.json() as { error?: string }
      if (data.error) message = data.error
    } catch { /* retain generic error */ }
    throw new Error(message)
  }

  const audio = new Uint8Array(await response.arrayBuffer())
  if (!audio.length || audio.length > 8 * 1024 * 1024) throw new Error('Fish Audio returned empty or oversized audio.')
  onStarted?.()

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await NativeAudio.playMp3({ data: toBase64(audio) })
    return
  }

  if (activeAudio) {
    activeAudio.pause()
    activeAudio.src = ''
  }
  if (activeUrl) URL.revokeObjectURL(activeUrl)
  const blob = new Blob([audio.slice().buffer as ArrayBuffer], { type: 'audio/mpeg' })
  activeUrl = URL.createObjectURL(blob)
  activeAudio = new Audio(activeUrl)
  await new Promise<void>((resolve, reject) => {
    const player = activeAudio!
    player.onended = () => resolve()
    player.onerror = () => reject(new Error('The browser could not play Fish Audio output.'))
    void player.play().catch(() => reject(new Error('Audio playback was blocked by the browser. Tap the voice preview again.')))
  })
}

export async function stopVoiceStudio(): Promise<void> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try { await NativeAudio.stop() } catch { /* playback may already have ended */ }
  }
  if (activeAudio) {
    activeAudio.pause()
    activeAudio.src = ''
    activeAudio = null
  }
  if (activeUrl) {
    URL.revokeObjectURL(activeUrl)
    activeUrl = null
  }
}
