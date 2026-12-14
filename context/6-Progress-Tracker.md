# Progress Tracker

Status as of the current working tree. Nothing here is marked complete unless the code supports it.

## Server

| Feature | Status | Notes |
|---|---|---|
| Email OTP registration (3 steps) | Complete | Rate limited; no `User` row until the code is verified |
| Login / `me` / `logout` | Complete | Stateless JWT, 1 day; uniform wrong-credentials reply with timing equalisation |
| Password reset (email OTP) | Complete | `POST /api/auth/password/start`, `/verify`, `/complete`; OTP `purpose` keeps this apart from sign-up |
| Manual account recovery | Complete | Request + secret-gated complete + redeem; `RecoveryRequest` is the audit trail |
| In-app feedback | Complete | `POST /api/feedback`; Mongo row is the source of truth; operator email is best-effort |
| `requireAuth` gate on `/api` | Complete | Mounted on the prefix, so new routers are private by default |
| Accounts CRUD | Complete | 20 per user; last account protected |
| Incomes CRUD + month totals | Complete | Own collection; server-side sum over the filter |
| Expenses CRUD + totals | Complete | Own collection parallel to income; 2000 cap; does not touch balances |
| Goals CRUD | Complete | 50 per user; JSON or multipart |
| Debts CRUD | Complete | 200 per user; repayment is a `PATCH` raising `repaid`, capped at `principal` |
| Budgets CRUD | Complete | One cap per expense category; `limit` > 0; spent is not stored |
| Preferences | Complete | Embedded on `User`; GET always complete; PATCH is partial; unknown keys rejected. Includes `analyticsOptIn` (default off) |
| Filebase upload / replace / delete | Complete | Verified end to end against the live bucket. Goals, profile photos and feedback screenshots share the same service |
| Presigned image URLs | Complete | 7-day TTL, generated per read (`present` / `presentUser`) |
| Bucket auto-provisioning | Complete | `HeadBucket`, create only on a genuine 404, cached per boot |
| Upload validation | Complete | MIME allowlist, 8 MB cap, magic-number check |
| `GET /api/bootstrap` | Complete | One launch read: user, preferences, accounts, goals, debts, budgets, expenses, incomes, month total. Queries run in parallel against per-user indexes. Cached in Redis for 30s when `REDIS_URL` is set; writes invalidate |
| Redis cache | Complete | Optional `REDIS_URL`. Misses are a no-op so Vercel still runs without Redis |
| Nginx reverse proxy | Complete | `docker compose up` — Nginx `:8080` → API `:5000`. Not used on Vercel |
| Named storage errors | Complete | Storage failures answer 502 with a code, never an unhandled 500 |

## Mobile

