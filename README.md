# FinPlan

FinPlan is a private, offline-first personal finance tracker for iPhone. It is a static web app (PWA) that you host on GitHub Pages and install to your Home Screen. All data stays in the app's storage on your iPhone. There is no server, no account, no analytics and no tracking.

The public repository holds code only. It never contains your data, backups, passwords or secrets. Do not commit backup files (`.json`, `.finplan`, `.csv`) to it.

## Contents

1. Deploy to GitHub Pages
2. Install on iPhone
3. First run
4. Your backup routine
5. Import and Export guide
6. Privacy statement
7. Updating the app
8. Diagnostics and acceptance checklist
9. Vendored files (Tesseract OCR)
10. Decisions and assumptions
11. Project layout

## 1. Deploy to GitHub Pages

1. Create a GitHub repository (public or private with Pages enabled) and upload every file in this folder, keeping the folder structure.
2. In the repository, open Settings, then Pages. Under "Build and deployment", choose "Deploy from a branch", pick your main branch and the `/ (root)` folder, then Save.
3. After a minute the site is live at `https://<your-user>.github.io/<repo>/`. All paths in the app are relative, so it works from a sub-folder.

No build step is needed. To test on a computer, serve the folder over HTTP, for example `python3 -m http.server 8080`, and open `http://localhost:8080/`. Opening `index.html` directly from disk will not work because ES modules and the service worker need HTTP.

## 2. Install on iPhone

FinPlan needs iOS 16.4 or later and must be installed to the Home Screen. Safari tabs and Home Screen apps keep separate storage, so FinPlan refuses to store data in a normal Safari tab and shows an install guide instead.

1. Open the site in Safari (not another browser).
2. Tap the Share button, then "Add to Home Screen", then Add.
3. Open FinPlan from the Home Screen icon. It opens full screen.

Do not use iOS Shortcuts or links to open FinPlan. They open Safari, which cannot see the installed app's data.

## 3. First run

Onboarding takes about a minute:

1. Choose your wallets from templates (Cash, GCash, Maya, bank accounts, credit cards, Investments) and enter starting balances. You can skip balances and add them later.
2. Set your payday and salary, or skip.
3. Review the default categories and budgets.
4. Optionally load demo data to explore. Demo data is a separate profile and can be deleted.

Then use the Quick Entry bar above the tab bar. Examples:

- `jollibee 180` (expense, category from keywords, today)
- `grab 230 yesterday gcash` (expense, date and wallet)
- `salary 25k bdo` (income)
- `transfer 2000 bdo to gcash`
- `save 1500 emergency fund` (goal contribution)
- `juan owes me 500` and `paid juan 200` (debts)
- `phone 12000 6 months` (installment)
- `netflix 549 monthly` (offers to make it recurring)

Every save shows a toast with Undo.

### Adjusting a payday

Your salary is a recurring income with a usual amount. When one payday is different, adjust only that payday:

- On Home, tap "Adjust this payday" in the summary card, or tap Adjust next to the salary in Coming up.
- Or open Plan, Recurring, tap your salary, and pick any of the next four paydays under "Upcoming paydays".

The adjust sheet works from a daily rate (estimated as usual pay x pays per year / 261 working days; you can change it) and lets you add:

- days absent (minus 1 daily rate per day, half days allowed)
- regular holidays worked (double pay, plus 1 daily rate per day)
- special non-working holidays worked (plus 30% of a daily rate per day)
- any other addition (bonus, overtime) or deduction (loan, cash advance)

The new amount shows on Home, in the forecast and in "Coming up", and is what gets recorded when the payday is confirmed or posted. If a payday comes to zero, confirming it records nothing. "Use the usual amount" removes the adjustment.

### Insights

Budget, Insights shows a week or a month (use the arrows to go back):

- Summary: spent, daily average, income, net, biggest day, and either the pace for the current month or no-spend days for past ones
- Where it went: a pie chart you can switch to bars (bars show last period in grey), with a tappable list that opens those entries in History
- Day by day: spending per day with your average marked
- Compared with last week or month, by category
- Your spending week: average spent on each weekday
- Top 5 names, net worth trend and tips

History has Day, Week and Month. The calendar button next to Filters picks any date range.

### Theme

FinPlan uses a dark blue theme by default. Settings, Appearance and preferences offers Dark blue, Light, or Automatic (follows the iPhone).

## 4. Your backup routine

FinPlan backs up automatically inside the app:

- on the first open of each day
- after every 25 new or edited transactions
- before every import, restore, bulk delete and app update

