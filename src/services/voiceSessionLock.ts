/**
 * Prevent overlapping native speech-recognition sessions.
 * Android's recognizer is process-wide; concurrent start calls can stop or
 * cross-deliver transcripts between AVA interactions.
 */
export function createVoiceSessionLock() {
  let active = false;

  return {
    acquire() {
      if (active) {
        throw new Error('Voice recognition is already active. Please wait for it to finish.');
      }
      active = true;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active = false;
      };
    },
    isActive() {
      return active;
    }
  };
}

export const nativeVoiceSessionLock = createVoiceSessionLock();
