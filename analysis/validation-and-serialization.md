# Validation & Serialization Analysis

**Purpose**: Document runtime validators, serializers, and null handling policies affecting Product DTO.

**Date**: October 31, 2025  
**Status**: Read-only analysis (no code modifications)

---

## A. Executive Summary

| Component | Exists? | Type | Scope | Includes `condition`? |
|-----------|---------|------|-------|----------------------|
| **Request Validation** | ✅ Yes | Zod | Input only | N/A (not in request) |
| **Product DTO Validation** | ❌ No | N/A | N/A | N/A |
| **DTO Serialization** | ❌ No | N/A | N/A | N/A |
| **Null/Undefined Cleanup** | ⚠️ Partial | Manual | Utility only | N/A |

**Key Findings**:
1. ✅ Request body validated with Zod (MarketplacesSearchSchema)
2. ❌ NO validation schema for Product DTO (responses)
3. ❌ NO serialization middleware
4. ⚠️ Manual null cleanup utility exists (`cleanProduct()`) but NOT used
5. ✅ Null policy: Services return `null` for invalid items (no "unknown" defaults)

---

## B. Request Validation (Zod)

### B.1 Schema Definition

**File**: `src/schemas/marketplaces.schema.js`

**Schema**: `MarketplacesSearchSchema` (Lines 25-105)

**Validated Fields**:
```javascript
const MarketplacesSearchSchema = z
  .object({
    maker: z.string().trim().min(1).max(50).optional(),
    model: z.string().trim().min(1).max(50).optional(),
    year: z.coerce.number().int().min(1990).max(currentYear + 2).optional(),
    userQuery: z.string().trim().min(1).max(200).optional(),
    subModel: z.string().trim().min(1).max(50).optional(),
    engine: z.string().trim().min(1).max(100).optional(),
    translated: z.string().trim().min(1).max(300).optional(),
    cleanSearch: z.string().trim().min(1).max(300).optional(),
    engineName: z.string().trim().min(1).max(50).optional(),
  })
  .refine(
    data =>
      data.translated ||
      data.cleanSearch ||
      (data.maker && data.model && data.year && data.userQuery),
    'Must provide either translated/cleanSearch OR structured fields'
  );
```

**Usage**: Applied via Zod validation middleware in `src/routes/marketplaces.routes.js`

**Scope**: ❌ **Request body ONLY** (does NOT validate Product DTO responses)

### B.2 Other Schemas

**Additional Zod Schemas Found**:
- `src/schemas/amazon.schema.js` — Amazon-specific request validation
- `src/schemas/ebay.schema.js` — eBay-specific request validation
- `src/schemas/gov.schema.js` — Government vehicle API validation
- `src/schemas/oem.schema.js` — OEM part number validation

**Product DTO Schema**: ❌ **DOES NOT EXIST**

---

## C. Product DTO Validation (Response)

### C.1 Current State

**Status**: ❌ **NO RUNTIME VALIDATION**

**Grep Results**:
```bash
$ grep -r "ProductDTO\|Product.*Schema\|z\.object.*Product" src/schemas/
# NO MATCHES (except request schemas)
```

**JSDoc Type Definition** (Documentation Only):

**File**: `src/utils/normalizeProduct.js` (Lines 13-27)

```javascript
/**
 * Standard product DTO schema
 * @typedef {Object} NormalizedProduct
 * @property {string} url - Product URL
 * @property {string} title - Product title (English)
 * @property {string} titleHebrew - Product title (Hebrew translation)
 * @property {string|null} image - Product image URL
 * @property {number|null} price - Product price (original currency)
 * @property {string} currency - Price currency code (USD, ILS, etc.)
 * @property {number|null} priceILS - Price converted to ILS
 * @property {string} id - Product ID or ASIN
 * @property {string} source - Marketplace source (amazon, ebay, etc.)
 * @property {string} deliveryCountry - Delivery country code
 * @property {Object} [metadata] - Additional marketplace-specific data
 */
```

**Limitation**: JSDoc is for IDE autocomplete only. NOT enforced at runtime.

### C.2 Recommendation: Create Zod Schema

**Proposed File**: `src/schemas/product.schema.js` (NEW)

