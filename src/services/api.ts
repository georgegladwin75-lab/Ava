import { handleLocalRequest } from '../core/localApi'
import { getDeviceKeys } from '../core/deviceKeys'

const DEFAULT_TIMEOUT_MS = 60000

function jsonError(status: number, error: string, code: string): Response {
  return new Response(JSON.stringify({ error, code }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** The phone remains local-first. Only the explicitly configured Fish Audio TTS route uses the paired server. */
export async function apiFetch(path: string, options: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const endpoint = path.startsWith('/') ? path : `/${path}`
  if (endpoint.split('?')[0] === '/api/tts') {
    let serverUrl = ''
    try { serverUrl = localStorage.getItem('ava-server-url') || '' } catch { /* storage unavailable */ }
    if (!serverUrl) return jsonError(503, 'Connect your AVA server in Settings to use Fish Audio speech.', 'AVA_SERVER_NOT_CONFIGURED')

    let target: URL
    try {
      target = new URL(serverUrl)
      if (target.username || target.password || target.search || target.hash || target.pathname !== '/' && target.pathname !== '') {
        return jsonError(400, 'Enter only the base URL of your AVA server.', 'INVALID_AVA_SERVER_URL')
      }
      if (target.protocol !== 'https:') {
        return jsonError(400, 'Use an HTTPS address for your AVA server. Android blocks plain HTTP network connections.', 'INSECURE_AVA_SERVER_URL')
      }
    } catch {
      return jsonError(400, 'The AVA server URL is invalid.', 'INVALID_AVA_SERVER_URL')
    }

    let token = ''
    try { token = (await getDeviceKeys()).backendToken || '' } catch {
      return jsonError(503, 'Android secure storage is unavailable. The server token was not read.', 'SECURE_STORAGE_UNAVAILABLE')
    }
    if (token.length < 16) return jsonError(503, 'Save your AVA server access token in Settings.', 'AVA_SERVER_TOKEN_MISSING')

    const headers = new Headers(options.headers || {})
    headers.set('x-nova-token', token)
    try {
      return await fetch(new URL('/api/tts', target.origin).toString(), {
        ...options,
        headers,
        signal: options.signal || AbortSignal.timeout(timeoutMs),
      })
    } catch {
      return jsonError(502, 'Could not reach the configured AVA server. Check its address and network connection.', 'AVA_SERVER_UNREACHABLE')
    }
  }

  const local = await handleLocalRequest(endpoint, options)
  if (local) return local
  return jsonError(501, 'This feature is not available in the phone-only AVA build yet.', 'FEATURE_NOT_AVAILABLE_IN_PHONE_BUILD')
}
