#!/usr/bin/env node
/**
 * ES Modules Conversion Script for Phase 07
 * 
 * Converts CommonJS files to ES Modules:
 * - require() → import
 * - module.exports → export default
 * - Adds .js extensions to relative imports
 * 
 * Usage: node scripts/convert-to-esm.js <file>
 */

import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: node convert-to-esm.js <file>');
  process.exit(1);
}

let content = readFileSync(filePath, 'utf8');

// Convert require statements to import
// Pattern: const name = require('module')
content = content.replace(
  /const\s+(\w+)\s*=\s*require\(['"]([^'"]+)['"]\);?/g,
  "import $1 from '$2.js';"
);

// Pattern: const { name } = require('module')
content = content.replace(
  /const\s+\{([^}]+)\}\s*=\s*require\(['"]([^'"]+)['"]\);?/g,
  "import {$1} from '$2.js';"
);

// Fix node_modules imports (remove .js)
content = content.replace(
  /from '(express|cors|helmet|morgan|dotenv|pino|zod|node-fetch|openai)\.js'/g,
  "from '$1'"
);

// Fix special Node imports (remove .js)
content = content.replace(
  /from '(fs|path|url|http|https|util|events)\.js'/g,
  "from '$1'"
);

// Convert module.exports
content = content.replace(
  /module\.exports\s*=\s*(\w+);?/g,
  'export default $1;'
);

// Convert module.exports = { ... }
content = content.replace(
  /module\.exports\s*=\s*\{/g,
  'export {'
);

console.log(`Converted: ${filePath}`);
writeFileSync(filePath, content);