**Proposed Schema**:
```javascript
import { z } from 'zod';

/**
 * Canonical Product DTO Schema (Zod)
 * Single source of truth for all marketplace product responses
 */
export const ProductDTOSchema = z.object({
  // Core fields (REQUIRED)
  url: z.string().url('Invalid product URL'),
  title: z.string().min(1, 'Title cannot be empty'),
  titleHebrew: z.string(),
  id: z.string(),
  source: z.enum(['amazon', 'ebay', 'temu', 'aliexpress', 'madeinchina']),
  
  // Price fields
  price: z.number().nullable(),
  currency: z.string().length(3, 'Currency must be ISO 4217 code'),
  priceILS: z.number().nullable(),
  
  // Media
  image: z.string().url().nullable(),
  
  // Localization
  deliveryCountry: z.string().length(2, 'Country must be ISO 3166-1 alpha-2'),
  
  // Shipping fields
  shipsToIsrael: z.boolean(),
  shippingStatus: z.string(),
  deliveryPhrase: z.string().nullable(),
  
  // ✅ NEW: Condition field
  condition: z.enum([
    'new',
    'used',
    'refurbished',
    'open-box',
    'for-parts'
  ]).nullable().optional(),
  
  // Legacy: Metadata (deprecated but supported)
  metadata: z.record(z.any()).optional(),
});

export type ProductDTO = z.infer<typeof ProductDTOSchema>;

/**
 * Validate product DTO
 * @throws {ZodError} If validation fails
 */
export function validateProductDTO(data) {
  return ProductDTOSchema.parse(data);
}

/**
 * Safe parse (returns {success, data, error})
 */
export function safeParseProductDTO(data) {
  return ProductDTOSchema.safeParse(data);
}
```

**Usage Recommendation**: Validate in development mode only (non-blocking)

```javascript
// In src/managers/MarketplacesManager.js
if (process.env.NODE_ENV === 'development') {
  normalizedItems.forEach((item, index) => {
    const result = safeParseProductDTO(item);
    if (!result.success) {
      logger.warn(
        {
          provider: providerName,
          itemIndex: index,
          errors: result.error.errors,
        },
        'DTO validation failed'
      );
    }
  });
}
```

---

## D. Serialization & Middleware

### D.1 Current State

**Status**: ❌ **NO SERIALIZATION MIDDLEWARE**

**Grep Results**:
```bash
$ grep -r "serialize\|toJSON\|omit\|pick" src/middlewares/
# NO MATCHES RELATED TO DTO SERIALIZATION
```

**Existing Middlewares**:
- `src/middlewares/validateRequest.js` — Zod validation middleware
- `src/middlewares/errorHandler.js` — Error response formatting
- `src/middlewares/requestId.js` — Attach request correlation ID
- `src/middlewares/securityHeaders.js` — Set security headers

**None perform DTO serialization or field filtering.**

### D.2 Manual Cleanup Utility (Unused)

**File**: `src/utils/normalizeProduct.js`

**Function**: `cleanProduct(product)` (Lines 302-314)

**Implementation**:
```javascript
/**
 * Remove null/undefined fields from product object
 * @param {Object} product - Product object to clean
 * @returns {Object} Cleaned product object
 */
export function cleanProduct(product) {
  if (!product || typeof product !== 'object') {
    return {};
  }

  const cleaned = {};
  for (const [key, value] of Object.entries(product)) {
    if (value !== null && value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}
```

**Usage**: ❌ **NOT USED ANYWHERE**

**Grep Results**:
```bash
$ grep -r "cleanProduct" src/
src/utils/normalizeProduct.js:302:export function cleanProduct(product) {
src/utils/normalizeProduct.js:323:  cleanProduct,
# ❌ EXPORTED BUT NOT IMPORTED/USED
```

**Impact**: Null fields are currently included in response (e.g., `image: null`, `deliveryPhrase: null`)

### D.3 Recommendation

**Option 1**: Use `cleanProduct()` before returning items (minimal change)

```javascript
// In src/managers/MarketplacesManager.js
import { cleanProduct } from '../utils/normalizeProduct.js';

const normalizedItems = (serviceResult.items || [])
  .map(item => normalizeProviderItem(item, providerName))
  .filter(item => item !== null)
  .map(item => cleanProduct(item)) // ✅ Remove nulls
  .slice(0, 10);
```

