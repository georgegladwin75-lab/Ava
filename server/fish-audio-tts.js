const FISH_TTS_URL = 'https://api.fish.audio/v1/tts'
const MAX_TEXT_BYTES = 65536
const MAX_AUDIO_BYTES = 8 * 1024 * 1024

function reply(status, body, contentType = 'application/json') {
  return { status, body, contentType }
}

/**
 * Server-side Fish Audio proxy. API credentials are read only from server
 * environment variables and are never returned to the client.
 */
export async function generateFishAudioSpeech({
  text,
  language,
  env = process.env,
  fetchImpl = fetch,
}) {
  if (typeof text !== 'string' || !text.trim()) {
    return reply(400, { error: 'Speech text is required.' })
  }
  const cleanText = text.trim()
  const byteLength = Buffer.byteLength(cleanText, 'utf8')
  if (byteLength > MAX_TEXT_BYTES) {
    return reply(413, { error: 'Speech text exceeds the 64 KiB free-model limit.' })
  }

  const apiKey = String(env.FISH_API_KEY || env.FISH_AUDIO_API_KEY || '').trim()
  if (!apiKey) {
    return reply(503, { error: 'Fish Audio is not configured on the AVA server.' })
  }

  const model = String(env.FISH_AUDIO_MODEL || 's3-pro-free').trim()
  if (!['s3-pro-free', 's3-pro'].includes(model)) {
    return reply(503, { error: 'The configured Fish Audio model is not allowed.' })
  }

  const payload = { text: cleanText, format: 'mp3' }
  const voiceId = String(env.FISH_AUDIO_VOICE_ID || '').trim()
  if (voiceId) payload.reference_id = voiceId
  const normalizedLanguage = typeof language === 'string' ? language.trim().slice(0, 16) : ''
  if (normalizedLanguage) payload.language = normalizedLanguage

  let response
  try {
    response = await fetchImpl(FISH_TTS_URL, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        model,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60000),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return reply(504, { error: 'Fish Audio speech generation timed out.' })
    }
    return reply(502, { error: 'Fish Audio could not be reached. Check the server connection.' })
  }

  if (!response.ok) {
    if (response.status === 429) return reply(429, { error: 'Fish Audio free-tier rate limit reached. Try again later.' })
    if (response.status === 401 || response.status === 403) {
      return reply(502, { error: 'Fish Audio rejected the server credentials. Check FISH_API_KEY.' })
    }
    if (response.status === 400) {
      return reply(400, { error: 'Fish Audio rejected the speech request. Check the text and voice configuration.' })
    }
    return reply(502, { error: 'Fish Audio speech generation failed.' })
  }

  const contentType = String(response.headers?.get?.('content-type') || 'audio/mpeg').toLowerCase()
  if (!contentType.startsWith('audio/')) {
    return reply(502, { error: 'Fish Audio returned an unexpected response format.' })
  }

  let audio
  try {
    audio = Buffer.from(await response.arrayBuffer())
  } catch {
    return reply(502, { error: 'Fish Audio returned unreadable audio data.' })
  }
  if (!audio.length || audio.length > MAX_AUDIO_BYTES) {
    return reply(502, { error: 'Fish Audio returned empty or oversized audio data.' })
  }

  return reply(200, audio, 'audio/mpeg')
}

export function createFishAudioTTSHandler(options = {}) {
  return async function fishAudioTTSHandler(req, res) {
    const result = await generateFishAudioSpeech({
      text: req.body?.text,
      language: req.body?.language,
      env: options.env || process.env,
      fetchImpl: options.fetchImpl || fetch,
    })
    res.status(result.status)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (result.contentType === 'audio/mpeg') {
      res.setHeader('Content-Type', result.contentType)
      res.setHeader('Content-Length', String(result.body.length))
      return res.send(result.body)
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.json(result.body)
  }
}
