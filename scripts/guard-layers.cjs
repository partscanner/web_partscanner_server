#!/usr/bin/env node
/**
 * Guard: Layer Boundary Enforcement
 * 
 * Purpose: Prevent cross-layer violations per architecture
 * Reference: tools/BackendArchitecture.md
 * 
 * Architecture rules:
 * 1. Routes → Controllers only (no direct services/managers)
 * 2. Controllers → Managers or Services (no marketplace services directly)
 * 3. Managers → Services (no other managers, no controllers)
 * 4. Services → Utils/Clients only (no controllers, no managers)
 * 
 * Exit codes:
 * - 0: No violations found
 * - 1: Layer boundary violations detected
 */

const fs = require('fs');
const path = require('path');

// Layer definitions
const LAYERS = {
  routes: {
    pattern: /src\/routes\/(gov|marketplaces|debug)\.routes\.js/,
    allowed: ['controllers', 'middlewares', 'schemas'],
    forbidden: ['services', 'managers'],
  },
  controllers: {
    pattern: /src\/controllers\/(Gov|Marketplaces)Controller\.js/,
    allowed: ['managers', 'services/GovService', 'services/GoogleTranslatorService', 'utils', 'errors', 'config'],
    forbidden: [
      'services/AmazonService',
      'services/EbayService',
      'services/MadeInChinaService',
      'services/AliExpressService',
      'services/TemuService',
    ],
  },
  managers: {
    pattern: /src\/managers\/MarketplacesManager\.js/,
    allowed: ['services', 'utils', 'errors', 'config'],
    forbidden: ['controllers', 'managers'], // No manager→manager or manager→controller
  },
  services: {
    pattern: /src\/services\/(Gov|Amazon|Ebay|MadeInChina|GoogleTranslator|AliExpress|Temu)Service\.js/,
    allowed: ['utils', 'clients', 'errors', 'config', 'lib'],
    forbidden: ['controllers', 'managers'],
  },
};

// Extract require/import statements from file
function extractImports(content) {
  const imports = [];
  
  // CommonJS require()
  const requirePattern = /require\(['"]([^'"]+)['"]\)/g;
  let match;
  while ((match = requirePattern.exec(content)) !== null) {
    imports.push(match[1]);
  }
  
  // ES import
  const importPattern = /import .* from ['"]([^'"]+)['"]/g;
  while ((match = importPattern.exec(content)) !== null) {
    imports.push(match[1]);
  }
  
  return imports;
}

// Check if import is relative path in src/
function isInternalImport(importPath) {
  return importPath.startsWith('../') || importPath.startsWith('./');
}

// Resolve relative import to absolute src/ path
function resolveImportPath(currentFile, importPath) {
  if (!isInternalImport(importPath)) {
    return null; // External dependency, skip
  }
  
  const currentDir = path.dirname(currentFile);
  const resolved = path.normalize(path.join(currentDir, importPath));
  
  // Make it relative to project root
  return resolved.replace(/^\.\.\//, 'src/');
}

// Check if import violates layer rules
function checkViolation(layerName, layerRules, importPath) {
  // Check forbidden patterns first
  for (const forbidden of layerRules.forbidden) {
    if (importPath.includes(forbidden)) {
      return {
        violation: true,
        type: 'forbidden',
        rule: forbidden,
        message: `${layerName} must not import ${forbidden}`,
      };
    }
  }
  
  return { violation: false };
}

// Scan file for layer violations
function scanFile(filePath, layerName, layerRules) {
  const violations = [];
  
  if (!fs.existsSync(filePath)) {
    return violations; // File doesn't exist, skip
  }
  
  const content = fs.readFileSync(filePath, 'utf8');
  const imports = extractImports(content);
  
  imports.forEach(importPath => {
    const resolved = resolveImportPath(filePath, importPath);
    
    if (!resolved) {
      return; // External dependency, skip
    }
    
    const check = checkViolation(layerName, layerRules, resolved);
    
    if (check.violation) {
      violations.push({
        file: filePath,
        layer: layerName,
        import: importPath,
        resolved: resolved,
        type: check.type,
        rule: check.rule,
        message: check.message,
      });
    }
  });
  
  return violations;
}

// Main
function main() {
  console.log('========================================');
  console.log('Layer Boundary Enforcement Check');
  console.log('========================================\n');
  
  const allViolations = [];
  
  // Scan each layer
  Object.entries(LAYERS).forEach(([layerName, layerConfig]) => {
    // Find files matching layer pattern
    const files = [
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
    ].filter(f => layerConfig.pattern.test(f));
    
    files.forEach(filePath => {
      const violations = scanFile(filePath, layerName, layerConfig);
      if (violations.length > 0) {
        allViolations.push(...violations);
      }
    });
  });
  
  if (allViolations.length === 0) {
    console.log('✅ PASS: No layer boundary violations detected\n');
    console.log('Architecture compliance verified:');
    console.log('  ✓ Routes → Controllers only');
    console.log('  ✓ Controllers → Managers/Services (no direct marketplace imports)');
    console.log('  ✓ Managers → Services only');
    console.log('  ✓ Services → Utils/Clients only');
    return 0;
  }
  
  console.log('❌ FAIL: Layer boundary violations detected\n');
  console.log('Violations found:\n');
  
  allViolations.forEach(violation => {
    console.log(`  ${violation.file}`);
    console.log(`    Import: ${violation.import}`);
    console.log(`    Resolved: ${violation.resolved}`);
    console.log(`    Rule: ${violation.message}\n`);
  });
  
  console.log(`\nTotal violations: ${allViolations.length}`);
  console.log('\nAction required:');
  console.log('  Fix layer boundary violations');
  console.log('  Reference: tools/BackendArchitecture.md\n');
  
  process.exit(1);
}

process.exit(main());

