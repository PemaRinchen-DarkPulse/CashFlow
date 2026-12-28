# CashFlow API (Express)

A port of the Spring Boot server in `../server`: same routes, error codes, MongoDB collections and
tokens, so the mobile app works with either one.

```bash
npm install
npm run dev     # restarts on changes; npm start for a plain run
npm test        # uses a throwaway MongoDB, never your database
```

Settings come from the environment, then `.env` here, then `../server/.env`. See `.env.example`.
The first `npm test` downloads a MongoDB binary.
