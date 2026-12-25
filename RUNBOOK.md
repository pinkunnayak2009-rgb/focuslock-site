# Operations Runbook (`RUNBOOK.md`)

## Publish a New Signed APK Release
1. Sign the release APK in the private `FocusLock` repo using your **private release keystore** (never `debug.keystore`).
2. Run the release script from `focuslock-site`:
   ```powershell
   .\scripts\release.ps1 -ApkPath "C:\path\to\app-release-signed.apk" -Changelog @("Your release notes")
   ```
3. Push `public/release.json` and deploy (`npx wrangler deploy` or via GitHub Actions).

## Hide or Pause the Download
Set `"available": false, "comingSoon": false` in `public/release.json`, commit, and redeploy. The site immediately displays **"Download temporarily unavailable"**.

## Roll Back a Release
1. Restore the previous `public/release.json` (`git checkout HEAD~1 -- public/release.json`).
2. Commit and run `npx wrangler deploy`.

## Moderate Comments & Bug Reports
- **Web UI**: Visit `/admin` and sign in with `ADMIN_TOKEN`.
- **No-UI CLI Fallback (`wrangler d1 execute`)**:
  ```powershell
  # List pending comments
  npx wrangler d1 execute focuslock-site-db --remote --command "SELECT id, nickname, body FROM comments WHERE status='pending';"
  # Approve comment #1
  npx wrangler d1 execute focuslock-site-db --remote --command "UPDATE comments SET status='approved', updated_at=unixepoch()*1000 WHERE id=1;"
  # Close report
  npx wrangler d1 execute focuslock-site-db --remote --command "UPDATE reports SET status='closed', closed_at=unixepoch()*1000 WHERE reference_id='FL-XXXX';"
  ```
