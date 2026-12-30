import { useEffect, useState } from 'react'
import { getVoiceStudioStatus, speakWithVoiceStudio, stopVoiceStudio, type VoiceStudioStatus } from '../services/voiceStudioService'

export default function VoiceStudioPanel() {
  const [status, setStatus] = useState<VoiceStudioStatus | null>(null)
  const [language, setLanguage] = useState<'en-IN' | 'ml-IN'>('en-IN')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('Checking installed offline voices…')

  const refresh = async () => {
    try {
      const result = await getVoiceStudioStatus()
      setStatus(result)
      setMessage(result.available
        ? `${result.engine} · offline mode`
        : 'No speech engine is currently available. Install an offline voice in your device Text-to-speech settings.')
    } catch (error) {
      setStatus({ available: false, engine: 'Unavailable', offlineOnly: true })
      setMessage(error instanceof Error ? error.message : 'Could not inspect speech engines.')
    }
  }

  useEffect(() => { void refresh() }, [])

  const preview = async () => {
    setBusy(true)
    setMessage('Playing Voice Studio sample…')
    try {
      await speakWithVoiceStudio(
        language === 'ml-IN' ? 'നമസ്കാരം. ഞാൻ നോവയാണ്. എനിക്ക് നിങ്ങളെ എങ്ങനെ സഹായിക്കാം?' : 'Hello. I am AVA. How can I help you today?',
        language,
      )
      setMessage('Voice preview completed.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Voice preview failed.')
    } finally { setBusy(false) }
  }

  return (
    <div className="settings-token" aria-label="AVA Voice Studio">
      <label>AVA Voice Studio</label>
      <p>Local speech generation. No Fish Audio account, API key or cloud speech request is used.</p>
      <p role="status">{message}</p>
      <label htmlFor="nova-voice-language">Preview language</label>
      <select id="nova-voice-language" value={language} onChange={event => setLanguage(event.target.value as 'en-IN' | 'ml-IN')}>
        <option value="en-IN">English (India)</option>
        <option value="ml-IN">Malayalam</option>
      </select>
      <button type="button" disabled={busy || !status?.available} onClick={() => void preview()}>
        {busy ? 'Playing…' : 'Preview voice'}
      </button>
      <button type="button" disabled={busy} onClick={() => void stopVoiceStudio()}>
        Stop voice
      </button>
      <button type="button" onClick={() => void refresh()}>Refresh voice status</button>
    </div>
  )
}