It keeps 30 daily backups, one per month for 24 months, and "before" backups for 30 days. Manage them in Settings, Backup & Restore.

These automatic backups live in the same storage as your data. If iOS clears the app's storage, or you delete the app, they are gone too. So once a week:

1. Open Settings, Import & Export (FinPlan reminds you on Home when a week has passed).
2. Tap "Full backup (.json, not encrypted)" or "Encrypted full backup (.finplan)", then Save file.
3. Choose "Save to Files" and keep it in iCloud Drive or On My iPhone.

Also tap "Request persistent storage" in Backup & Restore. iOS may or may not grant it. It lowers the chance that iOS clears the data when the phone runs low on space.

## 5. Import and Export guide

### Export

- Full backup (.json): every record in the current profile, with a SHA-256 checksum. Not encrypted, so treat the file like a bank statement.
- Encrypted full backup (.finplan): the same data, encrypted with a password you choose (AES-256-GCM, key from PBKDF2-SHA256 with 600,000 iterations). FinPlan never stores the password. If you forget it, the file cannot be opened.
- Transactions CSV: a date range, UTF-8 with BOM, opens in Excel, Numbers and Google Sheets. Cells that start with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'` so spreadsheets show them as text.
- Other tables as CSV: wallets, categories, goals, debts, recurring, installments, holdings.
- Statements (Settings, Statements): income and expense statement for a date range, as CSV or printed to PDF via the iOS print sheet.

### Import

Tap "Choose file to import" and pick any file. FinPlan detects the type from the content, not the file name. Limits: 50 MB and 200,000 rows.

- `.json` and `.finplan` backups: FinPlan validates every record, shows a preview (counts, totals, date range), then lets you choose:
  - Merge: adds new records, and updates a record only if the incoming copy is newer.
  - Replace: replaces the current profile's data with the file's data.
- CSV: FinPlan guesses the columns (date, name, amount, type, wallet, category, note) and lets you correct them. Notion exports are detected, including dates like "December 2, 2026". Bad rows are listed and skipped.

Every import first makes an automatic backup, writes in a single database transaction (all or nothing), and ends with a report and an "Undo import" button.

Imported files are treated as untrusted. Unknown fields are dropped, text is cleaned, amounts and dates are range checked, links to missing wallets or categories are reset, and files from a newer FinPlan version are refused.

### Moving to a new iPhone, or reinstalling

1. On the old phone: export an Encrypted full backup and save it to iCloud Drive.
2. On the new phone: install FinPlan, finish or skip onboarding, then Import & Export, Choose file to import, pick the file, enter the password, choose Replace.
3. Compare totals on Home with the old phone.

## 6. Privacy statement

- All data is stored in this app's IndexedDB storage on your iPhone. Nothing is uploaded.
- FinPlan makes no network requests except one optional feature: crypto prices from CoinGecko (`https://api.coingecko.com`). It is off by default. When you turn it on in Settings, Investments, the app sends only the coin ids (for example `bitcoin`) to get prices in pesos. Nothing about your holdings or identity is sent.
- The Content Security Policy in `index.html` allows only the app's own files plus that one CoinGecko address. No third-party scripts, fonts, CDNs, cookies or analytics.
- FinPlan never asks for notifications, location, contacts, motion, Bluetooth, clipboard access, push or background sync.
- Receipt scanning uses the standard iOS photo picker or camera only when you tap Scan. Text recognition runs on the phone with files served from this site. Nothing is saved until you confirm.
- The privacy PIN hides the app's screens. It does not encrypt the data on the phone. Anyone with access to the phone's files or a backup could still read the data. Use the encrypted export for files you share or store.
- The error log in Diagnostics stays on the phone and never includes amounts, names or notes.

## 7. Updating the app

1. Change the files.
2. Bump `VERSION` in `sw.js` (for example `1.0.0-1` to `1.0.0-2`) and `APP_VERSION` in `modules/version.js` for a user-visible release.
3. If you added, removed or renamed files, run `node scripts/gen-precache.mjs` to regenerate `precache.js`.
4. Run the tests: `TZ=Asia/Manila node tests/run-node.mjs` (the IndexedDB round trip runs only in the browser).
5. Commit and push. GitHub Pages redeploys.

On the phone, FinPlan shows "Update available" with a Reload button. The new version takes over only when you tap Reload, after an automatic "before update" backup when the data format changes. Old caches are deleted.

## 8. Diagnostics and acceptance checklist

Settings, Diagnostics runs the self-tests on the phone:

