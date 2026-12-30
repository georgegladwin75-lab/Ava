package com.nova.assistant;

/** Thin JNI facade for the bundled llama.cpp CPU runtime. */
final class NativeLlamaRuntime {
    private static final boolean LOADED;
    private static volatile boolean VISION_LOADED = false;
    static {
        boolean loaded;
        try {
            System.loadLibrary("nova_llama_jni");
            loaded = true;
        } catch (UnsatisfiedLinkError error) {
            loaded = false;
        }
        LOADED = loaded;
    }

    private NativeLlamaRuntime() {}

    static boolean isAvailable() { return LOADED && nativeIsAvailable(); }
    static String version() { return isAvailable() ? nativeVersion() : ""; }
    static boolean loadModel(String path, String mmprojPath, int contextSize, int threads) {
        boolean loaded = isAvailable() && nativeLoadModel(path, mmprojPath, contextSize, threads);
        VISION_LOADED = loaded && mmprojPath != null && !mmprojPath.isEmpty();
        return loaded;
    }
    static boolean visionAvailable() { return VISION_LOADED; }
    static String generateImage(String prompt, byte[] image, int maxTokens) {
        if (!isAvailable()) throw new IllegalStateException("The bundled llama.cpp runtime is unavailable.");
        return nativeGenerateImage(prompt, image, maxTokens);
    }
    static String generate(String prompt, int maxTokens) {
        if (!isAvailable()) throw new IllegalStateException("The bundled llama.cpp runtime is unavailable.");
        return nativeGenerate(prompt, maxTokens);
    }
    static void unloadModel() { if (isAvailable()) nativeUnloadModel(); VISION_LOADED = false; }
    static String loadedPath() { return isAvailable() ? nativeLoadedPath() : ""; }

    private static native boolean nativeIsAvailable();
    private static native String nativeVersion();
    private static native boolean nativeLoadModel(String path, String mmprojPath, int contextSize, int threads);
    private static native String nativeGenerate(String prompt, int maxTokens);
    private static native String nativeGenerateImage(String prompt, byte[] image, int maxTokens);
    private static native void nativeUnloadModel();
    private static native String nativeLoadedPath();
}
