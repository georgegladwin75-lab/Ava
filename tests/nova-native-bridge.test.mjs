import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const main = await read('../android/app/src/main/java/com/nova/assistant/MainActivity.java')
const gradle = await read('../android/app/build.gradle')
const workflow = await read('../.github/workflows/nova-phone-only-android.yml')
const app = await read('../src/App.tsx')

for (const path of [
  '../android/app/src/main/java/com/nova/assistant/NativeLlamaRuntime.java',
  '../android/app/src/main/java/com/nova/assistant/NovaInferencePlugin.java',
  '../android/app/src/main/cpp/nova_llama_jni.cpp',
  '../android/app/src/main/cpp/CMakeLists.txt',
]) {
  await access(new URL(path, import.meta.url))
}

assert.ok(main.includes('registerPlugin(NovaWakeWordPlugin.class)'), 'wake-word plugin remains registered')
assert.ok(main.includes('registerPlugin(NovaDevicePlugin.class)'), 'device plugin remains registered')
assert.ok(main.includes('registerPlugin(NovaSchedulerPlugin.class)'), 'scheduler plugin remains registered')
assert.ok(main.includes('registerPlugin(NovaInferencePlugin.class)'), 'native llama.cpp inference plugin is registered')
assert.ok(gradle.includes('externalNativeBuild') && gradle.includes('CMakeLists.txt') && gradle.includes("abiFilters 'arm64-v8a'"), 'Android builds the ARM64 llama.cpp JNI runtime')
assert.ok(workflow.includes('ndk;28.2.13676358') && workflow.includes('cmake;3.31.6'), 'Android workflow installs the pinned NDK and CMake toolchains')
for (const retired of ['chatMode', 'nativeInferenceStatus', 'Phone model library', 'Generate locally', 'nova-chat-mode']) {
  assert.ok(!app.includes(retired), 'App.tsx no longer contains ' + retired)
}

const capacitorConfig = JSON.parse(await read('../capacitor.config.json'));
assert.equal(capacitorConfig.plugins?.CapacitorHttp?.enabled, true, 'native HTTP fetch patch is enabled to bypass WebView CORS for provider APIs');

console.log('NOVA phone-only Android bridge retirement tests passed.')


const apiSource = await read('../src/services/api.ts');
const localApiSource = await read('../src/core/localApi.ts');
assert.ok(!apiSource.includes('VITE_API_BASE_URL') && !apiSource.includes('nova-api-base-url'), 'phone-only API has no remote server configuration');
assert.ok(apiSource.includes("endpoint.split('?')[0] === '/api/tts'") && apiSource.includes("headers.set('x-nova-token', token)"), 'the paired server token is used only for the explicit Fish Audio TTS route');
assert.ok(apiSource.indexOf("headers.set('x-nova-token', token)") > apiSource.indexOf("endpoint.split('?')[0] === '/api/tts'"), 'server token assignment stays inside the TTS-only route');
assert.ok(localApiSource.includes('FEATURE_NOT_AVAILABLE_IN_PHONE_BUILD'), 'unsupported routes return a stable 501 contract');
assert.ok(!localApiSource.includes('falls through to the configured NOVA server'), 'local API docs match phone-only behavior');
assert.ok(!app.includes('/api/google/') && !app.includes('/api/memory/extract'), 'UI has no unfinished server-only integrations');
assert.ok(!app.includes('nova-token') && !app.includes('memoryCloudConsent'), 'UI has no removed remote-server settings');