| Feature | Status | Notes |
|---|---|---|
| Auth screens + biometric unlock | Complete | `expo-secure-store` + `expo-local-authentication` |
| Forgot password (email OTP) | Complete | `mobile/src/app/forgot-password.tsx` |
| Lost-email recovery | Complete | Request form + recovery-code redeem |
| Send feedback | Complete | Profile → one-screen form, optional screenshot, auto context |
| Export my data | Complete | JSON or CSV zip via the share sheet; unencrypted-file warning |
| Crash reporting | Complete | Firebase Crashlytics; no-op in Expo Go; anonymized install UUID |
| Opt-in analytics | Complete | Coarse events, no amounts/categories/balances; Profile toggle |
| Accounts wired to server | Complete | Bootstrap on launch, create/delete server-first, debounced balance push |
| Goals wired to server | Complete | Bootstrap on launch; add/delete server-first; contribute patches `saved` |
| Goal lists never render half-loaded | Complete | Pictures prefetch after first paint; a missing photo falls back to the goal icon rather than holding the list |
| Debts wired to server | Complete | Bootstrap on launch; add/edit/repay/delete all server-first; `edit-debt` screen; loading/error/empty states |
| Budgets wired to server | Complete | Bootstrap on launch; add/edit/delete server-first; loading/error/empty on Home and Analytics; not seeded or persisted |
| Preferences wired to server | Complete | Bootstrap on launch; toggles PATCH one field; currency rides along; loading/error on Profile; hide-balance waits with the balance card |
| Goal photo upload with crop | Complete | Dropzone UI, square crop, uploads with the goal in one request |
| Profile photos wired to server | Complete | Avatar (square) and cover (16:9) on the User; upload/replace/remove server-first; warmed after first paint |
| Income mirrored to server | Complete | Bootstrap on launch into the ledger; add/delete server-first; month total arrives with bootstrap |
| Expenses wired to server | Complete | Bootstrap on launch; add/delete server-first; older local rows handed off; Activity/Home gated on loading |
| "Earned this month" from database | Complete | Shows `—` + retry when the server cannot be reached, rather than a stale local sum |
| Transactions | Complete (server list) | Activity shows only database rows. Both halves arrive on bootstrap; nothing is seeded or persisted |
| Notifications | Device-only | AsyncStorage. Settings, currency and budgets live on the account |
| Rewards | Removed | Points/badges stripped in V2; storage key bumped to `v7` so old blobs are discarded |
| Custom calendar drawer | Complete | Fixed six-row grid so the sheet does not resize between months |
| Skeleton loading states | Complete | Balance card, stat tiles, account and goal lists |
| Actionable empty states | Complete | Stat tiles become a tappable prompt when empty or offline |
| Dark launch (no white flash) | Complete | Legacy `expo.splash` key added for Expo Go; loading states paint `colors.bg` |
| Shared `BackButton` | Complete | Circular, used by every `ScreenHeader` |

## V2.1 — not this slice

Recurring transactions and bill reminders, statement CSV import, group expense splitting, and the home-screen quick-add widget stay out until the Trust slice has been in friends' hands.

## Known technical debt

| Item | Impact |
|---|---|
| **No automated tests in either package** | Everything has been verified by throwaway Node scripts against live services. There is no regression net |
| A reinstall still loses notifications | The ledger and budgets come back from the database |
| Crashlytics needs an EAS build | Expo Go no-ops. Requires a Firebase project and `google-services.json` |
| No pagination anywhere on the client | `GET /api/incomes` supports `limit`/`from`/`to`, but nothing else does and no screen pages |
| `prettier` disagrees with the codebase | No config committed; `--check` fails on untouched files. Use eslint only |
| `Goal.icon` is vestigial | The icon picker was removed; every new goal saves the same `flag` fallback |
| `Income.cid` often empty | Filebase did not return the CID header on `PutObject` in testing. Harmless — the object key is what everything uses |

## Blocked / environmental

| Item | Detail |
|---|---|
| MongoDB Atlas reachability | Intermittent `ReplicaSetNoPrimary` from this machine during recent work — DNS/network, and IP whitelisting. Not a code fault, but it blocks any test run |
| Filebase account mismatch | The bucket was auto-created in whichever account the current key belongs to. If that is not the account in the Filebase console, there is now an unused empty `cashflow` bucket in the other one — worth confirming which account holds live data |
| Firebase project | Crash reports will not upload until a Firebase Android app is created, `google-services.json` is added, and a preview APK is rebuilt |
| `OPERATOR_EMAIL` / `RECOVERY_ADMIN_SECRET` | Optional at boot. Feedback still stores without the email; operator recovery complete 502s until the secret is set |

## Next recommended work

1. **Add a test runner.** Server-side is the higher value: the routes have well-defined contracts and the ad-hoc scripts written during development can be adapted directly.
2. **Confirm the Filebase account**, then decide whether to keep the auto-created bucket or repoint `FILEBASE_BUCKET`.
3. **Stand up Firebase** and rebuild the preview APK so Crashlytics is live for friends-beta.
4. **V2.1 retention:** recurring transactions, statement CSV import, group splits, quick-add.
