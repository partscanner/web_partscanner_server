# Backend Architecture

**Language:** JavaScript (ES Modules)  
**Architecture style:** Routes → Controller → (Manager) → Services  
**Scope:** `/api/gov`, `/api/marketplaces`

## Purpose

This document describes the simplified backend architecture and the responsibilities of each layer. It focuses on predictable structure, clear separation of concerns, and a single, consistent way to build and use `cleanSearch` for marketplace queries.

This is the **single source of truth** for architectural decisions in this project.

## High-level Overview

The application is organized in four layers:

### Routes
Defines HTTP endpoints and forwards the request to a controller. No business logic lives here.

### Controllers
Validates incoming data and orchestrates the flow. When the orchestration is small, the controller interacts directly with services; when it is substantial, the controller delegates to a manager.

### Managers (optional per feature)
Encapsulates larger business processes that do not belong to controllers or services. Coordinates multiple services and utilities to produce a consolidated result.

### Services
Performs external I/O only (HTTP calls to third-party APIs or database access). Services are unaware of domain orchestration; they receive already-prepared inputs and return raw or lightly parsed results.

Utilities, DTOs, config, and middlewares support these layers but do not change the flow.

---

## Endpoints

### POST /api/gov

**Purpose:** Vehicle lookup by license plate or VIN.

**HTTP Method:** `POST` (maintained for backward compatibility with existing consumers)

**Request body:**
```json
{
  "plateOrVin": "string"
}
```

**Response:** Returns the existing vehicle DTO. The public contract remains unchanged.

### POST /api/marketplaces

**Purpose:** Search marketplaces for parts using vehicle attributes and user query.

**HTTP Method:** `POST` (maintained for backward compatibility with existing consumers)

**Request body:**
```json
{
  "maker": "string",
  "model": "string", 
  "year": "string",
  "subModel": "string (optional)",
  "engine": "string",
  "userQuery": "string"
}
```

**Response shape:** Aggregated results per marketplace, the final `cleanSearch`, errors per source, and telemetry. The response format preserves the current shape for backward compatibility.

---

## CleanSearch

`cleanSearch` is the **only string** sent to marketplace services. It follows a single canonical format:

### Canonical Format

```
Maker Model Year Submodel userQuery Engine
```

**Rules:**
- All fields are space-delimited
- `Submodel` is optional; when absent, it is omitted entirely (not replaced with placeholder)
- `userQuery` **must always appear in English**
- Normalization (trimming, collapsing multiple spaces into single spaces) is handled by utilities to ensure consistent format

### Examples

With submodel:
```
KIA SPORTAGE 2017 LX rear brake pads G4FJ
```

Without submodel:
```
KIA SPORTAGE 2017 rear brake pads G4FJ
```

**Important:** The examples above are conceptual. The actual format is determined by the utility functions, not manual string concatenation.

---

## Language Handling

A utility function determines whether `userQuery` is in English. The outcome is a **boolean** value (`isEnglish`).

### Detection Flow

1. Call `isEnglish(userQuery)` utility → returns `true` or `false`
2. **If `true`:** Processing continues using the original `userQuery` unchanged
3. **If `false`:** Translation is applied **only to `userQuery`**. The rest of the vehicle fields remain as provided.

### Translation Service

- Translations rely on a **dedicated translation service** (Google Translate in later configuration)
- **OpenAI is not part of this architecture** and must not be used for translation or search term extraction
- An optional local dictionary or cache may short-circuit translation when a known mapping exists

### Critical Rule

**No OpenAI anywhere in the translation or cleanSearch pipeline.**

---

## Marketplaces

### Active Marketplaces

The following marketplaces are **active** in this phase:
- **Amazon**
- **eBay**
- **Made-in-China**

### Inactive Marketplaces

Other marketplaces (AliExpress, Temu, etc.) remain present in the codebase but are **disabled through configuration flags**. They are not called during aggregation.

### Service Contract

- Each marketplace service consumes **only `cleanSearch`** (the canonical English string)
- Each service returns its own set of items or an error value
- Aggregation occurs in the manager
- The response maintains separate results collections and an errors map keyed by marketplace name

---

## Telemetry

Telemetry is included in the `/api/marketplaces` response to aid observability and debugging.

### Required Fields