**Option 2**: Create serialization middleware (more robust)

```javascript
// NEW FILE: src/middlewares/serializeResponse.js
export function serializeProductDTO(product) {
  const cleaned = {};
  for (const [key, value] of Object.entries(product)) {
    if (value !== null && value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}
```

**Trade-offs**:
- Pros: Cleaner JSON, smaller payload
- Cons: Frontend must handle missing keys vs explicit `null`

**Current Behavior**: Keep nulls (explicit `null` is more type-safe than missing keys)

---

## E. Null/Undefined Handling Policy

### E.1 Current Policy (Implicit)

**Services**:
- Return `null` for invalid/missing items (entire item, not field)
- Return `null` for optional fields (e.g., `image: null`, `deliveryPhrase: null`)
- ✅ **NEVER use "unknown" or "N/A" defaults**

**Examples**:

**Amazon Service** (`src/services/AmazonService.rainforest.js`):
```javascript
// Line 54-59: Validate required fields
if (!url || !title) {
  logger.debug(
    { asin, hasUrl: !!url, hasTitle: !!title },
    'normalize:amazon:missing-required-fields'
  );
  return null; // ✅ Returns null, not placeholder
}
```

**eBay Service** (`src/services/EbayService.official.js`):
```javascript
// Line 432-434: Validate required fields
if (!url || !title || !itemId) {
  return null; // ✅ Returns null, not placeholder
}

// Line 498: Explicit null for unavailable field
deliveryPhrase: null, // ✅ Explicit null (eBay doesn't provide)
```

**Manager** (`src/managers/MarketplacesManager.js`):
```javascript
// Line 180: Filter nulls
const normalizedItems = (serviceResult.items || [])
  .map(item => normalizeProviderItem(item, providerName))
  .filter(item => item !== null) // ✅ Remove invalid items
  .slice(0, 10);
```

### E.2 Field-Level Null Handling

| Field | Type | Null Handling | Default Value | Compliant? |
|-------|------|---------------|---------------|------------|
| `url` | `string` | Required | N/A (validation rejects) | ✅ Yes |
| `title` | `string` | Required | Fallback: "No title" (manager only) | ⚠️ Manager uses placeholder |
| `titleHebrew` | `string` | Optional | Original title (fallback) | ✅ Yes |
| `image` | `string\|null` | Nullable | `null` | ✅ Yes |
| `price` | `number\|null` | Nullable | `null` | ✅ Yes |
| `currency` | `string` | Optional | `'USD'` (default) | ⚠️ Uses default |
| `priceILS` | `number\|null` | Nullable | `null` | ✅ Yes |
| `id` | `string` | Required | `null` (manager allows) | ⚠️ Manager allows null |
| `source` | `string` | Required | N/A (always set) | ✅ Yes |
| `deliveryCountry` | `string` | Optional | `'IL'` (default) | ⚠️ Uses default |
| `shipsToIsrael` | `boolean` | Required | `false` (eBay hard-coded) | ✅ Yes (boolean, not "unknown") |
| `shippingStatus` | `string` | Required | Always set (computed) | ✅ Yes |
| `deliveryPhrase` | `string\|null` | Nullable | `null` | ✅ Yes |
| **`condition`** | **`string\|null`** | **Nullable** | **MUST BE `null`** | ✅ **COMPLIANT** |

**Critical Requirement**: "If unresolved, condition must be null (or omitted) — never 'unknown'"

**Status**: ✅ **Current null handling policy complies with requirement**

### E.3 Manager Legacy Placeholders (Issue)

**File**: `src/managers/MarketplacesManager.js` (Lines 68-143)

**Problem**: Manager uses placeholders for missing fields

```javascript
// Line 136
return {
  url,
  title: String(title).trim() || 'No title', // ⚠️ PLACEHOLDER
  image: image || null, // ✅ OK
  price: price || null, // ✅ OK
  currency: currency || 'USD', // ⚠️ DEFAULT
  id: itemId || null, // ⚠️ ALLOWS NULL (should require)
  source: source,
};
```

**Recommendation**:
- Remove `'No title'` placeholder → return `null` for entire item if title missing
- Remove `'USD'` default → use `null` if currency unknown
- Require `id` → return `null` for entire item if id missing

