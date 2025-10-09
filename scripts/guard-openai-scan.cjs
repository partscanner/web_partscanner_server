#!/usr/bin/env node
/**
 * Guard: OpenAI/LLM Scan
 * 
 * Purpose: Prevent reintroduction of OpenAI/LLM into active flow layers
 * Reference: tools/BackendArchitecture.md
 * 
 * Scans active layers for OpenAI/LLM patterns and fails if found.
 * Excludes deprecated files (to be removed in Phase 10).
 * 
 * Exit codes:
 * - 0: No violations found
 * - 1: OpenAI/LLM patterns detected in active layers
 */

const fs = require('fs');
const path = require('path');

// Active layers to scan (no OpenAI allowed)
const ACTIVE_LAYERS = [
  'src/routes/gov.routes.js',
  'src/routes/marketplaces.routes.js',
  'src/routes/debug.routes.js',
  'src/controllers/GovController.js',
  'src/controllers/MarketplacesController.js',
  'src/managers/MarketplacesManager.js',
  'src/services/GovService.js',
  'src/services/AmazonService.js',
  'src/services/EbayService.js',
  'src/services/MadeInChinaService.js',
  'src/services/GoogleTranslatorService.js',
  'src/services/AliExpressService.js',
  'src/services/TemuService.js',
  'src/services/PartsCatalogsService.js',
];

// Patterns to detect OpenAI/LLM SDK usage (not config references)
const OPENAI_PATTERNS = [
  /require\(['"]openai['"]\)/i,                    // require('openai')
  /from ['"]openai['"]/i,                          // from 'openai'
  /import.*from.*['"]openai['"]/i,                 // import ... from 'openai'
  /new OpenAI\(/,                                   // new OpenAI(
  /OpenAIService\./,                                // OpenAIService.method()
  /require\(.*OpenAIService/,                       // require(...OpenAIService)
  /require\(.*OpenAIManager/,                       // require(...OpenAIManager)
  /translatePart\./,                                // translatePart.method() (legacy)
  /translatePartToEnglish/,                         // translatePartToEnglish() (legacy)
];

// Files explicitly allowed to have OpenAI (deprecated, will be removed Phase 10)
const DEPRECATED_ALLOWLIST = [
  'src/managers/OpenAIManager.js',
  'src/integrations/OpenAIService.js',
  'src/controllers/OEMController.js',
  'src/prompts/cleanSearchPrompt.js',
  'src/prompts/oemPrompt.js',
  'src/prompts/resultVettingPrompt.js',
  'src/utils/aiJson.js',
  'src/utils/openaiAdapter.js',
  'src/utils/cleanSearchBuilder.js',
  'src/utils/translatePart.js',
];

// Scan file for OpenAI patterns
function scanFile(filePath) {
  const violations = [];
  
  if (!fs.existsSync(filePath)) {
    return violations; // File doesn't exist, skip
  }
  
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  
  lines.forEach((line, index) => {
    OPENAI_PATTERNS.forEach(pattern => {
      if (pattern.test(line)) {
        violations.push({
          file: filePath,
          line: index + 1,
          code: line.trim(),
          pattern: pattern.toString(),
        });
      }
    });
  });
  
  return violations;
}

// Main
function main() {
  console.log('========================================');
  console.log('OpenAI/LLM Scan - Active Layers Only');
  console.log('========================================\n');
  
  const allViolations = [];
  
  ACTIVE_LAYERS.forEach(filePath => {
    const violations = scanFile(filePath);
    
    if (violations.length > 0) {
      allViolations.push(...violations);
    }
  });
  
  if (allViolations.length === 0) {
    console.log('✅ PASS: No OpenAI/LLM patterns detected in active layers\n');
    console.log(`Scanned ${ACTIVE_LAYERS.length} active files`);
    console.log(`Excluded ${DEPRECATED_ALLOWLIST.length} deprecated files (Phase 10 removal)`);
    return 0;
  }
  
  console.log('❌ FAIL: OpenAI/LLM patterns detected in active layers\n');
  console.log('Violations found:\n');
  
  allViolations.forEach(violation => {
    console.log(`  ${violation.file}:${violation.line}`);
    console.log(`    Code: ${violation.code}`);
    console.log(`    Pattern: ${violation.pattern}\n`);
  });
  
  console.log(`\nTotal violations: ${allViolations.length}`);
  console.log('\nAction required:');
  console.log('  Remove OpenAI imports from active layers');
  console.log('  Use GoogleTranslatorService for translation (Phase 08)');
  console.log('  Reference: tools/BackendArchitecture.md\n');
  
  process.exit(1);
}

process.exit(main());

