package com.mrleefy.dizzysdiner;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.ads.mobile.sdk.MobileAds;
import com.google.android.libraries.ads.mobile.sdk.common.AdRequest;
import com.google.android.libraries.ads.mobile.sdk.common.AgeRestrictedTreatment;
import com.google.android.libraries.ads.mobile.sdk.common.FullScreenContentError;
import com.google.android.libraries.ads.mobile.sdk.common.LoadAdError;
import com.google.android.libraries.ads.mobile.sdk.common.PreloadCallback;
import com.google.android.libraries.ads.mobile.sdk.common.PreloadConfiguration;
import com.google.android.libraries.ads.mobile.sdk.common.RequestConfiguration;
import com.google.android.libraries.ads.mobile.sdk.common.ResponseInfo;
import com.google.android.libraries.ads.mobile.sdk.initialization.InitializationConfig;
import com.google.android.libraries.ads.mobile.sdk.rewarded.RewardedAd;
import com.google.android.libraries.ads.mobile.sdk.rewarded.RewardedAdEventCallback;
import com.google.android.libraries.ads.mobile.sdk.rewarded.RewardedAdPreloader;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentInformation.PrivacyOptionsRequirementStatus;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Videos a player asks to watch for a reward. Rewarded ads are the only kind
 * here, and only watch() can show one. Where the law needs consent, Google's
 * form waits until the player first asks for a video, and no ad code starts
 * before their answer. An earned reward is written down here at once, and stays
 * until the game says it is saved, so a crash can't lose it. Every field is
 * touched on the main thread only.
 */
@CapacitorPlugin(name = "DinerVideos")
public final class DinerVideosPlugin extends Plugin {
    private static final String UNIT = BuildConfig.REWARDED_UNIT;
    private static final long LOAD_WAIT_MS = 10_000;
    // The ads library starts once per process, and outlives a recreated screen.
    private static boolean started;
    private static volatile boolean running;
    private static final List<Runnable> waiting = new ArrayList<>();
    private final Handler main = new Handler(Looper.getMainLooper());
    private ConsentInformation consent;
    private boolean watching;

    @Override public void load() {
        consent = UserMessagingPlatform.getConsentInformation(getContext());
    }

    private SharedPreferences rewards() {
        return getContext().getSharedPreferences("diner_video_rewards", Context.MODE_PRIVATE);
    }

    @PluginMethod public void owed(PluginCall call) {
        JSArray list = new JSArray();
        for (Map.Entry<String, ?> entry : rewards().getAll().entrySet()) {
            list.put(new JSObject().put("id", entry.getKey()).put("reward", String.valueOf(entry.getValue())));
        }
        call.resolve(new JSObject().put("rewards", list));
    }

    @PluginMethod public void settle(PluginCall call) {
        String id = call.getString("id");
        if (id != null) rewards().edit().remove(id).apply();
        call.resolve();
    }

    @PluginMethod public void prepare(PluginCall call) {
        main.post(() -> consent.requestConsentInfoUpdate(getActivity(), new ConsentRequestParameters.Builder().build(),
            () -> answer(call), offline -> answer(call)));
    }

    private void answer(PluginCall call) {
        if (consent.canRequestAds()) {
            whenLoaded(() -> report(call, available()));
        } else {
            // The offer can still be shown. Tapping it asks for consent first.
            report(call, consent.getConsentStatus() == ConsentInformation.ConsentStatus.REQUIRED);
        }
    }

    private void report(PluginCall call, boolean ready) {
        call.resolve(new JSObject().put("ready", ready).put("privacyOptions",
            consent.getPrivacyOptionsRequirementStatus() == PrivacyOptionsRequirementStatus.REQUIRED));
    }

    private static boolean available() {
        // Asking the library anything before it has started throws.
        return running && RewardedAdPreloader.isAdAvailable(UNIT);
    }

    private void whenLoaded(Runnable task) {
        start();
        if (available()) {
            task.run();
            return;
        }
        waiting.add(task);
        main.postDelayed(() -> { if (waiting.remove(task)) task.run(); }, LOAD_WAIT_MS);
    }

    private void loaded() {
        main.post(() -> {
            List<Runnable> tasks = new ArrayList<>(waiting);
            waiting.clear();
            for (Runnable task : tasks) task.run();
        });
    }

    private void start() {
        if (started) return;
        started = true;
        RequestConfiguration rules = new RequestConfiguration.Builder()
            .setAgeRestrictedTreatment(AgeRestrictedTreatment.TEEN)
            .setMaxAdContentRating(RequestConfiguration.MaxAdContentRating.MAX_AD_CONTENT_RATING_PG)
            .setCoarseLocationCollectionEnabled(false)
            .build();
        new Thread(() -> {
            MobileAds.initialize(getContext().getApplicationContext(),
                new InitializationConfig.Builder(BuildConfig.ADMOB_APP).setRequestConfiguration(rules).build(), status -> {});
            RewardedAdPreloader.start(UNIT, new PreloadConfiguration(new AdRequest.Builder(UNIT).build()),
                new PreloadCallback() {
                    @Override public void onAdPreloaded(String id, ResponseInfo info) { loaded(); }
                    @Override public void onAdFailedToPreload(String id, LoadAdError error) { loaded(); }
                    @Override public void onAdsExhausted(String id) {}
                });
            running = true;
        }).start();
    }

    @PluginMethod public void watch(PluginCall call) {
        main.post(() -> {
            if (watching) {
                call.reject("A video is already open.", "BUSY");
                return;
            }
            watching = true;
            if (consent.canRequestAds()) {
                whenLoaded(() -> show(call));
                return;
            }
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(getActivity(), problem -> {
                if (consent.canRequestAds()) whenLoaded(() -> show(call));
                else done(call, false, false);
            });
        });
    }

    private void show(PluginCall call) {
        RewardedAd ad = available() ? RewardedAdPreloader.pollAd(UNIT) : null;
        if (ad == null) {
            done(call, false, false);
            return;
        }
        String id = call.getString("id");
        String reward = call.getString("reward");
        AtomicBoolean earned = new AtomicBoolean();
        ad.setAdEventCallback(new RewardedAdEventCallback() {
            @Override public void onAdDismissedFullScreenContent() {
                // The reward can be reported a moment after the video closes.
                main.postDelayed(() -> done(call, earned.get(), true), 300);
            }
            @Override public void onAdFailedToShowFullScreenContent(FullScreenContentError error) {
                main.post(() -> done(call, false, false));
            }
        });
        ad.show(getActivity(), item -> {
            earned.set(true);
            // Commit, not apply. The app may be gone a moment later.
            if (id != null && reward != null) rewards().edit().putString(id, reward).commit();
        });
    }

    private void done(PluginCall call, boolean earned, boolean shown) {
        watching = false;
        call.resolve(new JSObject().put("earned", earned).put("shown", shown));
    }

    @PluginMethod public void showPrivacyOptions(PluginCall call) {
        main.post(() -> UserMessagingPlatform.showPrivacyOptionsForm(getActivity(), problem -> call.resolve()));
    }
}