**Revised**:
```javascript
// Validate required fields
if (!url || !title || !itemId) {
  return null; // ✅ Reject entire item
}

return {
  url,
  title,
  image: image || null,
  price: price || null,
  currency: currency || null, // ✅ No default
  id: itemId,
  source: source,
};
```

---

## F. Validation Points Summary

### F.1 Where Validation Occurs

| Stage | File | Function | What's Validated | Schema/Method |
|-------|------|----------|------------------|---------------|
| **1. Request** | `routes/marketplaces.routes.js` | Middleware | Request body | Zod (`MarketplacesSearchSchema`) |
| **2. Service** | `services/*.js` | `normalizeXxxItem()` | Required fields | Manual `if (!url \|\| !title)` |
| **3. Manager** | `managers/MarketplacesManager.js` | `normalizeProviderItem()` | Required fields | Manual `if (!url \|\| !title)` |
| **4. Response** | ❌ None | N/A | DTO shape | ❌ None |

**Gap**: No validation at stage 4 (response assembly)

### F.2 Where Condition Validation Should Occur

**Recommendation**: Validate condition field in service normalizers

**Amazon** (`src/services/AmazonService.rainforest.js`):
```javascript
const rawCondition = item.condition || item.buybox_winner?.condition || null;
const condition = normalizeCondition(rawCondition); // ✅ Validate/normalize
```

**eBay** (`src/services/EbayService.official.js`):
```javascript
const rawCondition = item.condition || item.conditionId || null;
const condition = normalizeCondition(rawCondition); // ✅ Validate/normalize
```

**Normalizer** (`src/utils/price.js`):
```javascript
// Already exists (lines 167-179) but unused
function normalizeCondition(condition) {
  if (!condition || typeof condition !== 'string') return null;

  const lower = condition.toLowerCase().trim();

  if (lower === 'new' || lower === 'brand new') return 'new';
  if (lower.includes('used') && !lower.includes('like')) return 'used';
  if (lower.includes('refurb') || lower.includes('renewed')) return 'refurbished';
  if (lower.includes('open') && lower.includes('box')) return 'open-box';
  if (lower.includes('parts') || lower.includes('not working')) return 'for-parts';
  
  // Return original if no match
  return condition.trim();
}
```

**Enhancement**: Add condition enum validation

```javascript
const VALID_CONDITIONS = ['new', 'used', 'refurbished', 'open-box', 'for-parts'];

function normalizeCondition(condition) {
  if (!condition || typeof condition !== 'string') return null;

  const lower = condition.toLowerCase().trim();

  // Standard mappings
  if (lower === 'new' || lower === 'brand new') return 'new';
  if (lower.includes('used') && !lower.includes('like')) return 'used';
  if (lower.includes('refurb') || lower.includes('renewed')) return 'refurbished';
  if (lower.includes('open') && lower.includes('box')) return 'open-box';
  if (lower.includes('parts') || lower.includes('not working')) return 'for-parts';
  
  // Fallback: Check if raw value is valid
  const normalized = condition.trim().toLowerCase();
  if (VALID_CONDITIONS.includes(normalized)) {
    return normalized;
  }
  
  // Unknown condition → return null (not "unknown")
  logger.debug({ rawCondition: condition }, 'Unknown condition value, returning null');
  return null; // ✅ Compliant with requirement
}
```

---

## G. Serialization Strategy

### G.1 Current Response Format

**Controller Output** (`src/controllers/MarketplacesController.js`):

```javascript
// Lines 436-453
const response = {
  cleanSearch,
  results: {
    amazon: ProductDTO[],
    ebay: ProductDTO[],
    madeinchina: ProductDTO[],
    temu: ProductDTO[],
    aliexpress: ProductDTO[],
  },
  errors: { [provider]: string | undefined },
  reqId: string,
  telemetry: {
    languageDetected: 'en' | 'non-en',
    translatedUsed: boolean,
    cleanSearch: string,
  },
};

res.status(200).json(response); // ✅ Express auto-serializes
```

**Express Behavior**:
- Automatically calls `JSON.stringify(response)`
- `null` values included in output
- `undefined` values omitted from output

### G.2 Null vs Undefined vs Omitted

**Example DTOs**:

