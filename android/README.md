# Pulse Chat Android wrapper

This is a small Android WebView shell around the deployed Pulse Chat web app.
The APK build requires an HTTPS web app URL supplied at workflow dispatch time;
it is intentionally not hard-coded to an assumed Vercel deployment.

The wrapper enables JavaScript and DOM storage, supports the browser file chooser,
and grants audio capture only to the configured app origin after Android microphone
permission is approved. It does not bundle the web app assets, so first launch and
cloud features require network access.

Run **Android APK** from GitHub Actions and provide the Vercel URL. The workflow
always uploads a debug APK. A signed release APK is produced only when all four
Android signing secrets are configured:
- `PULSE_CHAT_KEYSTORE_BASE64`
- `PULSE_CHAT_KEYSTORE_PASSWORD`
- `PULSE_CHAT_KEY_ALIAS`
- `PULSE_CHAT_KEY_PASSWORD`

The signing keystore must be a private GitHub Actions secret. Never commit it.
