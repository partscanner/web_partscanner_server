/**
 * Jest setup file - runs before each test
 * 
 * Purpose:
 * - Configure global test environment
 * - Set up common mocks and stubs
 * - Define test utilities
 * - Configure logging for tests
 */

// Suppress console logs during tests unless LOG_LEVEL=debug
if (process.env.LOG_LEVEL !== 'debug') {
  console.log = jest.fn();
  console.info = jest.fn();
  console.warn = jest.fn();
  console.error = jest.fn();
}

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.MARKET_AMAZON_API_KEY = 'test-api-key-12345';
process.env.MARKET_AMAZON_ENABLED = 'true';
process.env.MARKET_AMAZON_BASE_URL = 'https://test-amazon-api.example.com';

// Global test timeout
jest.setTimeout(10000);

// Clean up after each test
afterEach(() => {
  jest.clearAllMocks();
});
