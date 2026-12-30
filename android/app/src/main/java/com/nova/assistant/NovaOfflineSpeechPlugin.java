package com.nova.assistant;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Locale;

/** Explicit on-device speech recognition. Never silently falls back to a cloud recognizer. */
@CapacitorPlugin(name = "NovaOfflineSpeech", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class NovaOfflineSpeechPlugin extends Plugin {
    private SpeechRecognizer recognizer;
    private PluginCall activeCall;

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        boolean supported = Build.VERSION.SDK_INT >= 31
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        result.put("supported", supported);
        result.put("apiLevel", Build.VERSION.SDK_INT);
        result.put("engine", supported ? "Android on-device SpeechRecognizer" : "unavailable");
        call.resolve(result);
    }

    @PluginMethod
    public synchronized void listen(PluginCall call) {
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) {
            call.reject("On-device speech recognition is not available on this Android device.", "OFFLINE_ASR_UNAVAILABLE");
            return;
        }
        if (activeCall != null) {
            call.reject("NOVA is already listening.");
            return;
        }
        String language = call.getString("language", "en-IN");
        if (language == null || !language.matches("^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$")) {
            call.reject("Invalid recognition language.");
            return;
        }
        if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "permissionCallback");
            return;
        }
        beginListening(call, language);
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
            call.reject("Microphone permission is required.");
            return;
        }
        beginListening(call, call.getString("language", "en-IN"));
    }

    private synchronized void beginListening(PluginCall call, String language) {
        try {
            activeCall = call;
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(android.os.Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(android.os.Bundle partialResults) {}
                @Override public void onEvent(int eventType, android.os.Bundle params) {}
                @Override public void onError(int error) {
                    finishWithError("On-device speech recognition failed (code " + error + ").");
                }
                @Override public void onResults(android.os.Bundle results) {
                    ArrayList<String> matches = results == null ? null
                        : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String transcript = matches == null || matches.isEmpty() ? "" : matches.get(0).trim();
                    if (transcript.isEmpty()) finishWithError("No speech was recognised.");
                    else {
                        JSObject response = new JSObject();
                        response.put("text", transcript);
                        response.put("engine", "android-on-device");
                        finishSuccessfully(response);
                    }
                }
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            recognizer.startListening(intent);
        } catch (Exception error) {
            finishWithError("Could not start on-device speech recognition.");
        }
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        releaseRecognizer();
        if (activeCall != null) {
            activeCall.reject("Speech recognition stopped.");
            activeCall = null;
        }
        call.resolve();
    }

    private synchronized void finishSuccessfully(JSObject result) {
        PluginCall call = activeCall;
        activeCall = null;
        releaseRecognizer();
        if (call != null) call.resolve(result);
    }

    private synchronized void finishWithError(String message) {
        PluginCall call = activeCall;
        activeCall = null;
        releaseRecognizer();
        if (call != null) call.reject(message);
    }

    private void releaseRecognizer() {
        if (recognizer != null) {
            try { recognizer.cancel(); } catch (Exception ignored) {}
            try { recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
    }

    @Override
    protected synchronized void handleOnDestroy() {
        if (activeCall != null) {
            activeCall.reject("NOVA closed during speech recognition.");
            activeCall = null;
        }
        releaseRecognizer();
        super.handleOnDestroy();
    }
}
