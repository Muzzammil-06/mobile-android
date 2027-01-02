package com.muzzammil.readingjournal;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Says a word with the phone's own voice. Android web pages have no speech of their own. */
@CapacitorPlugin(name = "Voice")
public class VoicePlugin extends Plugin {

    private final Map<String, PluginCall> speaking = new ConcurrentHashMap<>();
    private TextToSpeech voice;
    private boolean ready = false;
    private PluginCall waiting; // asked for before the voice had started

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Nothing to say");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (ready) {
                say(call);
                return;
            }
            if (waiting != null) waiting.resolve();
            waiting = call;
            if (voice == null) voice = new TextToSpeech(getContext(), status -> getActivity().runOnUiThread(() -> started(status)));
        });
    }

    private void started(int status) {
        PluginCall call = waiting;
        waiting = null;
        if (status != TextToSpeech.SUCCESS) {
            voice = null; // try again on the next tap
            if (call != null) call.reject("No voice on this phone");
            return;
        }
        if (voice.setLanguage(Locale.UK) < TextToSpeech.LANG_AVAILABLE && voice.setLanguage(Locale.ENGLISH) < TextToSpeech.LANG_AVAILABLE) {
            voice.shutdown();
            voice = null;
            if (call != null) call.reject("No English voice on this phone");
            return;
        }
        voice.setSpeechRate(0.85f);
        voice.setOnUtteranceProgressListener(
            new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {}

                @Override
                public void onDone(String id) {
                    finish(id, null);
                }

                @Override
                public void onStop(String id, boolean interrupted) {
                    finish(id, null);
                }

                @Override
                public void onError(String id) {
                    finish(id, "The voice failed");
                }
            }
        );
        ready = true;
        if (call != null) say(call);
    }

    private void say(PluginCall call) {
        String id = call.getCallbackId();
        speaking.put(id, call);
        if (voice.speak(call.getString("text", ""), TextToSpeech.QUEUE_FLUSH, new Bundle(), id) != TextToSpeech.SUCCESS) finish(id, "The voice failed");
    }

    private void finish(String id, String problem) {
        PluginCall call = speaking.remove(id);
        if (call == null) return;
        if (problem == null) call.resolve();
        else call.reject(problem);
    }

    @Override
    protected void handleOnDestroy() {
        if (voice != null) voice.shutdown();
        voice = null;
        ready = false;
    }
}
