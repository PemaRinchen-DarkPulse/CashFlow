const path = require('path');
const dotenv = require('dotenv');

// Real environment variables win, then ./.env, then the .env the Spring Boot server uses.
for (const file of ['.env', '../server/.env']) {
  dotenv.config({ path: path.join(__dirname, file), quiet: true });
}

const { createServer } = require('./src/server');

const { app, connect } = createServer(process.env);
const port = process.env.PORT || 8080;

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`CashFlow API listening on port ${port}`);
  // Not waited for, so a slow database does not hold up boot. Each request tries again if this fails.
  connect().then(
    () => console.log('Connected to the database'),
    (failure) => console.warn(`Cannot reach the database yet: ${failure.message}`),
  );
});