const inferencePlugin = await read('../android/app/src/main/java/com/nova/assistant/NovaInferencePlugin.java')
const modelPanel = await read('../src/components/LocalModelPanel.tsx')
const nativeRuntime = await read('../android/app/src/main/java/com/nova/assistant/NativeLlamaRuntime.java')
const nativeJni = await read('../android/app/src/main/cpp/nova_llama_jni.cpp')
assert.ok(nativeJni.includes('context_params.n_batch = 128') && nativeJni.includes('context_params.n_ubatch = 64'), 'phone inference uses reduced batch sizes to limit memory pressure and sustained CPU load');
assert.ok(nativeJni.includes('std::clamp(threads, 2, 4)') && nativeJni.includes('std::clamp(context_params.n_threads, 2, 3)'), 'phone inference caps CPU threads for thermal balance');
assert.ok(inferencePlugin.includes('public void downloadQwenModel') && inferencePlugin.includes('public void loadModel') && inferencePlugin.includes('public void generate'), 'native inference exposes verified model download, loading and text generation')
assert.ok(inferencePlugin.includes('Qwen auto-loaded for chat at context') && inferencePlugin.includes('failed SHA-256 verification'), 'chat automatically verifies and loads an installed Qwen model when needed');
assert.ok(inferencePlugin.includes('could not load into memory') && inferencePlugin.includes('Settings → On-device AI'), 'chat reports actionable model loading and memory diagnostics');
const inAppAgent = await read('../src/core/inAppAgent.ts')
assert.ok(inAppAgent.includes('const nativeTools = TOOLS.map') && inAppAgent.includes('description: definition.description.slice(0, 88)'), 'native agent compacts tool schemas to fit the phone context window');
assert.ok(inAppAgent.includes('const recentMessages = messages.slice(-6)') && inAppAgent.includes('[non-text attachment]'), 'native agent bounds conversation history and excludes encoded attachment payloads');
assert.ok(inAppAgent.includes('NativeInference.generate({ prompt, maxTokens: 256 })'), 'local agent uses a bounded response token budget for shorter generation work');
assert.ok(inAppAgent.includes("registerPlugin<NativeInferenceBridge>('NovaInference')"), 'Android agent registers the native Qwen inference bridge')
assert.ok(inAppAgent.includes('callNativeLocalModel(messages, signal, onDelta)'), 'Android agent requests run through native on-device inference')
assert.ok(inAppAgent.includes('JSON.stringify(nativeTools)') && inAppAgent.includes('parseNativeAgentOutput'), 'native Qwen receives the compact registered tool catalog and returns parsed tool calls')
assert.ok(inAppAgent.includes("].join('\\n')"), 'native agent prompt uses real newline separators between instructions and conversation');
assert.ok(inAppAgent.includes("Capacitor.getPlatform() === 'android'") && inAppAgent.includes('if (!vision) return callNativeLocalModel(messages, signal, onDelta)') && inAppAgent.includes('NativeInference.generateImage'), 'native text-agent routing is Android-only and vision requests use the native vision path')
assert.ok(inAppAgent.includes('Qwen 3.5 4B · on-device llama.cpp'), 'native agent reports its actual local runtime')
assert.ok(inAppAgent.includes('validateNativeToolArguments') && inAppAgent.includes('schema.required'), 'native tool arguments are checked against each registered tool schema')
assert.ok(inAppAgent.includes('Object.keys(args).some') && inAppAgent.includes('Number.isFinite(item)'), 'native tool arguments reject unknown fields and non-finite numbers')

assert.ok(inAppAgent.includes('NativeInference.generateImage') && inAppAgent.includes('Qwen 3.5 4B · on-device llama.cpp vision'), 'Android image requests use the native Qwen vision projector instead of a local HTTP server');
assert.ok(inferencePlugin.includes('actualBytes == 2783446880L') || inferencePlugin.includes('complete = readable && actualBytes == 2783446880L') && inferencePlugin.includes('expectedSizeBytes'), 'model status reports the verified Qwen byte size and expected size separately');
assert.ok(inferencePlugin.includes('connection.setRequestProperty("Range", "bytes=" + offset + "-")'), 'interrupted Qwen downloads resume using HTTP Range');
assert.ok(inferencePlugin.includes('connection.getHeaderField("Content-Range")'), 'partial responses validate the server Content-Range header');
assert.ok(inferencePlugin.includes('rangeStart != offset') && inferencePlugin.includes('rangeTotal != expectedBytes'), 'partial responses must match the exact resume offset and model size');
assert.ok(inferencePlugin.includes('Pattern.compile("^bytes (\\\\d+)-(\\\\d+)/(\\\\d+)$"') , 'vision resume Content-Range parser accepts numeric byte ranges');
assert.ok(inferencePlugin.includes('boolean appendToPartial = offset > 0') && inferencePlugin.includes('new FileOutputStream(temporary, appendToPartial)'), 'resumed model segments append only when the server honors the requested byte range');
assert.ok(inferencePlugin.includes('response == HttpURLConnection.HTTP_OK') && inferencePlugin.includes('appendToPartial = false'), 'a server that ignores Range restarts the model download instead of corrupting the partial file');
assert.ok(inferencePlugin.includes('Download paused at ') && inferencePlugin.includes('Preserve incomplete data'), 'incomplete model downloads remain available for a later resume attempt');
assert.ok(inferencePlugin.includes('sha256(temporary)'), 'resumed model is fully SHA-256 verified before finalization');

