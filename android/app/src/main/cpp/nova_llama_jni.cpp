#include <jni.h>
#include <android/log.h>
#include <llama.h>
#include <mtmd.h>
#include <mtmd-helper.h>
#include <algorithm>
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>

#define NOVA_LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "NOVA-LLAMA", __VA_ARGS__)

namespace {
std::mutex g_mutex;
llama_model * g_model = nullptr;
llama_context * g_context = nullptr;
mtmd_context * g_mtmd = nullptr;
std::string g_model_path;

void release_locked() {
    if (g_mtmd) { mtmd_free(g_mtmd); g_mtmd = nullptr; }
    if (g_context) { llama_free(g_context); g_context = nullptr; }
    if (g_model) { llama_model_free(g_model); g_model = nullptr; }
    g_model_path.clear();
}
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeIsAvailable(JNIEnv *, jclass) {
    return JNI_TRUE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeVersion(JNIEnv * env, jclass) {
    return env->NewStringUTF(llama_version());
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeLoadModel(
    JNIEnv * env, jclass, jstring path, jstring mmproj_path, jint context_size, jint threads) {
    if (!path) return JNI_FALSE;
    const char * raw_path = env->GetStringUTFChars(path, nullptr);
    if (!raw_path) return JNI_FALSE;
    std::string model_path(raw_path);
    env->ReleaseStringUTFChars(path, raw_path);

    std::string projector_path;
    if (mmproj_path) {
        const char * raw_projector = env->GetStringUTFChars(mmproj_path, nullptr);
        if (raw_projector) {
            projector_path.assign(raw_projector);
            env->ReleaseStringUTFChars(mmproj_path, raw_projector);
        }
    }
    std::lock_guard<std::mutex> lock(g_mutex);
    // Context-size fallback calls this JNI method repeatedly. Keep the already
    // loaded multi-gigabyte weights when retrying the same model; only rebuild
    // the lightweight context and optional projector state.
    const bool reuse_model = g_model && g_model_path == model_path;
    if (reuse_model) {
        if (g_mtmd) { mtmd_free(g_mtmd); g_mtmd = nullptr; }
        if (g_context) { llama_free(g_context); g_context = nullptr; }
    } else {
        release_locked();
        llama_backend_init();
        llama_model_params model_params = llama_model_default_params();
        model_params.n_gpu_layers = 0;
        g_model = llama_model_load_from_file(model_path.c_str(), model_params);
        if (!g_model) {
            NOVA_LOGE("Could not load GGUF model: %s", model_path.c_str());
            return JNI_FALSE;
        }
        g_model_path = model_path;
    }

    llama_context_params context_params = llama_context_default_params();
    context_params.n_ctx = static_cast<uint32_t>(std::clamp(context_size, 1024, 8192));
    // Phone-first defaults: limit CPU contention and batch memory to reduce
    // sustained heat. Callers may request 2–4 threads, but never more than 4.
    context_params.n_batch = 128;
    context_params.n_ubatch = 64;
    context_params.n_threads = std::clamp(threads, 2, 4);
    context_params.n_threads_batch = std::clamp(context_params.n_threads, 2, 3);
    g_context = llama_init_from_model(g_model, context_params);
    if (!g_context) {
        // Preserve g_model so the next smaller-context attempt does not reload
        // the entire GGUF file and duplicate the expensive allocation work.
        return JNI_FALSE;
    }
    if (!projector_path.empty()) {
        mtmd_context_params vision_params = mtmd_context_params_default();
        vision_params.use_gpu = false;
        vision_params.n_threads = context_params.n_threads;
        vision_params.image_min_tokens = 256;
        vision_params.image_max_tokens = 1024;
        g_mtmd = mtmd_init_from_file(projector_path.c_str(), g_model, vision_params);
        if (!g_mtmd || !mtmd_support_vision(g_mtmd)) {
            NOVA_LOGE("Could not initialize vision projector: %s", projector_path.c_str());
            if (g_mtmd) { mtmd_free(g_mtmd); g_mtmd = nullptr; }
            if (g_context) { llama_free(g_context); g_context = nullptr; }
            if (g_model) { llama_model_free(g_model); g_model = nullptr; }
            g_model_path.clear();
            return JNI_FALSE;
        }
    }
    g_model_path = model_path;
    return JNI_TRUE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeGenerate(
    JNIEnv * env, jclass, jstring prompt, jint max_tokens) {
    if (!prompt) return nullptr;
    const char * raw_prompt = env->GetStringUTFChars(prompt, nullptr);
    if (!raw_prompt) return nullptr;
    std::string input(raw_prompt);
    env->ReleaseStringUTFChars(prompt, raw_prompt);

    std::lock_guard<std::mutex> lock(g_mutex);
    if (!g_model || !g_context) return env->NewStringUTF("");
    const llama_vocab * vocab = llama_model_get_vocab(g_model);
    const char * chat_template = llama_model_chat_template(g_model, nullptr);
    if (!chat_template) return env->NewStringUTF("");
    llama_chat_message message = { "user", input.c_str() };
    const int32_t prompt_capacity = static_cast<int32_t>(std::min<size_t>(input.size() * 4 + 4096, 131072));
    std::vector<char> formatted(static_cast<size_t>(prompt_capacity));
    int32_t formatted_size = llama_chat_apply_template(chat_template, &message, 1, true, formatted.data(), prompt_capacity);
    std::string templated_prompt;
    if (formatted_size >= 0 && formatted_size < prompt_capacity) {
        templated_prompt.assign(formatted.data(), static_cast<size_t>(formatted_size));
    } else {
        // Fallback for templates requiring Jinja features unavailable in the compact C helper.
        templated_prompt = "<|im_start|>user\n" + input + "<|im_end|>\n<|im_start|>assistant\n";
    }
    const int32_t required = -llama_tokenize(vocab, templated_prompt.c_str(), static_cast<int32_t>(templated_prompt.size()), nullptr, 0, true, true);
    if (required <= 0 || required > 32768) return env->NewStringUTF("");
    std::vector<llama_token> tokens(static_cast<size_t>(required));
    const int32_t token_count = llama_tokenize(vocab, templated_prompt.c_str(), static_cast<int32_t>(templated_prompt.size()), tokens.data(), required, true, true);
    if (token_count <= 0 || static_cast<uint32_t>(token_count) >= llama_n_ctx(g_context)) return env->NewStringUTF("");

    llama_memory_clear(llama_get_memory(g_context), true);
    llama_batch batch = llama_batch_get_one(tokens.data(), token_count);
    if (llama_decode(g_context, batch) != 0) return env->NewStringUTF("");

    llama_sampler_chain_params sampler_params = llama_sampler_chain_default_params();
    llama_sampler * sampler = llama_sampler_chain_init(sampler_params);
    llama_sampler_chain_add(sampler, llama_sampler_init_temp(0.6f));
    llama_sampler_chain_add(sampler, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    std::string output;
    const int limit = std::clamp(max_tokens, 1, 1024);
    char piece[256];
    for (int i = 0; i < limit; ++i) {
        const llama_token token = llama_sampler_sample(sampler, g_context, -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        const int32_t piece_size = llama_token_to_piece(vocab, token, piece, sizeof(piece), 0, true);
        if (piece_size > 0) output.append(piece, static_cast<size_t>(piece_size));
        batch = llama_batch_get_one(const_cast<llama_token *>(&token), 1);
        if (llama_decode(g_context, batch) != 0) break;
    }
    llama_sampler_free(sampler);
    return env->NewStringUTF(output.c_str());
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeGenerateImage(
    JNIEnv * env, jclass, jstring prompt, jbyteArray image_bytes, jint max_tokens) {
    if (!prompt || !image_bytes) return nullptr;
    const char * raw_prompt = env->GetStringUTFChars(prompt, nullptr);
    if (!raw_prompt) return nullptr;
    std::string input(raw_prompt);
    env->ReleaseStringUTFChars(prompt, raw_prompt);
    const jsize image_size = env->GetArrayLength(image_bytes);
    if (image_size <= 0 || image_size > 20 * 1024 * 1024) return env->NewStringUTF("Image must be no larger than 20 MB.");
    std::vector<unsigned char> image(static_cast<size_t>(image_size));
    env->GetByteArrayRegion(image_bytes, 0, image_size, reinterpret_cast<jbyte *>(image.data()));
    if (env->ExceptionCheck()) { env->ExceptionClear(); return env->NewStringUTF("Could not read image bytes."); }

    std::lock_guard<std::mutex> lock(g_mutex);
    if (!g_model || !g_context || !g_mtmd || !mtmd_support_vision(g_mtmd)) return env->NewStringUTF("Load the Qwen vision projector before sending an image.");
    mtmd_helper_init_opt opts = mtmd_helper_init_opt_default();
    mtmd_helper_bitmap_wrapper wrapper = mtmd_helper_bitmap_init_from_buf(g_mtmd, image.data(), image.size(), false, opts);
    if (!wrapper.bitmap) return env->NewStringUTF("Unsupported image. Use JPEG or PNG.");
    const std::string multimodal_prompt = input + "\n" + mtmd_default_marker() + "\n";
    llama_chat_message user_message = { "user", multimodal_prompt.c_str() };
    const char * chat_template = llama_model_chat_template(g_model, nullptr);
    if (!chat_template) {
        mtmd_bitmap_free(wrapper.bitmap);
        if (wrapper.video_ctx) mtmd_helper_video_free(wrapper.video_ctx);
        return env->NewStringUTF("The local model has no chat template for image input.");
    }
    const int32_t template_capacity = static_cast<int32_t>(std::min<size_t>(multimodal_prompt.size() * 4 + 4096, 131072));
    std::vector<char> formatted(static_cast<size_t>(template_capacity));
    int32_t formatted_size = llama_chat_apply_template(chat_template, &user_message, 1, true, formatted.data(), template_capacity);
    std::string templated_prompt;
    if (formatted_size >= 0 && formatted_size < template_capacity) {
        templated_prompt.assign(formatted.data(), static_cast<size_t>(formatted_size));
    } else {
        templated_prompt = "<|im_start|>user\n" + multimodal_prompt + "<|im_end|>\n<|im_start|>assistant\n";
    }
    mtmd_input_text text_input = { templated_prompt.c_str(), templated_prompt.size(), true, true };
    mtmd_input_chunks * chunks = mtmd_input_chunks_init();
    const mtmd_bitmap * bitmaps[] = { wrapper.bitmap };
    const int tokenized = mtmd_tokenize(g_mtmd, chunks, &text_input, bitmaps, 1);
    if (tokenized != 0) {
        mtmd_input_chunks_free(chunks); mtmd_bitmap_free(wrapper.bitmap);
        if (wrapper.video_ctx) mtmd_helper_video_free(wrapper.video_ctx);
        return env->NewStringUTF("Could not prepare the image for Qwen vision.");
    }
    llama_memory_clear(llama_get_memory(g_context), true);
    llama_pos new_pos = 0;
    const int evaluated = mtmd_helper_eval_chunks(g_mtmd, g_context, chunks, 0, 0, 256, true, &new_pos);
    mtmd_input_chunks_free(chunks);
    mtmd_bitmap_free(wrapper.bitmap);
    if (wrapper.video_ctx) mtmd_helper_video_free(wrapper.video_ctx);
    if (evaluated != 0) return env->NewStringUTF("Qwen could not encode this image. Try a smaller image.");

    const llama_vocab * vocab = llama_model_get_vocab(g_model);
    llama_sampler_chain_params params = llama_sampler_chain_default_params();
    llama_sampler * sampler = llama_sampler_chain_init(params);
    llama_sampler_chain_add(sampler, llama_sampler_init_temp(0.6f));
    llama_sampler_chain_add(sampler, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    std::string output;
    const int limit = std::clamp(max_tokens, 1, 512);
    char piece[256];
    for (int i = 0; i < limit && new_pos < static_cast<llama_pos>(llama_n_ctx(g_context)); ++i) {
        const llama_token token = llama_sampler_sample(sampler, g_context, -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        const int32_t size = llama_token_to_piece(vocab, token, piece, sizeof(piece), 0, true);
        if (size > 0) output.append(piece, static_cast<size_t>(size));
        llama_batch batch = llama_batch_get_one(const_cast<llama_token *>(&token), 1);
        if (llama_decode(g_context, batch) != 0) break;
        ++new_pos;
    }
    llama_sampler_free(sampler);
    return env->NewStringUTF(output.c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeUnloadModel(JNIEnv *, jclass) {
    std::lock_guard<std::mutex> lock(g_mutex);
    release_locked();
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_nova_assistant_NativeLlamaRuntime_nativeLoadedPath(JNIEnv * env, jclass) {
    std::lock_guard<std::mutex> lock(g_mutex);
    return env->NewStringUTF(g_model_path.c_str());
}
