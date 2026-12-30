import assert from 'node:assert/strict'
import { createVoiceSessionLock } from '../src/services/voiceSessionLock.ts'

const lock = createVoiceSessionLock()
assert.equal(lock.isActive(), false)

const releaseFirst = lock.acquire()
assert.equal(lock.isActive(), true)
assert.throws(
  () => lock.acquire(),
  /Voice recognition is already active/,
  'a second native voice session must not overlap the first',
)

releaseFirst()
assert.equal(lock.isActive(), false)
releaseFirst()
assert.equal(lock.isActive(), false, 'release must be safe to call more than once')

const releaseSecond = lock.acquire()
assert.equal(lock.isActive(), true)
releaseSecond()
assert.equal(lock.isActive(), false)

console.log('NOVA voice session concurrency tests passed.')