assert.ok(nativeRuntime.includes('System.loadLibrary("nova_llama_jni")'), 'Java loads the JNI runtime')
assert.ok(nativeRuntime.includes('VISION_LOADED') && nativeRuntime.includes('visionAvailable()'), 'vision is reported only after the projector initializes successfully')
assert.ok(nativeJni.includes('llama_model_load_from_file') && nativeJni.includes('llama_chat_apply_template'), 'JNI loads GGUF and applies its embedded chat template')
assert.ok(nativeJni.includes('const bool reuse_model = g_model && g_model_path == model_path'), 'context fallback reuses already loaded weights for the same model path');
assert.ok(nativeJni.includes('Preserve g_model so the next smaller-context attempt does not reload'), 'failed context allocation preserves model weights for the next fallback attempt');
assert.ok(nativeJni.includes('if (g_mtmd) { mtmd_free(g_mtmd); g_mtmd = nullptr; }') && nativeJni.includes('if (g_context) { llama_free(g_context); g_context = nullptr; }'), 'same-model retries release only context and projector state before retrying');
assert.ok(nativeJni.includes('mtmd_init_from_file') && nativeJni.includes('mtmd_helper_eval_chunks') && nativeJni.includes('nativeGenerateImage'), 'JNI initializes the vision projector and evaluates image input')
assert.ok(nativeJni.includes('llama_chat_apply_template(chat_template, &user_message'), 'image prompts use the model chat template before multimodal tokenization')
assert.ok(inferencePlugin.includes('downloadQwenVisionProjector') && inferencePlugin.includes('d293cd66fd524937c9bd5f37e802d5cdab553eae3d53979a1c02eb6d9e81b6ea'), 'vision projector download is size and SHA-256 verified');
assert.ok(inferencePlugin.includes('connection.setRequestProperty("Range", "bytes=" + offset + "-")'), 'interrupted vision projector downloads resume with HTTP Range');
assert.ok(inferencePlugin.includes('connection.getHeaderField("Content-Range")'), 'vision resume validates the server Content-Range header');
assert.ok(inferencePlugin.includes('rangeStart != offset') && inferencePlugin.includes('rangeTotal != expectedBytes'), 'vision resume rejects mismatched byte ranges');
assert.ok(inferencePlugin.includes('new FileOutputStream(temporary, append)'), 'vision resume appends only a validated range segment');
assert.ok(inferencePlugin.includes('Vision download paused at ') && inferencePlugin.includes('Keep incomplete bytes'), 'interrupted vision downloads preserve partial data for resume');
assert.ok(inferencePlugin.includes('temporary.isFile() && temporary.length() == expectedBytes'), 'complete partial vision downloads are recovered and verified before finalization');
assert.ok(inferencePlugin.includes('partialPresent') && inferencePlugin.includes('partialBytes'), 'vision model status exposes saved partial-download bytes');
assert.ok(modelPanel.includes('Resume Qwen vision download') && modelPanel.includes('visionModel.partialBytes'), 'vision model UI offers resume and shows saved progress');

assert.ok(!app.includes('ClaimReviewPanel') && !app.includes('ReviewedKnowledgePanel'), 'unfinished server-backed review panels are not mounted');
assert.ok(!app.includes('SecurityPanel'), 'server-only security panel is not mounted');
assert.ok(app.includes('SentinelPanel'), 'local Sentinel diagnostics panel is mounted')
assert.ok(app.includes('LocalModelPanel'), 'on-device Qwen model manager is mounted');
assert.ok(app.indexOf('<LocalModelPanel />') > app.indexOf('<VoiceStudioPanel />') && app.indexOf('<LocalModelPanel />') < app.indexOf('</section>', app.indexOf('{showSettings && (')), 'on-device model manager is grouped inside Settings instead of crowding the home dashboard');
assert.ok(app.includes("registerPlugin<NovaVisionBridge>('NovaInference')") && app.includes('NovaVision.generateImage'), 'Android chat can call the native local vision bridge')
assert.ok(app.includes('On-device image understanding') && app.includes("canvas.toDataURL('image/jpeg'"), 'image attachments are normalized and their local vision description is passed into the agent')
assert.ok(!app.includes('/api/drafts/history') && !app.includes('/api/knowledge/reviews'), 'no unfinished server-only history routes are exposed');


