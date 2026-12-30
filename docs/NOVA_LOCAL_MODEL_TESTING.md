# Testing NOVA's Android Local Model Runtime

This guide applies to the phone-only Android build containing the native llama.cpp integration.

## Before testing

- Use a 64-bit ARM Android phone. The current package targets `arm64-v8a`.
- The bundled app does not contain the model weights. NOVA stores downloaded model files in private app storage.
- The current Qwen 3.5 9B Q4_K_M model is about 5.68 GB. The optional vision projector is about 918 MB.
- Keep enough free storage for the remaining download, temporary data, and Android runtime headroom.
- Close memory-heavy apps before loading the model. Android shares physical RAM between the app, operating system, and other processes.

## Verify local inference

1. Install the debug APK produced by a successful Android CI run.
2. Open NOVA and let its model setup/download flow finish if the model is not already present.
3. Confirm the model status reports that the native runtime and model are available.
4. Load the model if NOVA has not already loaded it.
5. Send a short text request in the regular NOVA chat and confirm that the response identifies the on-device Qwen runtime.
6. Repeat with a multi-step request that needs one of NOVA's registered tools. Check the visible tool result and final response rather than trusting a completion claim.
7. Try a second prompt and confirm the response is not contaminated by the previous request.

## Offline-path check

1. Make sure the model is downloaded and loaded while online.
2. Enable airplane mode and ensure both Wi-Fi and mobile data are off.
3. Send a new text-only request in NOVA.
4. If it succeeds, local text generation did not need a NOVA backend server or hosted inference provider for that request.
5. Re-enable networking after the test.

This is a practical offline smoke test, not a packet-capture audit. Network-dependent tools such as web search still require connectivity.

## Vision check

- Image understanding requires the Qwen vision projector in addition to the main model.
- Download the projector if it is not already installed, then unload and reload the model so the runtime can initialize it.
- Test with a non-sensitive JPEG or PNG and verify the description against the actual image.
- The text-agent and image-generation routes are separate; do not assume image requests can also execute tool calls in the same model response.

## Stability and thermal checks

- Repeat short prompts several times.
- Test cancellation during generation.
- Unload and reload the model.
- Switch NOVA to the background and return.
- Watch device temperature and battery use. Stop if the phone becomes uncomfortably hot.
- Do not increase context or output limits until memory and thermal behavior are measured.

## Current product boundary

On Android, regular NOVA agent text generation routes through the native on-device llama.cpp runtime when the model is loaded. The app's available tools still have different requirements: local file and device operations may work offline, while web search and other network-dependent tools need connectivity. Tool availability depends on the implemented capability and Android permissions. A successful APK build does not prove that every feature has passed a real-device test.

The current local model is a Qwen checkpoint used with NOVA's agent instructions; it is not a separately trained NOVA foundation checkpoint. Record the exact phone model, Android version, APK commit, model file fingerprint, and test outcome when reporting real-device results.