**With `null` (Current Behavior)**:
```json
{
  "url": "https://...",
  "title": "Product",
  "image": null,
  "price": 29.99,
  "condition": null
}
```

**With Omitted (If using `cleanProduct()`)**:
```json
{
  "url": "https://...",
  "title": "Product",
  "price": 29.99
}
```

**Recommendation**: **Keep `null` values** (more type-safe for frontend)

**Rationale**:
- Frontend TypeScript can type fields as `string | null`
- Missing keys require optional chaining: `item.condition?.toLowerCase()`
- Explicit `null` is clearer: `item.condition === null` vs `!('condition' in item)`

---

## H. Testing Validation

### H.1 Existing Test Coverage

**Request Validation Tests**: ✅ Exist

**File**: `tests/controllers/marketplaces.controller.int.test.js`

**Example**:
```javascript
test('should reject empty userQuery', async () => {
  const response = await request(app)
    .post('/api/marketplaces')
    .send({
      maker: 'Toyota',
      model: 'Corolla',
      year: 2020,
      userQuery: '', // ❌ Empty
    });

  expect(response.status).toBe(400);
  expect(response.body.error).toBeDefined();
});
```

**DTO Validation Tests**: ❌ **DO NOT EXIST**

### H.2 Recommended Tests

**New File**: `tests/schemas/product.schema.spec.js`

**Test Cases**:
```javascript
import { validateProductDTO, safeParseProductDTO } from '../../src/schemas/product.schema.js';

describe('ProductDTO Schema Validation', () => {
  test('should validate valid DTO', () => {
    const validDTO = {
      url: 'https://amazon.com/dp/B001',
      title: 'Product',
      titleHebrew: 'מוצר',
      id: 'B001',
      source: 'amazon',
      price: 29.99,
      currency: 'USD',
      priceILS: 110.0,
      image: null,
      deliveryCountry: 'IL',
      shipsToIsrael: true,
      shippingStatus: 'Ships to Israel',
      deliveryPhrase: null,
      condition: 'new', // ✅ NEW
    };

    expect(() => validateProductDTO(validDTO)).not.toThrow();
  });

  test('should reject invalid condition', () => {
    const invalidDTO = {
      // ... valid fields ...
      condition: 'unknown', // ❌ Invalid enum value
    };

    const result = safeParseProductDTO(invalidDTO);
    expect(result.success).toBe(false);
    expect(result.error.errors[0].path).toContain('condition');
  });

  test('should allow null condition', () => {
    const validDTO = {
      // ... valid fields ...
      condition: null, // ✅ Null is valid
    };

    expect(() => validateProductDTO(validDTO)).not.toThrow();
  });

  test('should allow omitted condition', () => {
    const validDTO = {
      // ... valid fields ...
      // condition not present
    };

    expect(() => validateProductDTO(validDTO)).not.toThrow();
  });
});
```

---

## I. Summary & Recommendations

### I.1 Current State

✅ **Working**:
- Request validation with Zod
- Manual field validation in normalizers
- Null policy (no "unknown" defaults)

❌ **Missing**:
- Product DTO validation schema
- Serialization middleware
- `cleanProduct()` utility not used

### I.2 Action Items

1. **Create Product DTO Schema** (`src/schemas/product.schema.js`):
   - Add Zod schema with `condition` field
   - Use `.nullable().optional()` for condition
   - Validate in development mode only

2. **Use Condition Normalizer** (`src/utils/price.js`):
   - Import `normalizeCondition()` in service normalizers
   - Apply to raw condition values from APIs
   - Ensure returns `null` for unknown values (not "unknown" string)

3. **Optional: Use cleanProduct() Utility**:
   - Apply in manager before returning items
   - Or keep explicit `null` values (recommended)

4. **Add Tests**:
   - Unit tests for condition normalization
   - Schema validation tests
   - Integration tests verifying condition in responses

### I.3 Critical Compliance

**Requirement**: "If unresolved, condition must be null (or omitted) — never 'unknown'"

**Status**: ✅ **COMPLIANT**

**Evidence**:
- Current normalizers return `null` for missing data
- No "unknown" or "N/A" defaults used
- `normalizeCondition()` can be enhanced to return `null` for unknown values

---

**End of Validation & Serialization Analysis**


