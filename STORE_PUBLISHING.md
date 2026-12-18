# Publishing Chess King to Stores

Chess King now runs **100% offline** in the browser and mobile WebView using `chess.js` and `stockfish-19-lite-single` (WASM), with Capacitor Android and PWA support configured.

## 1. Google Play Store (Android `.aab`)

### Prerequisites on Windows
1. Install the Android CLI (or Android Studio) and SDK tools:
   ```powershell
   curl -fsSL https://dl.google.com/android/cli/latest/windows_x86_64/install.cmd -o "$env:TEMP\i.cmd"; & "$env:TEMP\i.cmd"
   android sdk install "platforms;android-37" "build-tools;37.0.0" "platform-tools"
   ```
   *(Or install Android Studio and open `frontend/android`.)*
2. Create an upload keystore (keep this file safe and backed up):
   ```powershell
   cd frontend\android
   keytool -genkeypair -v -keystore chess-king-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias chessking
   ```
3. Copy `frontend/android/keystore.properties.example` to `frontend/android/keystore.properties` and enter your keystore passwords.

### Build Signed `.aab` for Google Play Console
```powershell
cd frontend
npm run android:bundle
```
The signed Android App Bundle will be generated at:
`frontend\android\app\build\outputs\bundle\release\app-release.aab`

Upload `app-release.aab` to **Google Play Console**, complete the Data Safety / Content Rating forms, and link your hosted `privacy.html` (included at `frontend/public/privacy.html`).

---

## 2. Microsoft Store (Windows Desktop) & Web PWA

Chess King includes a web manifest (`frontend/public/manifest.webmanifest`), offline service worker (`frontend/public/sw.js`), and app icons (`frontend/public/icons/`).

1. Build the production web bundle:
   ```powershell
   cd frontend
   npm run build
   ```
2. Deploy `frontend/dist` to any static HTTPS host (e.g. Cloudflare Pages, Vercel, GitHub Pages, Netlify).
3. To package for **Microsoft Store**, enter your deployed HTTPS URL into **PWABuilder** (`https://www.pwabuilder.com/`) and download the **Windows Store (`.msix`)** package to submit in Microsoft Partner Center.
