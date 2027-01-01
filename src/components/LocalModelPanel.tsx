import { useCallback, useEffect, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'

type ModelStatus = { available: boolean; version: string; loaded: boolean; modelPath: string; visionAvailable?: boolean }
type ModelFile = { exists: boolean; path: string; sizeBytes: number; filePresent?: boolean; readable?: boolean; expectedSizeBytes?: number; status?: string; partialPresent?: boolean; partialBytes?: number }
type DownloadResult = { path: string; sizeBytes: number; sha256Verified: boolean; alreadyDownloaded: boolean }
type DownloadProgress = { downloadedBytes: number; totalBytes: number }
type InferencePlugin = {
  status(): Promise<ModelStatus>
  getQwenModel(): Promise<ModelFile>
  getQwenVisionModel(): Promise<ModelFile>
  downloadQwenVisionProjector(): Promise<{ path: string; sizeBytes: number; sha256Verified: boolean; alreadyDownloaded: boolean }>
  deleteQwenVisionProjector(): Promise<void>
  generateImage(options: { prompt: string; imageBase64: string; maxTokens: number }): Promise<{ text: string; vision: boolean }>
  downloadQwenModel(): Promise<DownloadResult>
  loadModel(options: { path: string; contextSize: number; threads: number }): Promise<{ loaded: boolean; modelPath: string; contextSize: number; runtime: string }>
  unloadModel(): Promise<void>
  deleteQwenModel(): Promise<void>
  generate(options: { prompt: string; maxTokens: number }): Promise<{ text: string; modelPath: string }>
  addListener(eventName: 'visionDownloadProgress', listener: (progress: DownloadProgress) => void): Promise<{ remove(): Promise<void> }>
  addListener(eventName: 'modelDownloadProgress', listener: (progress: DownloadProgress) => void): Promise<{ remove(): Promise<void> }>
}
const Inference = registerPlugin<InferencePlugin>('NovaInference')

export default function LocalModelPanel() {
  const [native, setNative] = useState(Capacitor.getPlatform() === 'android')
  const [runtime, setRuntime] = useState<ModelStatus | null>(null)
  const [model, setModel] = useState<ModelFile | null>(null)
  const [visionModel, setVisionModel] = useState<ModelFile | null>(null)
  const [imageReply, setImageReply] = useState('')
  const [visionProgress, setVisionProgress] = useState<DownloadProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const [message, setMessage] = useState('Checking on-device inference…')
  const [testPrompt, setTestPrompt] = useState('Say hello in one short sentence.')
  const [testReply, setTestReply] = useState('')
  const [repairNeeded, setRepairNeeded] = useState(false)

  const refresh = useCallback(async (updateMessage = true) => {
    if (Capacitor.getPlatform() !== 'android') {
      setNative(false)
      setMessage('On-device llama.cpp is available in the Android app build.')
      return
    }
    setNative(true)
    try {
      const [runtimeStatus, modelStatus, visionStatus] = await Promise.all([Inference.status(), Inference.getQwenModel(), Inference.getQwenVisionModel()])
      setRuntime(runtimeStatus)
      setModel(modelStatus)
      setVisionModel(visionStatus)
      if (updateMessage) setMessage(!runtimeStatus.available
        ? 'The native llama.cpp library is not present in this build.'
        : modelStatus.exists
          ? (runtimeStatus.loaded ? 'Qwen is loaded and ready on this device.' : 'Qwen model file is present. Load it to start local inference.')
          : modelStatus.filePresent
            ? `Qwen download is incomplete or unreadable: ${modelStatus.status || 'size or read check failed'} (${(modelStatus.sizeBytes / 1073741824).toFixed(2)} / 2.59 GiB). Existing partial data is preserved; use Resume / repair to continue.`
            : 'Qwen model file is not present in AVA storage. Download it to begin.')
    } catch {
      setMessage('Could not read local model status.')
    }
  }, [])

  useEffect(() => {
    void refresh()
    let subscriptions: Array<{ remove(): Promise<void> }> = []
    void Promise.all([
      Inference.addListener('modelDownloadProgress', value => setProgress(value)),
      Inference.addListener('visionDownloadProgress', value => setVisionProgress(value)),
    ]).then(values => { subscriptions = values }).catch(() => {})
    return () => { subscriptions.forEach(value => void value.remove()) }
  }, [refresh])

  const download = async () => {
    const savedBytes = model?.partialPresent ? Math.max(0, Math.min(model.partialBytes || 0, 2783446880)) : 0
    setBusy(true); setProgress({ downloadedBytes: savedBytes, totalBytes: 2783446880 })
    setMessage(savedBytes > 0
      ? `Resuming Qwen 3.5 4B from ${(savedBytes / 1073741824).toFixed(2)} GiB of saved data… Keep AVA open until it finishes.`
      : model?.filePresent || repairNeeded
        ? 'Repairing the installed Qwen file using a fresh verified download… Keep AVA open until it finishes.'
        : 'Downloading Qwen 3.5 4B… Keep AVA open until it finishes.')
    try {
      const result = await Inference.downloadQwenModel()
      if (!result.sha256Verified) throw new Error('Model integrity verification did not pass.')
      setRepairNeeded(false)
      setMessage('Download complete. SHA-256 integrity verified. Loading Qwen into memory…')
      try {
        await Inference.loadModel({ path: result.path, contextSize: 2048, threads: 3 })
        setMessage('Qwen downloaded, verified, and loaded. Local inference is ready.')
      } catch (loadError) {
        const detail = loadError instanceof Error ? loadError.message : 'Unknown model loading error.'
        if (/SHA-256/i.test(detail)) setRepairNeeded(true)
        setMessage('Qwen downloaded and verified, but could not load: ' + detail + ' The model file is kept on this device; you can retry Load local model.')
      }
      await refresh(false)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Model download failed.')
      await refresh(false)
    } finally { setBusy(false); setProgress(null) }
  }

  const load = async () => {
    if (!model?.path) return
    setBusy(true); setMessage('Loading Qwen into memory. This may take a while.')
    try {
      await Inference.loadModel({ path: model.path, contextSize: 2048, threads: 3 })
      setMessage('Qwen is loaded in local memory. Native text generation is available for runtime testing.')
      await refresh()
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Model loading failed.'
      if (/SHA-256/i.test(detail)) setRepairNeeded(true)
      setMessage(detail)
    } finally { setBusy(false) }
  }

  const removeVision = async () => {
    if (!window.confirm('Delete the downloaded 642 MB Qwen vision projector? Qwen must be unloaded first.')) return
    setBusy(true)
    try { await Inference.deleteQwenVisionProjector(); setMessage('Vision projector deleted.'); await refresh() }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not delete the vision projector.') }
    finally { setBusy(false) }
  }

  const downloadVision = async () => {
    const savedBytes = visionModel?.partialPresent ? Math.max(0, Math.min(visionModel.partialBytes || 0, 672423488)) : 0
    setBusy(true); setVisionProgress({ downloadedBytes: savedBytes, totalBytes: 672423488 })
    setMessage(savedBytes > 0 ? `Resuming Qwen vision projector from ${(savedBytes / 1073741824).toFixed(2)} GiB of saved data… Keep AVA open until it finishes.` : 'Downloading Qwen vision projector (~918 MB)…')
    try { const result = await Inference.downloadQwenVisionProjector(); if (!result.sha256Verified) throw new Error('Vision projector integrity verification did not pass.'); setMessage('Vision projector downloaded and SHA-256 verified. Reload Qwen to activate image understanding.'); await refresh() }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Vision download failed.') }
    finally { setBusy(false); setVisionProgress(null) }
  }

  const askAboutImage = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) { setMessage('Choose a JPEG or PNG image under 20 MB.'); return }
    if (!visionModel?.exists) { setMessage('Download the vision projector first.'); return }
    setBusy(true); setImageReply(''); setMessage('Analyzing image locally…')
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read image.')); reader.onerror = () => reject(new Error('Could not read image.')); reader.readAsDataURL(file) })
      const result = await Inference.generateImage({ prompt: 'Describe this image. Answer the user clearly.', imageBase64: dataUrl.split(',')[1] || '', maxTokens: 256 })
      setImageReply(result.text); setMessage('Image analyzed on this phone. No cloud AI request was used.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Image understanding failed.') }
    finally { setBusy(false) }
  }

  const runTest = async () => {
    setBusy(true); setTestReply(''); setMessage('Generating locally on this phone…')
    try {
      const result = await Inference.generate({ prompt: testPrompt, maxTokens: 160 })
      setTestReply(result.text)
      setMessage('Local generation completed. No cloud AI request was used.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Local generation failed.')
    } finally { setBusy(false) }
  }

  const unload = async () => {
    setBusy(true)
    try { await Inference.unloadModel(); setMessage('Qwen unloaded; model file is kept on the device.'); await refresh() }
    catch { setMessage('Could not unload the local model.') }
    finally { setBusy(false) }
  }

  const remove = async () => {
    if (!window.confirm('Delete the downloaded 2.78 GB Qwen model from this device?')) return
    setBusy(true)
    try { await Inference.deleteQwenModel(); setMessage('Local Qwen model deleted.'); await refresh() }
    catch { setMessage('Could not delete the local model.') }
    finally { setBusy(false) }
  }

  const percent = progress && progress.totalBytes > 0 ? Math.min(100, Math.floor(progress.downloadedBytes / progress.totalBytes * 100)) : 0
  return (
    <div className="settings-token">
      <label>On-device AI · Qwen 3.5 4B</label>
      <p>Runs locally with llama.cpp. Model size: about 2.78 GB. Vision projector: about 642 MB. Phone-balanced mode uses a smaller context and limits CPU threads to reduce sustained heat. Local inference is offline.</p>
      <p role="status">{message}</p>
      {progress && <p>{percent}% · {(progress.downloadedBytes / 1073741824).toFixed(2)} / 2.59 GiB</p>}
      {progress && <progress max={progress.totalBytes} value={progress.downloadedBytes} style={{ width: '100%' }} />}
      {!native && <p>Install the AVA Android APK to manage the on-device model.</p>}
      {native && model?.filePresent && <p>Saved model file detected: {(model.sizeBytes / 1073741824).toFixed(2)} / 2.59 GiB · {model.readable ? 'readable' : 'not readable'} · status: {model.status || 'unknown'}. AVA will not label this file as missing.</p>}
      {native && !model?.filePresent && model?.partialPresent && <p>Resumable download data: {((model.partialBytes || 0) / 1073741824).toFixed(2)} GiB saved.</p>}
      {native && !model?.exists && <button type="button" disabled={busy || !runtime?.available} onClick={() => void download()}>{busy ? 'Working…' : model?.partialPresent && (model.partialBytes || 0) > 0 ? 'Resume Qwen model download' : model?.filePresent ? 'Repair Qwen model' : 'Download Qwen model (2.78 GB)'}</button>}
      {native && model?.exists && repairNeeded && !runtime?.loaded && <button type="button" disabled={busy || !runtime?.available} onClick={() => void download()}>{busy ? 'Repairing…' : 'Repair Qwen model (fresh verified download)'}</button>}
      {native && model?.exists && !runtime?.loaded && !repairNeeded && <button type="button" disabled={busy || !runtime?.available} onClick={() => void load()}>{busy ? 'Loading…' : 'Load local model'}</button>}
      {native && runtime?.loaded && <>
        <textarea aria-label="Local model test prompt" value={testPrompt} onChange={event => setTestPrompt(event.target.value)} rows={2} />
        <button type="button" disabled={busy || !testPrompt.trim()} onClick={() => void runTest()}>Test local AI</button>
        {testReply && <p className="local-model-reply">{testReply}</p>}
        <button type="button" disabled={busy} onClick={() => void unload()}>Unload model</button>
      </>}
      {visionProgress && <progress max={visionProgress.totalBytes || 1} value={visionProgress.downloadedBytes} style={{ width: '100%' }} />}
      {native && runtime?.loaded && visionModel?.exists && !runtime?.visionAvailable && <p>Vision projector installed. Unload and reload Qwen to activate image understanding.</p>}
      {native && model?.exists && !visionModel?.exists && <button type="button" disabled={busy} onClick={() => void downloadVision()}>{busy ? 'Working…' : visionModel?.partialPresent && (visionModel.partialBytes || 0) > 0 ? 'Resume Qwen vision download' : 'Add vision support (~642 MB)'}</button>}
      {native && visionModel?.exists && <button type="button" disabled={busy} onClick={() => void removeVision()}>Delete vision projector</button>}
      {native && runtime?.loaded && runtime?.visionAvailable && visionModel?.exists && <><label>Image understanding</label><input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={event => void askAboutImage(event.target.files?.[0])} />{imageReply && <p className="local-model-reply">{imageReply}</p>}</>}
      {native && model?.exists && <button type="button" disabled={busy} onClick={() => void remove()}>Delete downloaded model</button>}
      <button type="button" disabled={busy} onClick={() => void refresh()}>Refresh model status</button>
    </div>
  )
}
