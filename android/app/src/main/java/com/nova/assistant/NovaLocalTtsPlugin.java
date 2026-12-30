package com.nova.assistant;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/** Uses installed Android TTS voices only; refuses network-required voices. */
@CapacitorPlugin(name = "NovaLocalTts")
public class NovaLocalTtsPlugin extends Plugin {
    private TextToSpeech engine;
    private boolean initialized = false;
    private PluginCall pendingCall;
    private String pendingText;
    private Locale pendingLocale;
    private String activeUtteranceId;
    private final List<PluginCall> statusCalls = new ArrayList<>();

    @PluginMethod
    public synchronized void status(PluginCall call) {
        if (initialized && engine != null) {
            resolveStatus(call, hasOfflineVoice());
            return;
        }
        statusCalls.add(call);
        ensureEngine();
    }

    private void resolveStatus(PluginCall call, boolean available) {
        JSObject result = new JSObject();
        result.put("available", available);
        result.put("engine", available ? "Android TextToSpeech · offline voice installed" : "Android TextToSpeech · no offline voice installed");
        result.put("offlineOnly", true);
        call.resolve(result);
    }

    private synchronized void resolvePendingStatuses(boolean initializedSuccessfully) {
        boolean available = initializedSuccessfully && hasOfflineVoice();
        for (PluginCall call : statusCalls) resolveStatus(call, available);
        statusCalls.clear();
    }

    private boolean hasOfflineVoice() {
        if (engine == null) return false;
        Set<Voice> voices = engine.getVoices();
        if (voices == null) return false;
        for (Voice voice : voices) {
            if (voice != null && !voice.isNetworkConnectionRequired()) return true;
        }
        return false;
    }

    @PluginMethod
    public synchronized void speak(PluginCall call) {
        String text = call.getString("text", "");
        String language = call.getString("language", "en-IN");
        if (text == null || text.trim().isEmpty() || text.length() > 8000) {
            call.reject("Speech text must contain 1–8000 characters.");
            return;
        }
        if (pendingCall != null) {
            if (engine != null) engine.stop();
            pendingCall.reject("Speech replaced by a newer request.");
            pendingCall = null;
        }
        Locale locale = Locale.forLanguageTag(language == null ? "en-IN" : language);
        pendingCall = call;
        pendingText = text;
        pendingLocale = locale;
        ensureEngine();
        if (initialized && engine != null) {
            startPendingUtterance();
        }
    }

    private synchronized void startOfflineUtterance(PluginCall call, String text, Locale locale) {
        int availability = engine.isLanguageAvailable(locale);
        if (availability < TextToSpeech.LANG_AVAILABLE) {
            if (pendingCall == call) pendingCall = null;
            call.reject("No installed voice supports " + locale.toLanguageTag() + ".");
            return;
        }
        Voice selected = chooseOfflineVoice(locale);
        if (selected == null) {
            if (pendingCall == call) pendingCall = null;
            call.reject("No installed offline voice is available for " + locale.toLanguageTag() + ".");
            return;
        }
        engine.setVoice(selected);
        pendingCall = call;
        String utteranceId = UUID.randomUUID().toString();
        activeUtteranceId = utteranceId;
        engine.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { complete(id, utteranceId, null); }
            @Override public void onError(String id) { complete(id, utteranceId, "Android offline speech failed."); }
            @Override public void onError(String id, int errorCode) { complete(id, utteranceId, "Android offline speech failed (code " + errorCode + ")."); }
        });
        Bundle params = new Bundle();
        int result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
        if (result == TextToSpeech.ERROR) complete(utteranceId, utteranceId, "Android could not start offline speech.");
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        if (engine != null) engine.stop();
        activeUtteranceId = null;
        if (pendingCall != null) {
            pendingCall.reject("Speech stopped.");
            pendingCall = null;
            pendingText = null;
            pendingLocale = null;
        }
        call.resolve();
    }

    private synchronized void ensureEngine() {
        if (engine != null) return;
        engine = new TextToSpeech(getContext(), status -> {
            synchronized (NovaLocalTtsPlugin.this) {
                initialized = status == TextToSpeech.SUCCESS;
                resolvePendingStatuses(initialized);
                if (!initialized) {
                    if (pendingCall != null) pendingCall.reject("Android text-to-speech could not initialize.");
                    pendingCall = null;
                    pendingText = null;
                    pendingLocale = null;
                    return;
                }
                startPendingUtterance();
            }
        });
    }

    private synchronized void startPendingUtterance() {
        if (!initialized || engine == null || pendingCall == null || pendingText == null || pendingLocale == null) return;
        PluginCall call = pendingCall;
        String text = pendingText;
        Locale locale = pendingLocale;
        pendingText = null;
        pendingLocale = null;
        startOfflineUtterance(call, text, locale);
    }

    private Voice chooseOfflineVoice(Locale locale) {
        if (engine == null) return null;
        Set<Voice> voices = engine.getVoices();
        if (voices == null) return null;
        Voice best = null;
        for (Voice voice : voices) {
            if (voice == null || voice.isNetworkConnectionRequired()) continue;
            if (!voice.getLocale().getLanguage().equalsIgnoreCase(locale.getLanguage())) continue;
            if (best == null || voice.getQuality() > best.getQuality()) best = voice;
        }
        return best;
    }

    private synchronized void complete(String id, String expected, String error) {
        if (!expected.equals(id) || !expected.equals(activeUtteranceId) || pendingCall == null) return;
        PluginCall call = pendingCall;
        pendingCall = null;
        activeUtteranceId = null;
        if (error == null) call.resolve();
        else call.reject(error);
    }

    @Override
    protected synchronized void handleOnDestroy() {
        activeUtteranceId = null;
        pendingText = null;
        pendingLocale = null;
        if (engine != null) {
            try { engine.stop(); } catch (Exception ignored) {}
            try { engine.shutdown(); } catch (Exception ignored) {}
            engine = null;
        }
        if (pendingCall != null) {
            pendingCall.reject("NOVA closed during speech playback.");
            pendingCall = null;
        }
        super.handleOnDestroy();
    }
}
