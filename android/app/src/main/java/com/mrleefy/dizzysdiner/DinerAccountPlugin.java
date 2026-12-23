package com.mrleefy.dizzysdiner;

import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import net.openid.appauth.AuthState;
import net.openid.appauth.AuthorizationException;
import net.openid.appauth.AuthorizationRequest;
import net.openid.appauth.AuthorizationResponse;
import net.openid.appauth.AuthorizationService;
import net.openid.appauth.AuthorizationServiceConfiguration;
import net.openid.appauth.ResponseTypeValues;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

/** AppAuth runs authorization code + PKCE in the system browser. Neither
 * access nor refresh tokens are exposed to the game or the WebView. */
@CapacitorPlugin(name = "DinerAccount")
public final class DinerAccountPlugin extends Plugin {
    private static final String ISSUER = BuildConfig.CLERK_ISSUER;
    private static final String API = "https://dizzys-diner.vercel.app/api/save";
    private static final String CLIENT = BuildConfig.CLERK_CLIENT_ID;
    private static final Uri CALLBACK = Uri.parse("com.mrleefy.dizzysdiner://auth/callback");
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final AtomicBoolean signingIn = new AtomicBoolean();
    private AuthorizationService service;
    private AccountVault vault;
    private AuthState state;
    private JSObject identity;

    @Override public void load() {
        service = new AuthorizationService(getContext());
        vault = new AccountVault(getContext());
    }

    @Override protected void handleOnDestroy() {
        service.dispose();
        io.shutdown();
    }

    private void dispatch(Runnable task) {
        // A token callback can arrive after Android has disposed this Activity.
        try { io.execute(task); }
        catch (RejectedExecutionException stopped) {
            if (!io.isShutdown()) throw stopped;
        }
    }

    private void persist(AuthState auth, JSObject user) throws Exception {
        vault.save(new JSONObject().put("auth", auth.jsonSerialize()).put("user", user).toString());
    }

    @PluginMethod public void getSession(PluginCall call) {
        io.execute(() -> {
            try {
                if (state == null) {
                    String saved = vault.read();
                    if (saved != null) {
                        JSONObject session = new JSONObject(saved);
                        AuthState restored = AuthState.jsonDeserialize(session.getJSONObject("auth"));
                        // An update can change Clerk instances. Keep the local career
                        // and require a fresh login before any new sync or refresh.
                        AuthorizationResponse last = restored.getLastAuthorizationResponse();
                        if (last == null || !CLIENT.equals(last.request.clientId) ||
                                !Uri.parse(ISSUER + "/oauth/token").equals(last.request.configuration.tokenEndpoint)) {
                            call.reject("Sign in again to reconnect your save.", "REAUTH");
                            return;
                        }
                        identity = JSObject.fromJSONObject(session.getJSONObject("user"));
                        state = restored;
                    }
                }
                call.resolve(identity != null ? identity : new JSObject());
            } catch (Exception failure) {
                call.reject("Please sign in again.", "REAUTH");
            }
        });
    }

