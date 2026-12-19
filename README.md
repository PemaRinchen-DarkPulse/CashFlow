# Cash Flow

A personal money manager: a mobile app built with Expo (React Native) and a Spring Boot API backed by MongoDB.

## What works today

| Area | State |
|---|---|
| Sign up with an emailed 6-digit code | Connected to the server |
| Log in, "Remember Me", log out | Connected to the server |
| Forgot password with an emailed 6-digit code | Connected to the server |
| Goals & Debts: savings goals with a photo, money owed both ways | Connected to the server |
| Home, Budget, Transaction, Ledger | Screens work on sample data held in memory. Nothing is saved to the server, and changes are lost when the app restarts |
| Profile: account details, profile and cover photos, change password, log out | Connected to the server. Name and email cannot be edited yet. The accounts list and net balance are sample data held in memory |
| Google sign-in | Button only, not connected yet |

## Project layout

```
mobile/    Expo app (screens in src/app, shared components in src/components)
server/    Spring Boot API
context/   Older design notes, written for an earlier Node backend. Where they differ from the code, trust the code
```

## Requirements

- JDK 25 or newer
- Node.js and npm
- A MongoDB database (local or Atlas)
- A [Brevo](https://www.brevo.com) account with an API key and a verified sender address, for the emailed codes
- A phone with Expo Go, or an Android emulator or iOS simulator

## Run the server

Create `server/.env`. It holds secrets and is ignored by git.

```properties
MONGO_URI=mongodb+srv://<user>:<password>@<cluster>/<database>
JWT_SECRET=<random string of at least 32 characters>
BREVO_API_KEY=<your Brevo API key>
EMAIL_FROM=<verified sender address>
# Optional
EMAIL_FROM_NAME=CashFlow
# Profile, cover and goal photos. Without the first three, uploading is turned off.
FILEBASE_ACCESS_KEY=<key>
FILEBASE_SECRET_KEY=<secret>
FILEBASE_BUCKET=<existing bucket name>
PORT=8080
```

Then start it:

```bash
cd server
./mvnw spring-boot:run        # Windows PowerShell: .\mvnw spring-boot:run
```

Opening `http://localhost:8080/` should show a welcome message.

## Run the app

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go, or press `a` for Android or `i` for iOS.

The app looks for the server on port 8080 of the computer running `expo start`, so a phone on the same Wi-Fi network needs no setup. If the server is somewhere else, or on another port, set its address before starting:

```bash
EXPO_PUBLIC_API_URL=https://api.example.com npx expo start
```

In PowerShell:

```powershell
$env:EXPO_PUBLIC_API_URL = "https://api.example.com"; npx expo start
```

## API

All requests and responses are JSON. Errors look like `{ "error": "<code>", "message": "<text>" }`.

| Method and path | Body | Returns |
|---|---|---|
| `GET /` | | Welcome message |
| `POST /api/auth/register/start` | `name`, `email` | Emails a code |
| `POST /api/auth/register/verify` | `email`, `code` | `otpToken` |
| `POST /api/auth/register/complete` | `otpToken`, `password` | `user`, `token`, `expiresAt` |
| `POST /api/auth/login` | `email`, `password` | `user`, `token`, `expiresAt` |
| `GET /api/auth/me` | | `user` (needs `Authorization: Bearer <token>`) |
| `POST /api/me/photos/avatar` or `/cover` | `image` (base64 JPEG, up to 2 MB) | `user` (needs the token) |
| `POST /api/auth/password/start` | `name`, `email` | Emails a code |
| `POST /api/auth/password/verify` | `email`, `code` | `resetToken` |
| `POST /api/auth/password/complete` | `resetToken`, `password` | `ok` |
| `GET /api/goals` | | `goals` |
| `POST /api/goals` | `name`, `total`, `due` (optional, `YYYY-MM-DD`) | `goal` |
| `PATCH /api/goals/{id}` | any of `name`, `total`, `paid`, `due` (`""` clears it) | `goal` |
| `DELETE /api/goals/{id}` | | Nothing (204) |
| `POST /api/goals/{id}/photo` | `image` (base64 JPEG, up to 2 MB) | `goal` |
| `DELETE /api/goals/{id}/photo` | | Nothing (204) |
| `GET /api/debts` | | `debts` |
| `POST /api/debts` | `direction` (`owe` or `owed`), `name`, `total`, `note` (optional) | `debt` |
| `PATCH /api/debts/{id}` | any of `direction`, `name`, `total`, `paid`, `note` (`""` clears it), and `accountId` with `paid` | `debt` |
| `DELETE /api/debts/{id}` | | Nothing (204) |

| `GET /api/moves` | | `moves` |
| `POST /api/moves` | `fromBudgetId`, `fromMonth` and `toMonth` (`YYYY-MM`), `toBudgetId` or `toGoalId`, `amount`, `fromAccountId` and `toAccountId` (both or neither) | `move` |
| `DELETE /api/moves/{id}` | | Nothing (204), undoing the move |
| `GET /api/transfers` | | `transfers` |
| `POST /api/transfers` | `fromAccountId`, `toAccountId`, `amount`, `budgetId` (optional, the budget the money belongs to) | `transfer` |
| `DELETE /api/transfers/{id}` | | Nothing (204), undoing the transfer |

- A move sets this or last month's leftover budget money aside for another budget or a goal. It is neither income nor spending.
- Goal and debt routes need the token. `paid` is the new running total, not an amount to add, and can never exceed `total` (409 `paid_exceeds_total`).
- Up to 50 goals and 200 debts per user. A debt repayment sent with an `accountId` comes out of (or goes into) that bank account. So does a saved expense or income that names one. `balance` from `GET /api/accounts` is the opening figure plus those movements (including repayments from debts since deleted), and can go below zero.

- Codes last 10 minutes, allow 5 tries and can be resent after 30 seconds.
- Passwords are 8 to 72 characters and stored as BCrypt hashes.
- Sessions last 1 day. Resetting a password does not end sessions already open.
- Rate limits are kept in memory, so they reset when the server restarts.

## Checks

```bash
cd server && ./mvnw test      # no database or email account needed
cd mobile && npx tsc --noEmit && npx expo lint
```