```json
{
  "languageDetected": "en" | "non-en",
  "translatedUsed": boolean,
  "cleanSearch": "string"
}
```

**Field Descriptions:**

- **`languageDetected`**: Either `"en"` or `"non-en"`, derived from the `isEnglish()` utility check
- **`translatedUsed`**: Boolean indicating whether translation (or dictionary/cache lookup) was used
- **`cleanSearch`**: The final search string that was sent to all marketplaces

---

## Errors and Validation

### Input Validation

Requests to `/api/marketplaces` must include required fields for vehicle identity (`maker`, `model`, `year`, `engine`) and `userQuery`.

### Translation Failures

**If translation is required and the translation service is unavailable or fails:**

- Return **HTTP 503 Service Unavailable**
- Include a clear error message indicating translation service failure
- **Do not** use placeholder fallbacks or proceed with non-English queries

### Marketplace Failures

- Marketplace failures are reported per source inside an `errors` object
- Other marketplaces may still succeed and return results
- Individual marketplace errors do not fail the entire request

---

## Responsibilities per Layer

### Routes

- Defines the path and HTTP method
- Delegates immediately to a controller
- **Avoids validation or business logic**

### Controllers

- Validates essential input (schema validation)
- Determines whether `userQuery` is English using the `isEnglish()` utility
- Optionally checks a local dictionary before invoking translation service when needed
- Delegates to a manager for business orchestration or directly to services for simple flows
- Maps errors to HTTP responses (e.g., 503 for translation failures) without leaking implementation details

### Managers

- Coordinates the construction of `cleanSearch` using utilities
- Calls marketplace services that are enabled by configuration
- Collects results and errors from each marketplace
- Produces the final DTO including telemetry

### Services

- Interacts with **external resources only**
- **Translation service:** receives a non-English `userQuery` and returns an English string
- **Marketplace services:** accept `cleanSearch` and return items or errors
- Services remain **stateless** regarding domain decisions

### Utilities

- **Language utility:** provides boolean detection (`isEnglish()`) for English vs. non-English
- **CleanSearch utility:** assembles the canonical `cleanSearch` string and applies normalization (trimming, collapsing spaces)
- **Dictionary utility (optional):** offers a lightweight non-network path for known translations

---

## Configuration & Feature Flags

Marketplace availability is set through configuration, enabling gradual rollout and simple toggling per environment.

**Disabled marketplaces:**
- Remain present in the codebase
- Are skipped during aggregation
- Can be re-enabled via configuration without code changes

---

## Data Contracts

### /api/gov
Unchanged; returns the established DTO for vehicle data.

### /api/marketplaces

Returns:
- `cleanSearch`: the canonical English search string
- `results`: object with results per marketplace (keyed by marketplace name)
- `errors`: object for per-source failures (keyed by marketplace name)
- `telemetry`: object with `languageDetected`, `translatedUsed`, and `cleanSearch`

---

## Module System

**JavaScript ES Modules** is the project standard.

- All files use `import`/`export` syntax
- No CommonJS (`require`/`module.exports`)
- Migration from CommonJS to ES Modules is part of this refactor

---

## Migration Notes

### Removed from Architecture

The following are **not part of this architecture** and will be removed:

- OpenAI service, adapters, and managers
- OpenAI prompts and related utilities
- Tests that depend on OpenAI functionality

### Preserved Patterns

- JavaScript is used throughout with ES Modules
- Utilities keep normalization concerns out of controllers and services
- Ensures a uniform `cleanSearch` across all call sites

---

## Non-Goals (Current Phase)

The following are explicitly **out of scope** for this phase:

- Detailed configuration of Google Translation (versioning, quotas, credentials, caching, or retry strategies)
- Per-marketplace regional or currency normalization
- Strong typing or TypeScript migration
- Changing HTTP verb semantics for existing consumers (although the target model favors GET with filters in future phases)

---

## Outcome

The system centers on a single, predictable artifact (`cleanSearch`) and a clear routing of responsibilities:

- **Controllers remain small** and focused on orchestration
- **Managers carry business orchestration** when necessary
- **Services focus solely on external calls**
- **Language handling is deterministic and isolated**
- **Translation affects only `userQuery`**
- **Marketplace integrations consume a uniform, English `cleanSearch`**

This architecture enables maintainability, testability, and clear separation of concerns across the backend.

