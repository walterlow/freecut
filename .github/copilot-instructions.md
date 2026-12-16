# Project Rules: Mobile AI Video Editor (FreeCut Android Fork)

1. **Target Platform (Android APK via Capacitor):**
   - This app will be packaged into an Android APK using Capacitor (`@capacitor/core` and `@capacitor/android`) and built via GitHub Actions.
   - Never assume desktop-only browser APIs exist. If `window.showDirectoryPicker` (File System Access API) is unavailable in Android WebView, automatically fall back to **OPFS (`navigator.storage.getDirectory()`) or IndexedDB** for project storage and media assets.
   - Ensure video preview and export work smoothly on mobile devices: provide a Canvas 2D / WebCodecs fallback if WebGPU is unavailable, and default export presets to mobile-safe 720p/1080p 30fps options.

2. **Mobile-First UI:**
   - Keep the timeline, transport controls, inspector panels, and modals touch-friendly and responsive on narrow mobile screens (both portrait and landscape).

3. **Architecture & Coding Standards:**
   - Preserve existing React, TypeScript, and Zustand store patterns.
   - Store all user API keys, local server URLs, and imported presets in `localStorage` or IndexedDB—never hardcode keys.
   - Keep `npm run build` clean with zero TypeScript errors so automated APK builds succeed.
