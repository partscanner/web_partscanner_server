/**
 * Jest configuration for Amazon proxy server tests
 *
 * Configuration:
 * - Node.js environment (no browser APIs needed)
 * - ES Modules (import/export syntax)
 * - Coverage reporting for src/ directory only
 * - Test timeout appropriate for integration tests
 */

export default {
  // Test environment
  testEnvironment: 'node',

  // ES Modules support (using NODE_OPTIONS=--experimental-vm-modules)
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {},
  transformIgnorePatterns: ['node_modules/(?!(supertest)/)'],

  // Test file patterns
  testMatch: ['**/tests/**/*.test.js', '**/tests/**/*.spec.js'],

  // Coverage configuration
  collectCoverageFrom: ['src/**/*.js', '!src/**/*.test.js', '!src/**/*.spec.js'],

  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],

  // Test timeout (10 seconds for integration tests)
  testTimeout: 10000,

  // Setup files (disabled for ESM - jest global not available)
  // setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],

  // Module paths
  moduleDirectories: ['node_modules', 'src'],

  // Clear mocks between tests
  clearMocks: true,

  // Verbose output
  verbose: true,
};
