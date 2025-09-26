/**
 * HTTP server entry point
 * 
 * Responsibilities:
 * - Load environment variables
 * - Import configured Express app
 * - Start HTTP server and listen on specified port
 * 
 * @module server
 */

const path = require('path');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Import configured Express app
const app = require('../app.js');

// Start server
const PORT = process.env.PORT || 3001;
console.log('PORT', PORT);
app.listen(PORT, () => {
  console.log(`Listening on port:${PORT}`);
});
