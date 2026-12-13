# Together

React + Vite prototype of a couples' photo album.

## Set up Supabase authentication

1. Create a Supabase project and enable the Email provider in Authentication settings.
2. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` to the project URL and `VITE_SUPABASE_ANON_KEY` to its publishable (or legacy anon) key from the project's Connect dialog. These values are public client configuration; never use a secret or service-role key in the browser.
3. Set the Supabase Authentication site URL to your app's URL. Configure any additional redirect URLs needed for your deployment. Create users through the Supabase dashboard or another trusted administrative workflow. Disable public sign-ups in Supabase Authentication settings to prevent account creation through the API.
4. Run `npm install` and `npm run dev`. Restart Vite after changing environment variables.

For Vercel, add the same environment variables in the project settings, redeploy, and set the production site URL in Supabase. Vercel detects Vite: build command `npm run build`, output directory `dist`.

**Storage limitation:** Authentication identifies the signed-in user, but albums and photos still live in IndexedDB on the browser and are not synced or shared. Local albums are accessible to anyone using this browser and origin, including another account; sign-in does not protect or isolate them. Do not use this prototype for sensitive photos. Existing browser-local data remains on the device after sign-out.

## Google Drive albums

Set `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_PROJECT_NUMBER`, `VITE_GOOGLE_API_KEY`, and `VITE_GOOGLE_FOLDER_ID` in `.env.local` and in Vercel's build environment. Enable the Drive API and Google Picker API, configure the OAuth consent screen and authorized JavaScript origins, and add both Google accounts as test users if the app is in testing mode. Restrict the browser API key to the Google Picker and Google Drive APIs, and allow both the app's HTTP referrers and https://docs.google.com/* in website restrictions (Picker runs in a Google-hosted iframe). Each person must have edit access to the shared folder and connect their own Google account, then select that exact folder in Picker.

The Drive view requests Google's restricted `drive` scope so it can show existing files and folders in the shared parent. This grants the app access to all files available to the connected account, although it operates within the configured folder. Cross-account visibility and deletion depend on each user's Drive permissions; test both accounts. Google may require verification for use beyond testing. Removing a photo moves it to Drive trash. Existing browser-local albums are separate and are not migrated automatically.

### Persistent Drive connections

Run `supabase/google-drive-connections.sql` in the Supabase SQL editor. Configure production-only server environment variables `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `DRIVE_TOKEN_ENCRYPTION_KEY` (32 random bytes encoded as base64). Never expose the service-role key, Google client secret, or encryption key with a `VITE_` prefix. Keep the encryption key stable or saved connections will become unreadable. The Google OAuth web client must allow the production origin. The endpoint is restricted to the configured production origin; review `api/drive-connection.js` before changing domains. Configure Google OAuth verification and any applicable security assessment before use.

Refresh tokens are encrypted server-side and stored in the locked-down Supabase table. Google can revoke tokens and require users to reconnect. The production app must be redeployed after server settings change.