const fileFactory = await read('../src/core/inAppFiles.ts');
const nativeShell = await read('../src/services/nativeShell.ts');
assert.ok(fileFactory.includes('const url = await toDataUrl(blob)'), 'generated files travel as self-contained data URLs, not document-scoped blob URLs');
assert.ok(nativeShell.includes('function dataUrlToBlob'), 'native bridge decodes generated data URLs without fetch');
assert.ok(nativeShell.includes("? dataUrlToBlob(file.url)"), 'native file opening handles data URLs directly');
assert.ok(nativeShell.includes('MAX_OPEN_BYTES'), 'native file opening enforces its byte limit');


const shellPlugin = await read('../android/app/src/main/java/com/nova/assistant/NovaShellPlugin.java');
const filePaths = await read('../android/app/src/main/res/xml/file_paths.xml');
assert.ok(shellPlugin.includes('ClipData.newRawUri(safeName, uri)'), 'native file chooser carries the FileProvider URI in ClipData');
assert.ok(shellPlugin.includes('chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)'), 'URI read permission is granted on the chooser itself');
assert.ok(shellPlugin.includes('view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)'), 'URI read permission remains on the target viewer intent');
assert.ok(filePaths.includes('<cache-path name="nova_cache" path="nova-open/"'), 'FileProvider exposes only NOVA generated-file cache');


const webViewDiagnostics = await read('../android/app/src/main/java/com/nova/assistant/NovaWebViewDiagnosticsPlugin.java')
const sentinelPanel = await read('../src/components/SentinelPanel.tsx')
assert.ok(main.includes('registerPlugin(NovaWebViewDiagnosticsPlugin.class)'), 'native WebView diagnostics plugin is registered')
assert.ok(main.includes('Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q'), 'renderer monitoring is guarded to Android 10+')
assert.ok(main.includes('setWebViewRenderProcessClient'), 'renderer responsiveness is monitored without replacing WebViewClient')
assert.ok(main.includes('setMediaPlaybackRequiresUserGesture(false)'), 'NOVA audio playback is enabled for asynchronous WebView TTS playback');
assert.ok(main.includes('onRenderProcessUnresponsive') && main.includes('onRenderProcessResponsive'), 'both renderer health transitions are captured')
assert.ok(webViewDiagnostics.includes('MAX_EVENTS = 50'), 'native diagnostic history is bounded')
assert.ok(webViewDiagnostics.includes('SharedPreferences'), 'native diagnostics survive WebView reloads')
assert.ok(webViewDiagnostics.includes('timestamp.setTimeZone(TimeZone.getTimeZone("UTC"))'), 'native diagnostic timestamps are genuinely UTC')
assert.ok(webViewDiagnostics.includes('public void getEvents') && webViewDiagnostics.includes('public void clear'), 'native diagnostics can be exported and cleared')
assert.ok(sentinelPanel.includes("registerPlugin<NativeWebViewDiagnostics>('NovaWebViewDiagnostics')"), 'Sentinel reads native WebView events')
assert.ok(sentinelPanel.includes('nativeEvents = Array.isArray(result.events)'), 'Sentinel merges native and JavaScript events')
assert.ok(sentinelPanel.includes('await NativeDiagnostics.clear()'), 'Sentinel clears native diagnostic history')

assert.ok(main.includes('addWebViewListener(new WebViewListener()'), 'renderer termination is observed through Capacitor listener')
assert.ok(main.includes('onRenderProcessGone(WebView view'), 'native renderer process termination is captured')
assert.ok(main.includes('renderer process gone; reason='), 'native diagnostics record renderer crash versus system kill')
assert.ok(main.includes('return false;'), 'NOVA does not falsely claim renderer recovery')

