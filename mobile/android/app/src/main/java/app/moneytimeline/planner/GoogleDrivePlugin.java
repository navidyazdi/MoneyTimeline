package app.moneytimeline.planner;

import android.accounts.Account;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;
import java.util.List;

/**
 * Google Drive backup: signs in with the Google account on the phone and hands the page a short-lived access token
 * for Drive's hidden app folder (scope drive.appdata). The page does the Drive calls itself (src/cloud.js, appdata).
 *
 * There is no client ID in the code: Google recognises the app by its package name and the SHA-1 of the key it is
 * signed with, registered as an Android OAuth client in the owner's Google Cloud project (docs/google-drive-backup.md).
 *
 * From the page: Capacitor.Plugins.GoogleDrive
 *   authorize({ interactive, email }) -> { accessToken, scopes }   interactive: may show Google's screens
 *   clearToken({ token })                                          forget a token Drive refused, so the next is fresh
 *   signOut({ email, token })        -> { revoked }                removes the app's access to the account
 *   available()                      -> { playServices }
 *   addListener('appState', fn)      fn({ active }) when the app comes to the front or goes to the background,
 *                                    so the page can back up when you open or leave the app
 * Errors carry a code: NO_PLAY_SERVICES, NEEDS_SIGN_IN, CANCELED, OFFLINE, NOT_CONFIGURED, NO_ACCESS, FAILED.
 */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {

    static final String DRIVE_APPDATA = "https://www.googleapis.com/auth/drive.appdata";
    private static final List<Scope> SCOPES = Collections.singletonList(new Scope(DRIVE_APPDATA));

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private String pendingCallId;

    @Override
    public void load() {
        // Google's own screens (choose an account, allow access) come back here
        consent = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    @Override
    protected void handleOnResume() {
        appState(true);
    }

    @Override
    protected void handleOnPause() {
        appState(false);
    }

    private void appState(boolean active) {
        JSObject state = new JSObject();
        state.put("active", active);
        notifyListeners("appState", state);
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(getActivity());
    }

    private boolean playServicesMissing(PluginCall call) {
        int status = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext());
        if (status == ConnectionResult.SUCCESS) return false;
        call.reject("Google Play services is missing or out of date on this phone.", "NO_PLAY_SERVICES");
        return true;
    }

    @PluginMethod
    public void available(PluginCall call) {
        int status = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext());
        JSObject ret = new JSObject();
        ret.put("playServices", status == ConnectionResult.SUCCESS);
        call.resolve(ret);
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        if (playServicesMissing(call)) return;
        final boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        AuthorizationRequest.Builder request = AuthorizationRequest.builder().setRequestedScopes(SCOPES);
        String email = call.getString("email", "");
        // without the user's screen: ask for the account signed in before; with it, Google lets them choose
        if (!interactive && email != null && !email.isEmpty()) request.setAccount(new Account(email, "com.google"));
        client()
            .authorize(request.build())
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    done(call, result);
                    return;
                }
                if (!interactive) {
                    call.reject("Sign in with Google again.", "NEEDS_SIGN_IN");
                    return;
                }
                PendingIntent intent = result.getPendingIntent();
                if (intent == null) {
                    call.reject("Google sign-in couldn't start.", "FAILED");
                    return;
                }
                bridge.saveCall(call);
                pendingCallId = call.getCallbackId();
                try {
                    consent.launch(new IntentSenderRequest.Builder(intent.getIntentSender()).build());
                } catch (Exception e) {
                    pendingCallId = null;
                    bridge.releaseCall(call);
                    call.reject("Google sign-in couldn't start.", "FAILED", e);
                }
            })
            .addOnFailureListener(e -> fail(call, e));
    }

    private void onConsent(ActivityResult result) {
        PluginCall call = pendingCallId == null ? null : bridge.getSavedCall(pendingCallId);
        pendingCallId = null;
        if (call == null) return;
        bridge.releaseCall(call);
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("Sign-in was cancelled.", "CANCELED");
            return;
        }
        try {
            done(call, client().getAuthorizationResultFromIntent(data));
        } catch (ApiException e) {
            fail(call, e);
        }
    }

    private void done(PluginCall call, AuthorizationResult result) {
        String token = result.getAccessToken();
        List<String> granted = result.getGrantedScopes();
        if (token == null || token.isEmpty() || (granted != null && !granted.contains(DRIVE_APPDATA))) {
            // the box for Google Drive was left unticked on Google's screen
            call.reject("Money Timeline didn't get access to Google Drive. Sign in again and allow it.", "NO_ACCESS");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", token);
        ret.put("scopes", granted == null ? "" : android.text.TextUtils.join(" ", granted));
        call.resolve(ret);
    }

    private void fail(PluginCall call, Exception e) {
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            if (code == CommonStatusCodes.NETWORK_ERROR) {
                call.reject("No internet connection.", "OFFLINE", e);
                return;
            }
            if (code == CommonStatusCodes.CANCELED) {
                call.reject("Sign-in was cancelled.", "CANCELED", e);
                return;
            }
            if (code == CommonStatusCodes.SIGN_IN_REQUIRED) {
                call.reject("Sign in with Google again.", "NEEDS_SIGN_IN", e);
                return;
            }
            if (code == CommonStatusCodes.DEVELOPER_ERROR) {
                call.reject("Google doesn't recognise this copy of the app yet (its signing key isn't registered).", "NOT_CONFIGURED", e);
                return;
            }
        }
        String msg = e.getMessage();
        call.reject(msg == null || msg.isEmpty() ? "Google sign-in failed." : msg, "FAILED", e);
    }

    @PluginMethod
    public void clearToken(PluginCall call) {
        String token = call.getString("token", "");
        if (token == null || token.isEmpty()) {
            call.resolve();
            return;
        }
        client()
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnCompleteListener(task -> call.resolve());
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        String token = call.getString("token", "");
        String email = call.getString("email", "");
        if (token != null && !token.isEmpty()) client().clearToken(ClearTokenRequest.builder().setToken(token).build());
        if (email == null || email.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("revoked", false);
            call.resolve(ret);
            return;
        }
        RevokeAccessRequest request = RevokeAccessRequest.builder().setAccount(new Account(email, "com.google")).setScopes(SCOPES).build();
        client()
            .revokeAccess(request)
            .addOnCompleteListener(task -> {
                JSObject ret = new JSObject();
                ret.put("revoked", task.isSuccessful());
                call.resolve(ret);
            });
    }
}
