package com.nova.assistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import android.os.StatFs;
import android.app.ActivityManager;
import android.content.Context;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** On-device text inference. Model weights remain in private app storage, not in the APK. */
@CapacitorPlugin(name = "NovaInference")
public class NovaInferencePlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[1024 * 1024];
        try (FileInputStream input = new FileInputStream(file)) {
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder hash = new StringBuilder();
        for (byte value : digest.digest()) hash.append(String.format(Locale.US, "%02x", value & 0xff));
        return hash.toString();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", NativeLlamaRuntime.isAvailable());
        result.put("version", NativeLlamaRuntime.version());
        result.put("loaded", !NativeLlamaRuntime.loadedPath().isEmpty());
        result.put("modelPath", NativeLlamaRuntime.loadedPath());
        result.put("visionAvailable", NativeLlamaRuntime.visionAvailable());
        call.resolve(result);
    }

    @PluginMethod
    public void downloadQwenModel(PluginCall call) {
        worker.execute(() -> {
            final String fileName = "Qwen3.5-4B-Q4_K_M.gguf";
            final long expectedBytes = 2783446880L;
            final String expectedSha256 = "b7508d8b4a652bc020a439aafdd4ce1527d49774865ce3334a43b16dbeaa90ca";
            final String modelUrl = "https://huggingface.co/twoody/Qwen3.5-4B-GGUF/resolve/main/" + fileName;
            File directory = new File(getContext().getFilesDir(), "models");
            File target = new File(directory, fileName);
            File temporary = new File(directory, fileName + ".part");
            HttpURLConnection connection = null;
            try {
                if (target.isFile() && target.length() == expectedBytes && expectedSha256.equals(sha256(target))) {
                    JSObject existing = new JSObject();
                    existing.put("path", target.getAbsolutePath());
                    existing.put("sizeBytes", target.length());
                    existing.put("sha256Verified", true);
                    existing.put("alreadyDownloaded", true);
                    call.resolve(existing);
                    return;
                }
                if (target.exists()) {
                    // Never destroy an existing model file automatically. Keep it for
                    // diagnosis and download a verified replacement into the .part file.
                    File preserved = new File(directory, fileName + ".unverified");
                    if (preserved.exists()) {
                        throw new IllegalStateException("An unverified model file and its preserved backup already exist. Existing data was kept; inspect storage before retrying.");
                    }
                    if (!target.renameTo(preserved)) {
                        throw new IllegalStateException("The existing model file failed verification and could not be preserved. It was not deleted; free storage or inspect app storage before retrying.");
                    }
                }
                if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("Could not create NOVA model storage.");

                // Recover a complete .part file left behind if the app stopped
                // after the last byte arrived but before finalization.
                if (temporary.isFile() && temporary.length() == expectedBytes) {
                    if (expectedSha256.equals(sha256(temporary))) {
                        if (!temporary.renameTo(target)) throw new IllegalStateException("The verified model could not be finalized.");
                        JSObject recovered = new JSObject();
                        recovered.put("path", target.getAbsolutePath());
                        recovered.put("sizeBytes", target.length());
                        recovered.put("sha256Verified", true);
                        recovered.put("alreadyDownloaded", false);
                        call.resolve(recovered);
                        return;
                    }
                    if (!temporary.delete()) throw new IllegalStateException("The complete partial model failed verification and could not be reset.");
                }

                long offset = temporary.isFile() ? temporary.length() : 0L;
                if (offset > expectedBytes) {
                    if (!temporary.delete()) throw new IllegalStateException("Could not reset oversized partial model.");
                    offset = 0L;
                }
                StatFs storage = new StatFs(getContext().getFilesDir().getAbsolutePath());
                long available = storage.getAvailableBytes();
                long requiredSpace = (expectedBytes - offset) + (256L * 1024L * 1024L);
                if (available < requiredSpace) {
                    call.reject("Not enough free phone storage to continue. Remaining download plus 256 MB temporary space is required.");
                    return;
                }
                URL url = new URL(modelUrl);
                connection = (HttpURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(true);
                connection.setConnectTimeout(30000);
                connection.setReadTimeout(300000);
                connection.setRequestProperty("User-Agent", "NOVA-Android/1.0");
                if (offset > 0) connection.setRequestProperty("Range", "bytes=" + offset + "-");
                connection.connect();
                int response = connection.getResponseCode();
                if (response != HttpURLConnection.HTTP_OK && response != HttpURLConnection.HTTP_PARTIAL) throw new IllegalStateException("Model download failed with HTTP " + response);
                boolean appendToPartial = offset > 0;
                if (offset > 0 && response == HttpURLConnection.HTTP_OK) {
                    // The server ignored Range. Restart from byte zero and truncate
                    // the stale partial file rather than appending a second copy.
                    offset = 0L;
                    appendToPartial = false;
                }
                if (response == HttpURLConnection.HTTP_PARTIAL) {
                    String contentRange = connection.getHeaderField("Content-Range");
                    java.util.regex.Matcher range = java.util.regex.Pattern.compile("^bytes (\\d+)-(\\d+)/(\\d+)$", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(contentRange == null ? "" : contentRange.trim());
                    if (!range.matches()) throw new IllegalStateException("The model host returned a missing or invalid Content-Range header.");
                    long rangeStart = Long.parseLong(range.group(1));
                    long rangeEnd = Long.parseLong(range.group(2));
                    long rangeTotal = Long.parseLong(range.group(3));
                    if (rangeStart != offset || rangeEnd < rangeStart || rangeEnd >= rangeTotal || rangeTotal != expectedBytes) {
                        throw new IllegalStateException("The model host returned a mismatched byte range; the partial download was preserved.");
                    }
                }
                long contentLength = connection.getContentLengthLong();
                long expectedRemaining = expectedBytes - offset;
                if (contentLength > 0 && contentLength != expectedRemaining) throw new IllegalStateException("The model host returned an unexpected download segment size.");
                long total = offset;
                byte[] buffer = new byte[1024 * 1024];
                try (FileOutputStream output = new FileOutputStream(temporary, appendToPartial); java.io.InputStream input = connection.getInputStream()) {
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        total += count;
                        if (total > expectedBytes) throw new IllegalStateException("Model download exceeded the expected size.");
                        output.write(buffer, 0, count);
                        if (total % (16L * 1024L * 1024L) < buffer.length) {
                            JSObject progress = new JSObject(); progress.put("downloadedBytes", total); progress.put("totalBytes", expectedBytes); notifyListeners("modelDownloadProgress", progress);
                        }
                    }
                    output.getFD().sync();
                }
                if (total != expectedBytes) throw new IllegalStateException("Download paused at " + total + " of " + expectedBytes + " bytes. Press resume to continue; downloaded data has been kept.");
                if (!expectedSha256.equals(sha256(temporary))) {
                    if (!temporary.delete()) throw new IllegalStateException("Downloaded model failed SHA-256 verification and its partial file could not be cleared.");
                    throw new IllegalStateException("Downloaded model failed its SHA-256 integrity check. Please download it again.");
                }
                if (target.exists() && !target.delete()) throw new IllegalStateException("Could not replace the previous model file.");
                if (!temporary.renameTo(target)) throw new IllegalStateException("Could not finalize the downloaded model.");
                JSObject result = new JSObject();
                result.put("path", target.getAbsolutePath());
                result.put("sizeBytes", target.length());
                result.put("sha256Verified", true);
                result.put("alreadyDownloaded", false);
                call.resolve(result);
            } catch (Throwable error) {
                // Preserve incomplete data so a later attempt can resume with HTTP Range.
                call.reject("Qwen model download paused or failed: " + error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @PluginMethod
    public void getQwenVisionModel(PluginCall call) {
        File directory = new File(getContext().getFilesDir(), "models");
        File projector = new File(directory, "Qwen3.5-4B-mmproj-F16.gguf");
        File partial = new File(directory, "Qwen3.5-4B-mmproj-F16.gguf.part");
        JSObject result = new JSObject();
        result.put("exists", projector.isFile() && projector.length() == 672423488L);
        result.put("path", projector.isFile() ? projector.getAbsolutePath() : "");
        result.put("sizeBytes", projector.isFile() ? projector.length() : 0L);
        result.put("partialPresent", partial.isFile());
        result.put("partialBytes", partial.isFile() ? partial.length() : 0L);
        result.put("expectedSizeBytes", 672423488L);
        call.resolve(result);
    }

    @PluginMethod
    public void downloadQwenVisionProjector(PluginCall call) {
        worker.execute(() -> {
            final long expectedBytes = 672423488L;
            final String expectedSha256 = "d293cd66fd524937c9bd5f37e802d5cdab553eae3d53979a1c02eb6d9e81b6ea";
            File directory = new File(getContext().getFilesDir(), "models");
            File target = new File(directory, "Qwen3.5-4B-mmproj-F16.gguf");
            File temporary = new File(directory, "Qwen3.5-4B-mmproj-F16.gguf.part");
            HttpURLConnection connection = null;
            try {
                if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("Could not create model storage.");
                if (target.isFile() && target.length() == expectedBytes && expectedSha256.equals(sha256(target))) {
                    JSObject existing = new JSObject(); existing.put("path", target.getAbsolutePath()); existing.put("sizeBytes", target.length()); existing.put("sha256Verified", true); existing.put("alreadyDownloaded", true); call.resolve(existing); return;
                }
                if (target.exists() && !target.delete()) throw new IllegalStateException("The previous vision projector failed verification and could not be replaced.");
                if (temporary.isFile() && temporary.length() == expectedBytes) {
                    if (expectedSha256.equals(sha256(temporary))) {
                        if (!temporary.renameTo(target)) throw new IllegalStateException("The verified vision projector could not be finalized.");
                        JSObject recovered = new JSObject(); recovered.put("path", target.getAbsolutePath()); recovered.put("sizeBytes", target.length()); recovered.put("sha256Verified", true); recovered.put("alreadyDownloaded", false); call.resolve(recovered); return;
                    }
                    if (!temporary.delete()) throw new IllegalStateException("The complete partial vision projector failed verification and could not be reset.");
                }
                long offset = temporary.isFile() ? temporary.length() : 0L;
                if (offset > expectedBytes) {
                    if (!temporary.delete()) throw new IllegalStateException("Could not reset oversized partial vision projector.");
                    offset = 0L;
                }
                StatFs storage = new StatFs(getContext().getFilesDir().getAbsolutePath());
                if (storage.getAvailableBytes() < (expectedBytes - offset) + 128L * 1024L * 1024L) {
                    throw new IllegalStateException("Not enough free phone storage to continue the vision download. Remaining data plus 128 MB temporary space is required.");
                }
                URL url = new URL("https://huggingface.co/twoody/Qwen3.5-4B-GGUF/resolve/main/mmproj-F16.gguf");
                connection = (HttpURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(true); connection.setConnectTimeout(30000); connection.setReadTimeout(300000);
                connection.setRequestProperty("User-Agent", "NOVA-Android/1.0");
                if (offset > 0) connection.setRequestProperty("Range", "bytes=" + offset + "-");
                connection.connect();
                int response = connection.getResponseCode();
                if (response != HttpURLConnection.HTTP_OK && response != HttpURLConnection.HTTP_PARTIAL) throw new IllegalStateException("Vision projector download HTTP " + response);
                boolean append = offset > 0;
                if (offset > 0 && response == HttpURLConnection.HTTP_OK) { offset = 0L; append = false; }
                if (response == HttpURLConnection.HTTP_PARTIAL) {
                    String contentRange = connection.getHeaderField("Content-Range");
                    java.util.regex.Matcher range = java.util.regex.Pattern.compile("^bytes (\\d+)-(\\d+)/(\\d+)$", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(contentRange == null ? "" : contentRange.trim());
                    if (!range.matches()) throw new IllegalStateException("The vision host returned a missing or invalid Content-Range header.");
                    long rangeStart = Long.parseLong(range.group(1));
                    long rangeEnd = Long.parseLong(range.group(2));
                    long rangeTotal = Long.parseLong(range.group(3));
                    if (rangeStart != offset || rangeEnd < rangeStart || rangeEnd >= rangeTotal || rangeTotal != expectedBytes) throw new IllegalStateException("The vision host returned a mismatched byte range; the partial download was preserved.");
                }
                long contentLength = connection.getContentLengthLong();
                long expectedRemaining = expectedBytes - offset;
                if (contentLength > 0 && contentLength != expectedRemaining) throw new IllegalStateException("The vision host returned an unexpected download segment size.");
                long total = offset;
                byte[] buffer = new byte[1024 * 1024];
                try (FileOutputStream output = new FileOutputStream(temporary, append); java.io.InputStream input = connection.getInputStream()) {
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        total += count;
                        if (total > expectedBytes) throw new IllegalStateException("Vision projector download exceeded the expected size.");
                        output.write(buffer, 0, count);
                        if (total % (16L * 1024L * 1024L) < buffer.length) {
                            JSObject progress = new JSObject(); progress.put("downloadedBytes", total); progress.put("totalBytes", expectedBytes); notifyListeners("visionDownloadProgress", progress);
                        }
                    }
                    output.getFD().sync();
                }
                if (total != expectedBytes) throw new IllegalStateException("Vision download paused at " + total + " of " + expectedBytes + " bytes. Press resume to continue; downloaded data has been kept.");
                if (!expectedSha256.equals(sha256(temporary))) {
                    if (!temporary.delete()) throw new IllegalStateException("Vision projector failed SHA-256 verification and its partial file could not be cleared.");
                    throw new IllegalStateException("Vision projector failed its SHA-256 integrity check. Please download it again.");
                }
                if (target.exists() && !target.delete()) throw new IllegalStateException("Could not replace old vision projector.");
                if (!temporary.renameTo(target)) throw new IllegalStateException("Could not finalize vision projector.");
                JSObject result = new JSObject(); result.put("path", target.getAbsolutePath()); result.put("sizeBytes", total); result.put("sha256Verified", true); result.put("alreadyDownloaded", false); call.resolve(result);
            } catch (Throwable error) {
                // Keep incomplete bytes so the next attempt can resume with HTTP Range.
                call.reject("Vision projector download paused or failed: " + error.getMessage());
            } finally { if (connection != null) connection.disconnect(); }
        });
    }

    @PluginMethod
    public void deleteQwenVisionProjector(PluginCall call) {
        worker.execute(() -> {
            NativeLlamaRuntime.unloadModel();
            File projector = new File(new File(getContext().getFilesDir(), "models"), "Qwen3.5-4B-mmproj-F16.gguf");
            if (projector.exists() && !projector.delete()) { call.reject("Could not delete the vision projector."); return; }
            call.resolve();
        });
    }

    @PluginMethod
    public void getQwenModel(PluginCall call) {
        File modelDirectory = new File(getContext().getFilesDir(), "models");
        File model = new File(modelDirectory, "Qwen3.5-4B-Q4_K_M.gguf");
        File partial = new File(modelDirectory, "Qwen3.5-4B-Q4_K_M.gguf.part");
        boolean isFile = model.isFile();
        long actualBytes = isFile ? model.length() : 0L;
        boolean readable = isFile && model.canRead();
        boolean complete = readable && actualBytes == 2783446880L;
        JSObject result = new JSObject();
        result.put("exists", complete);
        result.put("filePresent", isFile);
        result.put("readable", readable);
        result.put("path", isFile ? model.getAbsolutePath() : "");
        result.put("sizeBytes", actualBytes);
        result.put("expectedSizeBytes", 2783446880L);
        result.put("partialPresent", partial.isFile());
        result.put("partialBytes", partial.isFile() ? partial.length() : 0L);
        result.put("status", !isFile ? "missing" : !readable ? "unreadable" : actualBytes != 2783446880L ? "incomplete_or_unexpected_size" : "ready");
        call.resolve(result);
    }

    @PluginMethod
    public void deleteQwenModel(PluginCall call) {
        worker.execute(() -> {
            NativeLlamaRuntime.unloadModel();
            File model = new File(new File(getContext().getFilesDir(), "models"), "Qwen3.5-4B-Q4_K_M.gguf");
            if (model.exists() && !model.delete()) {
                call.reject("Could not delete the local Qwen model.");
                return;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void loadModel(PluginCall call) {
        String path = call.getString("path", "");
        int contextSize = call.getInt("contextSize", 4096);
        int threads = call.getInt("threads", 4);
        if (path == null || path.trim().isEmpty()) {
            call.reject("Choose a downloaded GGUF model file first.");
            return;
        }
        File model = new File(path);
        File installedModel = new File(new File(getContext().getFilesDir(), "models"), "Qwen3.5-4B-Q4_K_M.gguf");
        // A stale WebView path must not make an installed model appear missing.
        if ((!model.isFile() || !model.canRead()) && installedModel.isFile() && installedModel.canRead()) {
            model = installedModel;
        }
        if (!model.isFile() || !model.canRead()) {
            call.reject("Qwen model file is missing or unreadable. Check the model status and download it again if necessary.");
            return;
        }
        if (model.length() != 2783446880L) {
            call.reject("Qwen model file is incomplete or has an unexpected size (" + model.length() + " of 2783446880 bytes). The file was kept so the download can be resumed or repaired.");
            return;
        }
        // Capture the validated selection before entering the worker lambda.
        // The local variable above may be reassigned when recovering the installed-model path.
        final File selectedModel = model;
        worker.execute(() -> {
            try {
                final String expectedSha256 = "b7508d8b4a652bc020a439aafdd4ce1527d49774865ce3334a43b16dbeaa90ca";
                if (!expectedSha256.equals(sha256(selectedModel))) {
                    call.reject("The Qwen model file has the expected size but failed SHA-256 integrity verification. The file was kept; use Resume / repair to download a verified copy.");
                    return;
                }
                File projector = new File(new File(getContext().getFilesDir(), "models"), "Qwen3.5-4B-mmproj-F16.gguf");
                int requestedContext = Math.max(1024, Math.min(contextSize, 8192));
                int[] contextAttempts = requestedContext > 2048
                    ? new int[] { requestedContext, 2048, 1024 }
                    : requestedContext > 1024 ? new int[] { requestedContext, 1024 } : new int[] { requestedContext };
                int loadedContext = 0;
                for (int candidateContext : contextAttempts) {
                    if (NativeLlamaRuntime.loadModel(selectedModel.getAbsolutePath(), projector.isFile() ? projector.getAbsolutePath() : null, candidateContext, threads)) {
                        loadedContext = candidateContext;
                        break;
                    }
                }
                if (loadedContext == 0) {
                    ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
                    ActivityManager activityManager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                    if (activityManager != null) activityManager.getMemoryInfo(memory);
                    long availableMb = memory.availMem / (1024L * 1024L);
                    long totalMb = memory.totalMem / (1024L * 1024L);
                    String memoryDetails = totalMb > 0
                        ? " Android currently reports about " + availableMb + " MB available of " + totalMb + " MB total memory" + (memory.lowMemory ? " (low-memory state)." : ".")
                        : "";
                    call.reject("The Qwen file is present and has the expected size, but llama.cpp could not load it." + memoryDetails + " This can be caused by memory pressure or an unsupported/incompatible model build. Close other apps and retry; if it keeps failing, share this diagnostic message.");
                    return;
                }
                JSObject result = new JSObject();
                result.put("loaded", true);
                result.put("modelPath", selectedModel.getAbsolutePath());
                result.put("contextSize", loadedContext);
                result.put("runtime", "llama.cpp");
                result.put("visionAvailable", projector.isFile());
                call.resolve(result);
            } catch (Throwable error) {
                call.reject("Local model loading failed: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void generateImage(PluginCall call) {
        String prompt = call.getString("prompt", "Describe this image.");
        String base64 = call.getString("imageBase64", "");
        int maxTokens = call.getInt("maxTokens", 256);
        if (base64 == null || base64.isEmpty() || base64.length() > 28 * 1024 * 1024) { call.reject("Image data is missing or exceeds the 20 MB limit."); return; }
        worker.execute(() -> {
            try {
                byte[] image = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                if (image.length == 0 || image.length > 20 * 1024 * 1024) { call.reject("Image must be no larger than 20 MB."); return; }
                String text = NativeLlamaRuntime.generateImage(prompt, image, maxTokens);
                if (text == null || text.isEmpty()) { call.reject("The local vision model returned no text."); return; }
                JSObject result = new JSObject(); result.put("text", text); result.put("modelPath", NativeLlamaRuntime.loadedPath()); result.put("vision", true); call.resolve(result);
            } catch (Throwable error) { call.reject("Local image understanding failed: " + error.getMessage()); }
        });
    }

    @PluginMethod
    public void generate(PluginCall call) {
        String prompt = call.getString("prompt", "");
        int maxTokens = call.getInt("maxTokens", 256);
        if (prompt == null || prompt.trim().isEmpty() || prompt.length() > 100000) {
            call.reject("Prompt must contain 1–100000 characters.");
            return;
        }
        worker.execute(() -> {
            try {
                if (NativeLlamaRuntime.loadedPath().isEmpty()) {
                    File installedModel = new File(new File(getContext().getFilesDir(), "models"), "Qwen3.5-4B-Q4_K_M.gguf");
                    if (!installedModel.isFile() || !installedModel.canRead()) {
                        call.reject("Qwen is not loaded and no complete local model file was found. Open Settings → On-device AI to check the download.");
                        return;
                    }
                    if (installedModel.length() != 2783446880L) {
                        call.reject("The local Qwen file is incomplete (" + installedModel.length() + " of 2783446880 bytes). Open Settings → On-device AI and resume or repair the download.");
                        return;
                    }
                    final String expectedSha256 = "b7508d8b4a652bc020a439aafdd4ce1527d49774865ce3334a43b16dbeaa90ca";
                    if (!expectedSha256.equals(sha256(installedModel))) {
                        call.reject("The local Qwen file failed SHA-256 verification. The file was kept; use Settings → On-device AI to repair it.");
                        return;
                    }
                    File projector = new File(new File(getContext().getFilesDir(), "models"), "Qwen3.5-4B-mmproj-F16.gguf");
                    int loadedContext = 0;
                    for (int candidateContext : new int[] { 2048, 1024 }) {
                        if (NativeLlamaRuntime.loadModel(installedModel.getAbsolutePath(), projector.isFile() ? projector.getAbsolutePath() : null, candidateContext, 3)) {
                            loadedContext = candidateContext;
                            break;
                        }
                    }
                    if (loadedContext == 0) {
                        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
                        ActivityManager activityManager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                        if (activityManager != null) activityManager.getMemoryInfo(memory);
                        long availableMb = memory.availMem / (1024L * 1024L);
                        call.reject("Qwen is downloaded and verified, but could not load into memory. Android reports about " + availableMb + " MB available. Close other apps and retry from Settings → On-device AI.");
                        return;
                    }
                    android.util.Log.i("AVA", "Qwen auto-loaded for chat at context " + loadedContext);
                }
                String text = NativeLlamaRuntime.generate(prompt, maxTokens);
                if (text == null || text.isEmpty()) {
                    call.reject("The local model returned no text. Check the prompt and model context.");
                    return;
                }
                JSObject result = new JSObject();
                result.put("text", text);
                result.put("modelPath", NativeLlamaRuntime.loadedPath());
                call.resolve(result);
            } catch (Throwable error) {
                call.reject("Local inference failed: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void unloadModel(PluginCall call) {
        worker.execute(() -> {
            NativeLlamaRuntime.unloadModel();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
        NativeLlamaRuntime.unloadModel();
        super.handleOnDestroy();
    }
}
