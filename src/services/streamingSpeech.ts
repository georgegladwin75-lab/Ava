import { speakWithVoiceStudio, stopVoiceStudio } from './voiceStudioService'
import { MAX_FIRST_SPEECH_CHUNK, MAX_SPEECH_CHUNK, takeSpeechChunks } from './speechChunks'
import { commonOverlap, spokenResumeIndex } from './speechProgress'

export type StreamingSpeaker = {
  update(fullText: string): void
  finish(finalText?: string): Promise<void>
  stop(): void
  hasSpoken(): boolean
}

/** Streams sentence-sized chunks through AVA Voice Studio only. */
export function createStreamingSpeaker(options: {
  clean: (text: string) => string
  isMuted: () => boolean
  language?: string
  onSpeechStart?: () => void
}): StreamingSpeaker {
  const { clean, isMuted, language, onSpeechStart } = options
  let lastFull = ''
  let consumed = 0
  let pending = ''
  const queue: string[] = []
  const spokenChunks: string[] = []
  let spokenAnything = false
  let audioStarted = false
  let stopped = false
  let pumping = false

  const notifySpeechStart = () => {
    if (audioStarted) return
    audioStarted = true
    onSpeechStart?.()
  }
  const dropQueue = () => { queue.length = 0; pending = '' }
  const resetStream = () => { dropQueue(); consumed = 0; lastFull = '' }

  const takeReadyChunks = () => {
    const firstLimit = !spokenAnything && !queue.length ? MAX_FIRST_SPEECH_CHUNK : undefined
    const { chunks, rest } = takeSpeechChunks(pending, MAX_SPEECH_CHUNK, firstLimit)
    pending = rest
    queue.push(...chunks)
  }

  const pump = async () => {
    if (pumping || stopped) return
    pumping = true
    try {
      while (!stopped && queue.length) {
        if (isMuted()) { queue.length = 0; break }
        const chunk = queue.shift()!
        spokenAnything = true
        spokenChunks.push(chunk)
        try {
          await speakWithVoiceStudio(chunk, language, notifySpeechStart)
        } catch (error) {
          console.warn('[AVA Voice Studio] Speech playback unavailable:', error)
        }
      }
    } finally { pumping = false }
  }

  const waitForIdle = async () => {
    while (!stopped && (pumping || queue.length)) await new Promise(resolve => setTimeout(resolve, 60))
  }

  return {
    update(fullText: string) {
      if (stopped || isMuted() || fullText === lastFull) return
      const cleaned = clean(fullText)
      let start: number
      if (fullText.startsWith(lastFull)) start = Math.min(consumed, cleaned.length)
      else {
        const overlap = commonOverlap(lastFull, fullText)
        if (overlap > 0) start = Math.min(overlap, cleaned.length)
        else { resetStream(); start = 0 }
      }
      lastFull = fullText
      consumed = cleaned.length
      if (cleaned.length <= start) return
      pending += cleaned.slice(start)
      takeReadyChunks()
      void pump()
    },
    async finish(finalText?: string) {
      if (stopped) return
      if (isMuted()) { dropQueue(); return }
      if (typeof finalText === 'string' && finalText.trim()) {
        const cleanedFinal = clean(finalText)
        const resume = spokenAnything ? spokenResumeIndex(cleanedFinal, spokenChunks) : -1
        dropQueue()
        pending = resume >= 0 ? cleanedFinal.slice(resume) : cleanedFinal
      }
      takeReadyChunks()
      const tail = pending.trim()
      pending = ''
      if (tail) queue.push(tail)
      void pump()
      await waitForIdle()
    },
    stop() {
      stopped = true
      dropQueue()
      void stopVoiceStudio()
    },
    hasSpoken() { return audioStarted },
  }
}