    @PluginMethod public void signIn(PluginCall call) {
        if (!signingIn.compareAndSet(false, true)) {
            call.reject("Already signing in.", "BUSY");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                AuthorizationServiceConfiguration config = new AuthorizationServiceConfiguration(
                    Uri.parse(ISSUER + "/oauth/authorize"), Uri.parse(ISSUER + "/oauth/token"));
                AuthorizationRequest request = new AuthorizationRequest.Builder(
                    config, CLIENT, ResponseTypeValues.CODE, CALLBACK)
                    .setScopes("profile", "email", "offline_access").build();
                startActivityForResult(call, service.getAuthorizationRequestIntent(request), "authorized");
            } catch (Exception failure) {
                signingIn.set(false);
                call.reject("Open a supported browser to sign in.", "BROWSER");
            }
        });
    }

    @ActivityCallback private void authorized(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        AuthorizationResponse response = data == null ? null : AuthorizationResponse.fromIntent(data);
        if (response == null || response.authorizationCode == null || !CLIENT.equals(response.request.clientId)
                || !CALLBACK.equals(response.request.redirectUri)) {
            signingIn.set(false);
            if (call != null) {
                AuthorizationException error = data == null ? null : AuthorizationException.fromIntent(data);
                boolean canceled = error == null || error.code == AuthorizationException.GeneralErrors.USER_CANCELED_AUTH_FLOW.code;
                call.reject("Sign-in did not finish.", canceled ? "CANCELED" : "AUTH");
            }
            return;
        }
        service.performTokenRequest(response.createTokenExchangeRequest(), (tokens, problem) -> {
            if (problem != null || tokens == null || tokens.accessToken == null) {
                signingIn.set(false);
                if (call != null) call.reject("Please try signing in again.", "AUTH");
                return;
            }
            AuthState next = new AuthState(response, tokens, null);
            dispatch(() -> {
                try {
                    JSObject profile = send(tokens.accessToken, true, null);
                    if (profile.getString("id") == null) throw new IllegalStateException();
                    persist(next, profile);
                    state = next;
                    identity = profile;
                    if (call == null || PluginCall.CALLBACK_ID_DANGLING.equals(call.getCallbackId())) {
                        // The OS reclaimed the WebView during the browser round trip.
                        bridge.triggerWindowJSEvent("diner-account-restored");
                    } else {
                        call.resolve(profile);
                    }
                } catch (Exception failure) {
                    if (call != null) call.reject("Could not connect to cloud saves.", "PROFILE");
                } finally {
                    signingIn.set(false);
                }
            });
        });
    }

    @PluginMethod public void sync(PluginCall call) {
        withToken(call, access -> call.resolve(send(access, false, call.getString("write"))));
    }

    /** The server erases the player this token belongs to, whatever the page asks. */
    @PluginMethod public void deleteAccount(PluginCall call) {
        withToken(call, access -> {
            erase(access);
            vault.clear();
            state = null;
            identity = null;
            call.resolve();
        });
    }

    private interface Authorized { void run(String access) throws Exception; }

    private void withToken(PluginCall call, Authorized task) {
        io.execute(() -> {
            AuthState current = state;
            if (current == null || !identity.getString("id").equals(call.getString("id"))) {
                call.reject("Sign in to sync.", "REAUTH");
                return;
            }
            String before = current.getAccessToken();
            current.performActionWithFreshTokens(service, (access, idToken, problem) -> dispatch(() -> {
                if (current != state) {
                    call.reject("Account changed.", "CANCELED");
                    return;
                }
                if (problem != null || access == null) {
                    boolean invalid = problem != null && "invalid_grant".equals(problem.error);
                    call.reject("Could not refresh account.", invalid ? "REAUTH" : "NETWORK");
                    return;
                }
                try {
                    if (!access.equals(before)) persist(current, identity);
                    task.run(access);
                } catch (SecurityException expired) {
                    call.reject("Please sign in again.", "REAUTH");
                } catch (Exception failure) {
                    call.reject("Saved locally. Cloud sync will retry.", "NETWORK");
                }
            }));
        });
    }

    @PluginMethod public void signOut(PluginCall call) {
        io.execute(() -> {
            try {
                String refresh = state == null ? null : state.getRefreshToken();
                vault.clear();
                state = null;
                identity = null;
                call.resolve();
                if (refresh != null) revoke(refresh);
            } catch (Exception failure) {
                call.reject("Could not clear the account. Please try again.");
            }
        });
    }

    private static HttpURLConnection connect(String url) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setUseCaches(false);
        return connection;
    }

    private static JSObject send(String token, boolean profile, String write) throws Exception {
        HttpURLConnection request = connect(API + (profile ? "?profile=1" : ""));
        try {
            request.setRequestProperty("Authorization", "Bearer " + token);
            request.setRequestProperty("X-Diner-Android", "1");
            if (write != null) {
                request.setRequestMethod("PUT");
                request.setRequestProperty("Content-Type", "application/json");
                request.setDoOutput(true);
                try (OutputStream out = request.getOutputStream()) {
                    out.write(write.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = request.getResponseCode();
            if (status == 401) throw new SecurityException();
            if (status != 200) throw new IllegalStateException();
            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                    request.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
            }
            return new JSObject(body.toString());
        } finally {
            request.disconnect();
        }
    }

    private static void erase(String token) throws Exception {
        HttpURLConnection request = connect(API);
        try {
            request.setRequestMethod("DELETE");
            request.setRequestProperty("Authorization", "Bearer " + token);
            request.setRequestProperty("X-Diner-Android", "1");
            int status = request.getResponseCode();
            if (status == 401) throw new SecurityException();
            if (status != 200) throw new IllegalStateException();
        } finally {
            request.disconnect();
        }
    }

    private static void revoke(String token) {
        try {
            HttpURLConnection request = connect(ISSUER + "/oauth/token/revoke");
            try {
                request.setRequestMethod("POST");
                request.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                request.setDoOutput(true);
                try (OutputStream out = request.getOutputStream()) {
                    String body = "client_id=" + CLIENT + "&token_type_hint=refresh_token&token=" + Uri.encode(token);
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
                request.getResponseCode();
            } finally {
                request.disconnect();
            }
        } catch (Exception ignored) { /* Device sign-out also works offline. */ }
    }
}
