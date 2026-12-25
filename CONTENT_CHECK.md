# FocusLock Website Content Verification (`CONTENT_CHECK.md`)

Verified directly against `C:\Users\pinku\.gemini\antigravity\scratch\FocusLock`:
- `app/src/main/AndroidManifest.xml`
- `app/build.gradle.kts`
- `CHANGES.md`
- `KNOWN_LIMITATIONS.md`
- `DESIGN_TOKENS.md`

---

## 1. Privacy & Offline Claims Verification
- **`AndroidManifest.xml` line 5–18**: Confirmed **no `android.permission.INTERNET`** is declared anywhere in the manifest.
- **`AndroidManifest.xml` line 33–36**: Confirmed `android:allowBackup="false"` with `data_extraction_rules.xml` and `backup_rules.xml` disabling cloud backup.
- **`app/build.gradle.kts` line 149–198**: Confirmed zero analytics SDKs, zero ad SDKs, and zero remote crash-reporting SDKs.
- **Result**: The claims *"no account, no ads, no internet permission, and nothing leaves your phone from the app"* are **TRUE** for the Android app. (The website's optional comment and bug-report forms are explicitly documented on `/privacy` as server-stored on Cloudflare D1.)

## 2. Permissions Disclosed on the Website
Matched 1:1 with `AndroidManifest.xml`:
1. `PACKAGE_USAGE_STATS` (Usage Access) — required to detect foreground app switches during active focus sessions, schedules, or daily limits.
2. `SYSTEM_ALERT_WINDOW` (Display over other apps) — required to show the blocking screen / multi-window cover on Android 10–16.
3. `POST_NOTIFICATIONS` (Android 13+) — required for the active foreground service timer notification and permission-revocation alerts.
4. `SCHEDULE_EXACT_ALARM` — optional/granted for exact schedule boundaries and midnight daily-limit resets.
5. `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` — optional user-initiated setup to reduce OEM background kills.
6. `ACCESS_NOTIFICATION_POLICY` — optional Do Not Disturb automation during focus sessions.
7. `BIND_ACCESSIBILITY_SERVICE` (`StrictWindowAccessibilityService`) — **opt-in, off by default**, reads only visible window package names in memory to block floating/PiP/cloned-app windows (never logged or sent).
8. Device Admin (`FocusLockDeviceAdminReceiver`) — **optional**, adds uninstall friction.

## 3. Truthful Feature List (All Verified as Implemented)
- Timed Focus, Pomodoro (work / short break / long break cycles), and Open-Ended sessions.
- App Groups, Exact Schedules, Daily Usage Limits, Whitelist Mode, and Mindful Pause (5 s breathing delay).
- Strict Mode with salted SHA-256 PIN, `BiometricPrompt`, Friction Challenges, and monotonic `SessionClockGuard`.
- Multi-window & PiP blocking (`VisibleActivityTracker` + `BlockOverlayCoverController` + optional `StrictWindowAccessibilityService`).
- 14 locally synthesized seamless-loop ambient sounds (`44.1 kHz` WAV) + multi-layer Sound Mixer + SAF custom audio import.
- 90-day local Room stats (`Focus Activity` spline/bar interactive chart, heatmaps, Top Used/Blocked apps, CSV export, local JSON backup).
- Earned relaxation time (`Break Credits`), streaks, Focus Tree, 3 Jetpack Glance widgets, Quick Settings tile, App Shortcuts.
- Dark Instrument UI (Light, Dark, AMOLED Black, Frosted, Android 12+ Dynamic Color, 7 accent palettes, High Contrast / Color-Blind Safe mode, English/Hindi/Odia).
- Local diagnostics exporter (`noBackupFilesDir/bugs/reports.jsonl`).

## 4. Honest "What It Cannot Do" (From `KNOWN_LIMITATIONS.md`)
- Cannot prevent a determined user from using **System Settings -> App info -> Force stop**, **ADB uninstall**, **deactivating Device Admin**, or **Android Safe Mode** on a non-Device-Owner stock Android device.
- Aggressive OEM battery savers (**vivo**, **Xiaomi/HyperOS**, **Samsung One UI**, **Oppo/ColorOS**) can still delay or kill background services unless Unrestricted Battery / Autostart / Recents Lock are enabled.
- ~400 ms `UsageStatsManager` polling interval means a blocked app can briefly appear for under half a second before the block overlay covers it.
- Cloned/dual apps (`user 999`) are invisible to `UsageStatsManager` unless the opt-in Strict Window Detection AccessibilityService is enabled.
- No cloud sync or multi-device account backup (100% offline by design).

## 5. Social Proof & Attribution Check
- Zero invented reviews, star ratings, testimonials, user counts, or `"as seen on"` badges.
- Includes explicit footer & disclaimer notice: **"Not affiliated with any other app."**
- Notes that **"FocusLock"** is a placeholder name pending owner trademark/name-conflict check (`PLACEHOLDERS.md`).