- Quick Entry parser cases
- money parsing and formatting, balance math
- local date boundaries (month ends, leap years, Manila time)
- CSV quoting and CSV injection neutralization
- malicious import rejection (prototype pollution, oversized values, bad types, bidi characters)
- receipt text extraction and Ask FinPlan answers
- emoji scan of every app file
- CSP and dangerous-code check
- export and import round trip through a temporary database, for both `.json` and `.finplan`

It also shows which browser features are supported and the error log, which you can clear.

### iPhone acceptance checklist

Run these on a real iPhone before calling a release done:

1. A Safari tab shows the install guide; the installed app opens full screen.
2. In Airplane mode, add, edit, delete and undo all work.
3. Force quit and reopen: data is intact and today's daily backup is listed.
4. With the keyboard open, the Quick Entry bar stays visible and the page does not zoom.
5. Receipt scan opens only the iOS picker; nothing is saved until you confirm.
6. The weekly backup file saves to Files. Delete and reinstall the app, then import with Merge and with Replace; totals match.
7. Encrypted export and import work; a wrong password shows "Wrong password or corrupted file".
8. The CSV opens in Google Sheets with formula-like names shown as text.
9. Light mode, dark mode, large text and reduced motion all render correctly.
10. Diagnostics all pass.
11. Safari Web Inspector shows no CSP violations and no network requests, except CoinGecko when it is turned on.

## 9. Vendored files (Tesseract OCR)

Receipt text recognition uses Tesseract.js, vendored in `vendor/tesseract/` so it is served from this site and works offline after the first scan. Only the LSTM cores are included. The service worker caches these files the first time you scan, not at install.

| File | Source | SHA-256 |
| --- | --- | --- |
| tesseract.esm.min.js | npm tesseract.js@7.0.0, dist/ | 64871d76c75609fd5413b88a8171e2ef40deedd77d5875ba23df104b2d05eb29 |
| worker.min.js | npm tesseract.js@7.0.0, dist/ | 576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d |
| tesseract-core-lstm.wasm.js | npm tesseract.js-core@7.0.0 | eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680 |
| tesseract-core-simd-lstm.wasm.js | npm tesseract.js-core@7.0.0 | c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38 |
| tesseract-core-relaxedsimd-lstm.wasm.js | npm tesseract.js-core@7.0.0 | 861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3 |
| eng.traineddata.gz | tessdata_fast 4.1.0 eng.traineddata, gzip -9 -n | 2a66ec904bc0e7657b27e200a874c01e1bc8a58b756cbbaa9afbae736fa50edc |
| LICENSE-tesseract.js.txt | tesseract.js@7.0.0 LICENSE.md (Apache-2.0) | b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1 |
| LICENSE-tesseract.js-core.txt | tesseract.js-core@7.0.0 LICENSE (Apache-2.0) | c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08 |

The uncompressed `eng.traineddata` from `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/eng.traineddata` has SHA-256 `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2`.

To re-download and verify everything, run `bash scripts/vendor-tesseract.sh` from the repository root. It exits with an error if any hash differs.

When you upgrade Tesseract.js, update the script, this table and the `VENDOR_CACHE` name in `sw.js`.

## 10. Decisions and assumptions

These points were not fully defined in the spec, so FinPlan makes a choice. Each is easy to change.

- Debts where someone owes you ("juan owes me 500") record the debt and do not move money out of a wallet unless you pick one. Payments back work the same way.
- A goal contribution with no wallet is a set-aside: it counts toward the goal and lowers "safe to spend", but no wallet balance changes.
- The weekly backup file reminder saves an unencrypted `.json` by default because it opens with no password. The encrypted `.finplan` option sits next to it.
- An "Investments" wallet template was added. Its balance equals the value of its holdings.
- Receipt photos are not included in automatic backups, to keep them small. Full exports include them.
- Payday adjustments use common Philippine payroll rules as defaults (261 working days a year, double pay on regular holidays, plus 30% on special non-working days). Your employer's rules may differ, so the daily rate is editable and you can always use "Other addition" or "Other deduction".

## 11. Project layout

```
index.html            shell, CSP, iOS meta tags
styles.css            design system, light and dark, print
app.js                entry point
sw.js                 service worker (bump VERSION on release)
precache.js           list of files to cache (generated)
manifest.webmanifest
icons/                FP monogram icons
modules/              data, parser, money, dates, backup, import/export, crypto, OCR, insights
modules/ui/           screens and components
vendor/tesseract/     pinned OCR files (see section 9)
tests/                Diagnostics suites, also runnable with Node
scripts/              precache generator, vendor download and verify
```
