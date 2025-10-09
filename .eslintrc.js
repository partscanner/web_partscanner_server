/**
 * ESLint Configuration - Architecture Guardrails
 * 
 * Purpose: Enforce clean architecture boundaries and prevent OpenAI reintroduction
 * Reference: tools/BackendArchitecture.md
 * 
 * Custom Rules:
 * 1. No OpenAI/LLM imports in active layers (routes, controllers, managers, services)
 * 2. No cross-layer violations (services can't import controllers/managers)
 * 3. No direct marketplace imports in controllers (must go through managers)
 */

module.exports = {
  env: {
    node: true,
    es2021: true,
    jest: true,
  },
  extends: ['eslint:recommended'],
  parserOptions: {
    ecmaVersion: 2021,
    sourceType: 'script', // CommonJS for now (Phase 07 will migrate to module)
  },
  rules: {
    // General best practices
    'no-console': 'off', // Allow console for logging (we use logger)
    'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    'no-undef': 'error',
    
    // Architectural guardrails
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['**/openai', 'openai'],
            message: 'OpenAI is deprecated per tools/BackendArchitecture.md. Use GoogleTranslatorService instead.',
          },
        ],
      },
    ],
  },
  overrides: [
    // Restrict OpenAI/LLM in active layers
    {
      files: [
        'src/routes/**/*.js',
        'src/controllers/**/*.js',
        'src/managers/**/*.js',
        'src/services/**/*.js',
      ],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "CallExpression[callee.name='require'] > Literal[value=/openai|OpenAI|gpt-|chatgpt/i]",
            message: 'OpenAI/LLM imports are prohibited in active layers per tools/BackendArchitecture.md',
          },
          {
            selector: "ImportDeclaration[source.value=/openai|OpenAI|gpt-|chatgpt/i]",
            message: 'OpenAI/LLM imports are prohibited in active layers per tools/BackendArchitecture.md',
          },
        ],
      },
    },
    
    // Services layer: No imports from controllers or managers
    {
      files: ['src/services/**/*.js'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "CallExpression[callee.name='require'] > Literal[value=/controllers|managers/]",
            message: 'Services must not import from controllers or managers (layer violation)',
          },
          {
            selector: "ImportDeclaration[source.value=/controllers|managers/]",
            message: 'Services must not import from controllers or managers (layer violation)',
          },
        ],
      },
    },
    
    // Controllers: No direct marketplace service imports (must use managers)
    {
      files: ['src/controllers/**/*.js'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "CallExpression[callee.name='require'] > Literal[value=/services\\/(Amazon|Ebay|MadeInChina|AliExpress|Temu)Service/]",
            message: 'Controllers must not directly import marketplace services. Use MarketplacesManager instead.',
          },
          {
            selector: "ImportDeclaration[source.value=/services\\/(Amazon|Ebay|MadeInChina|AliExpress|Temu)Service/]",
            message: 'Controllers must not directly import marketplace services. Use MarketplacesManager instead.',
          },
        ],
      },
    },
    
    // Routes: No business logic (only thin HTTP mapping)
    {
      files: ['src/routes/**/*.js'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "CallExpression[callee.name='require'] > Literal[value=/services/]",
            message: 'Routes must not import services directly. Use controllers instead.',
          },
          {
            selector: "ImportDeclaration[source.value=/services/]",
            message: 'Routes must not import services directly. Use controllers instead.',
          },
        ],
      },
    },
    
    // Allow deprecated files to keep their current imports (will be removed Phase 10)
    {
      files: [
        'src/managers/OpenAIManager.js',
        'src/integrations/OpenAIService.js',
        'src/controllers/OEMController.js',
        'src/prompts/**/*.js',
        'src/utils/aiJson.js',
        'src/utils/openaiAdapter.js',
        'src/utils/cleanSearchBuilder.js',
        'src/utils/translatePart.js',
      ],
      rules: {
        'no-restricted-syntax': 'off',
        'no-restricted-imports': 'off',
      },
    },
  ],
};

