import assert from 'node:assert/strict'
import { generateFishAudioSpeech } from '../server/fish-audio-tts.js'

const calls = []
const fakeFetch = async (url, options) => {
  calls.push({ url, options })
  return {
    ok: true,
    status: 200,
    headers: { get: name => name.toLowerCase() === 'content-type' ? 'audio/mpeg' : null },
    arrayBuffer: async () => Uint8Array.from([73, 68, 51, 1, 2, 3]).buffer,
  }
}

const success = await generateFishAudioSpeech({
  text: 'Hello AVA',
  language: 'en',
  env: { FISH_API_KEY: 'server-secret' },
  fetchImpl: fakeFetch,
})
assert.equal(success.status, 200)
assert.equal(success.contentType, 'audio/mpeg')
assert.equal(success.body.length, 6)
assert.equal(calls[0].url, 'https://api.fish.audio/v1/tts')
assert.equal(calls[0].options.headers.Authorization, 'Bearer server-secret')
assert.equal(calls[0].options.headers.model, 's3-pro-free')
assert.deepEqual(JSON.parse(calls[0].options.body), { text: 'Hello AVA', format: 'mp3', language: 'en' })

const missingKey = await generateFishAudioSpeech({ text: 'hello', env: {} })
assert.equal(missingKey.status, 503)

const emptyText = await generateFishAudioSpeech({ text: '  ', env: { FISH_API_KEY: 'x' } })
assert.equal(emptyText.status, 400)

const oversizedText = await generateFishAudioSpeech({ text: 'x'.repeat(65537), env: { FISH_API_KEY: 'x' } })
assert.equal(oversizedText.status, 413)

const limited = await generateFishAudioSpeech({
  text: 'hello',
  env: { FISH_API_KEY: 'x' },
  fetchImpl: async () => ({ ok: false, status: 429 }),
})
assert.equal(limited.status, 429)

const rejected = await generateFishAudioSpeech({
  text: 'hello',
  env: { FISH_API_KEY: 'x' },
  fetchImpl: async () => ({ ok: false, status: 401 }),
})
assert.equal(rejected.status, 502)
assert.match(rejected.body.error, /credentials/)
assert.ok(!JSON.stringify(rejected).includes('server-secret'))

console.log('Fish Audio server proxy tests passed.')
