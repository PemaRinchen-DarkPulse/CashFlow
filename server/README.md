# CashFlow API (Express)

The server behind the CashFlow app. On Vercel or Render, set the root directory to `server` and add the
settings from `.env.example` as environment variables.

```bash
npm install
npm run dev     # restarts on changes; npm start for a plain run
npm test        # uses a throwaway MongoDB, never your database
```

Settings come from the environment, then `.env` here. See `.env.example`.
The first `npm test` downloads a MongoDB binary.