const manifest = await read('../android/app/src/main/AndroidManifest.xml');
const messageExtras = await read('../src/components/MessageExtras.tsx');
assert.ok(shellPlugin.includes('runOnUiThread'), 'Android launches the external file handoff on the UI thread');
assert.ok(shellPlugin.includes('queryIntentActivities(view'), 'Android checks for a compatible file viewer');
assert.ok(shellPlugin.includes('Intent.ACTION_SEND'), 'Android offers a share-sheet fallback when no viewer is installed');
assert.ok(shellPlugin.includes('The file was created, but Android has no app available'), 'missing file handlers produce an actionable error');
assert.ok(manifest.includes('<action android:name="android.intent.action.VIEW" />') && manifest.includes('<data android:mimeType="*/*" />'), 'Android package visibility includes file viewers');
assert.ok(manifest.includes('<action android:name="android.intent.action.SEND" />'), 'Android package visibility includes share handlers');
assert.ok(messageExtras.includes('Preparing file for Android'), 'file card shows opening progress');
assert.ok(messageExtras.includes('Android received the file'), 'file card confirms handoff only after native bridge resolves');

const wakeWordService = await read('../android/app/src/main/java/com/nova/assistant/NovaWakeWordService.java')
const phoneServerService = await read('../android/app/src/main/java/com/nova/assistant/NovaPhoneServerService.java')
assert.ok(wakeWordService.includes('return START_NOT_STICKY'), 'wake-word listening must never be resurrected automatically after process death')
assert.ok(phoneServerService.includes('return START_NOT_STICKY'), 'phone-server mode must never be resurrected automatically after process death')
assert.ok(manifest.includes('android:name=".NovaWakeWordService"') && manifest.includes('android:stopWithTask="true"'), 'wake-word service stops when the user dismisses NOVA')
assert.ok(manifest.includes('android:name=".NovaPhoneServerService"'), 'phone-server service remains explicitly declared')
console.log('NOVA opt-in background service lifecycle checks passed.')


assert.ok(inferencePlugin.includes('filePresent') && inferencePlugin.includes('expectedSizeBytes') && inferencePlugin.includes('incomplete_or_unexpected_size'), 'Qwen status distinguishes a missing file from an incomplete or unreadable file');
assert.ok(inferencePlugin.includes('fileName + ".unverified"') && inferencePlugin.includes('Never destroy an existing model file automatically'), 'Qwen repair preserves an existing unverified model instead of deleting it');
assert.ok(modelPanel.includes('refresh(false)') && modelPanel.includes('Saved model file detected:'), 'Qwen download refresh keeps its load diagnostic visible and reports existing file size');

assert.ok(inferencePlugin.includes('installedModel.isFile()') && inferencePlugin.includes('stale WebView path'), 'Qwen loading recovers the canonical app-storage path when the UI path is stale');
assert.ok(inferencePlugin.includes('model.length() != 2783446880L'), 'Qwen loading rejects incomplete model files before native allocation');
assert.ok(modelPanel.includes('Qwen download is incomplete or unreadable') && modelPanel.includes('modelStatus.status'), 'model manager surfaces the reason a downloaded file is not loadable');
assert.ok(inferencePlugin.includes('Qwen3.5-4B-Q4_K_M.gguf') && inferencePlugin.includes('https://huggingface.co/twoody/Qwen3.5-4B-GGUF/resolve/main/'), 'AVA downloads the selected Qwen 3.5 4B model from its pinned repository');
assert.ok(inferencePlugin.includes('2783446880L') && inferencePlugin.includes('b7508d8b4a652bc020a439aafdd4ce1527d49774865ce3334a43b16dbeaa90ca'), 'Qwen 4B download validates its exact size and SHA-256');
assert.ok(inferencePlugin.includes('Qwen3.5-4B-mmproj-F16.gguf') && inferencePlugin.includes('672423488L') && inferencePlugin.includes('d293cd66fd524937c9bd5f37e802d5cdab553eae3d53979a1c02eb6d9e81b6ea'), 'Qwen 4B vision projector uses a separate filename and pinned integrity checks');
assert.ok(modelPanel.includes('Qwen 3.5 4B') && modelPanel.includes('2.78 GB') && inAppAgent.includes('Qwen 3.5 4B · on-device llama.cpp'), 'AVA UI and agent identify the 4B runtime');

