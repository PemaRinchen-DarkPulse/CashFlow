// Vercel only takes a file as the Express entry if it imports express itself.
require('express');
const path = require('path');
const dotenv = require('dotenv');

// Real environment variables win over .env. A deployment has no .env file at all.
dotenv.config({ path: path.join(__dirname, '.env'), quiet: true });

const { createServer } = require('./src/server');

const { app, connect } = createServer(process.env);
// Vercel calls the exported app itself. Run with node, this file listens on a port.
module.exports = app;

if (require.main === module) {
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
}
