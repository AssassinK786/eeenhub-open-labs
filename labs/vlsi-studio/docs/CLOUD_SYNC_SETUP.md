# VLSI Studio — Browser-Native Cloud Sync Setup (Dropbox & Google Drive)

VLSI Studio runs **100% client-side with zero backend server**. Cloud Sync connects directly from the user's browser to their own **Dropbox** (`App Folder`, OAuth2 PKCE S256) or **Google Drive** (`drive.file`, dedicated `VLSI Studio` folder). Access tokens stay strictly in browser `sessionStorage` and never pass through any third-party server.

---

## Option A — Dropbox (Recommended First · ~3 Minutes, No App Review Needed for Testing / Fast Production Approval)

1. Open [Dropbox App Console](https://www.dropbox.com/developers/apps) and click **Create app**.
2. Choose:
   - **API:** Scoped access
   - **Type of access:** **App folder** *(creates `/Apps/VLSI Studio/` — VLSI Studio cannot access any other Dropbox files)*
   - **App name:** `VLSI Studio` (or your institution name)
3. Under **Permissions**, enable:
   - `account_info.read`
   - `files.metadata.read`
   - `files.content.read`
   - `files.content.write`
   Then click **Submit**.
4. Under **Settings → OAuth 2 → Redirect URIs**, add your exact deployment URL(s):
   - Production: `https://eeenhub.com/vlsi/`
   - Local development (optional): `http://127.0.0.1:5179/`
5. Copy the **App key** (this is a public PKCE Client ID — **never** use or expose the App secret).
6. Either:
   - Paste it directly in **Projects → Cloud Sync → Dropbox → Configure…** for instant testing, or
   - Set `VITE_DROPBOX_CLIENT_ID=<your_app_key>` in `.env.production` before `npm run build` so all visitors get 1-click **Connect** automatically.

---

## Option B — Google Drive (`drive.file` Non-Sensitive Scope)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select a project.
2. Enable **Google Drive API** under **APIs & Services → Library**.
3. Configure **OAuth consent screen** (External):
   - Add scope: `https://www.googleapis.com/auth/drive.file` *(non-sensitive scope — only accesses files created by VLSI Studio inside a `VLSI Studio` folder; does **not** require a paid CASA security audit)* plus `openid` and `email`.
4. Under **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - **Application type:** Web application
   - **Authorized JavaScript origins:** `https://eeenhub.com` (and optionally `http://127.0.0.1:5179`)
   - **Authorized redirect URIs:** `https://eeenhub.com/vlsi/` (and optionally `http://127.0.0.1:5179/`)
5. Copy the **Client ID** (`...apps.googleusercontent.com`) and set `VITE_GOOGLE_CLIENT_ID=<your_client_id>` in `.env.production` (or paste in **Projects → Cloud Sync → Google Drive → Configure…**).
6. Before opening Google Drive sign-in to the general public, submit the consent screen for Google's standard one-time OAuth verification (with a link to your domain's privacy policy) so users do not see an unverified-app warning.
