/**
 * Unit tests for flags configuration behavior matrix
 * Tests the OEM_REQUIRED flag logic under different NODE_ENV scenarios
 */

describe('Flags Configuration', () => {
  let originalEnv;
  let flagsConfig;

  beforeEach(() => {
    // Store original environment
    originalEnv = { ...process.env };
    
    // Clear any cached modules to ensure fresh config load
    jest.resetModules();
  });

  afterEach(() => {
    // Restore original environment
    Object.keys(process.env).forEach(key => {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    });
    Object.assign(process.env, originalEnv);
  });

  describe('OEM_REQUIRED flag behavior matrix', () => {
    test('should default to true in production when OEM_REQUIRED unset', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.OEM_REQUIRED;

      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOemRequired).toBe(true);
      expect(flagsConfig.isProduction).toBe(true);
      expect(flagsConfig.nodeEnv).toBe('production');
    });

    test('should default to false in development when OEM_REQUIRED unset', () => {
      process.env.NODE_ENV = 'development';
      delete process.env.OEM_REQUIRED;

      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOemRequired).toBe(false);
      expect(flagsConfig.isProduction).toBe(false);
      expect(flagsConfig.nodeEnv).toBe('development');
    });

    test('should default to false in test environment when OEM_REQUIRED unset', () => {
      process.env.NODE_ENV = 'test';
      delete process.env.OEM_REQUIRED;

      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOemRequired).toBe(false);
      expect(flagsConfig.isProduction).toBe(false);
      expect(flagsConfig.nodeEnv).toBe('test');
    });

    test('should respect explicit OEM_REQUIRED=true regardless of NODE_ENV', () => {
      const environments = ['development', 'test', 'staging', 'production'];
      
      environments.forEach(env => {
        // Reset modules for fresh config load
        jest.resetModules();
        
        process.env.NODE_ENV = env;
        process.env.OEM_REQUIRED = 'true';

        flagsConfig = require('../../src/config/flags.config');
        
        expect(flagsConfig.isOemRequired).toBe(true);
      });
    });

    test('should respect explicit OEM_REQUIRED=false regardless of NODE_ENV', () => {
      const environments = ['development', 'test', 'staging', 'production'];
      
      environments.forEach(env => {
        // Reset modules for fresh config load
        jest.resetModules();
        
        process.env.NODE_ENV = env;
        process.env.OEM_REQUIRED = 'false';

        flagsConfig = require('../../src/config/flags.config');
        
        expect(flagsConfig.isOemRequired).toBe(false);
      });
    });

    test('should handle case-insensitive OEM_REQUIRED values', () => {
      const truthyValues = ['true', 'TRUE', 'True', 'tRuE'];
      const falsyValues = ['false', 'FALSE', 'False', 'fAlSe', '', '0', 'no', 'off'];

      truthyValues.forEach(value => {
        jest.resetModules();
        process.env.NODE_ENV = 'development';
        process.env.OEM_REQUIRED = value;

        flagsConfig = require('../../src/config/flags.config');
        expect(flagsConfig.isOemRequired).toBe(true);
      });

      falsyValues.forEach(value => {
        jest.resetModules();
        process.env.NODE_ENV = 'production';
        process.env.OEM_REQUIRED = value;

        flagsConfig = require('../../src/config/flags.config');
        expect(flagsConfig.isOemRequired).toBe(false);
      });
    });
  });

  describe('OpenAI flags compatibility', () => {
    test('should maintain backward compatibility with OPENAI_ENABLED', () => {
      process.env.OPENAI_ENABLED = 'false';
      
      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOpenAiEnabled).toBe(false);
    });

    test('should default OPENAI_ENABLED to true when unset', () => {
      delete process.env.OPENAI_ENABLED;
      
      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOpenAiEnabled).toBe(true);
    });

    test('should maintain backward compatibility with OPENAI_VETTING_ENABLED', () => {
      process.env.OPENAI_VETTING_ENABLED = 'false';
      
      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOpenAiVettingEnabled).toBe(false);
    });
  });

  describe('Flag combination scenarios', () => {
    test('should handle production + OEM optional scenario', () => {
      process.env.NODE_ENV = 'production';
      process.env.OEM_REQUIRED = 'false';
      process.env.OPENAI_ENABLED = 'true';
      process.env.OPENAI_VETTING_ENABLED = 'true';

      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOemRequired).toBe(false);
      expect(flagsConfig.isOpenAiEnabled).toBe(true);
      expect(flagsConfig.isOpenAiVettingEnabled).toBe(true);
      expect(flagsConfig.isProduction).toBe(true);
    });

    test('should handle development + OEM required scenario', () => {
      process.env.NODE_ENV = 'development';
      process.env.OEM_REQUIRED = 'true';
      process.env.OPENAI_ENABLED = 'false';

      flagsConfig = require('../../src/config/flags.config');
      
      expect(flagsConfig.isOemRequired).toBe(true);
      expect(flagsConfig.isOpenAiEnabled).toBe(false);
      expect(flagsConfig.isProduction).toBe(false);
    });
  });
});
