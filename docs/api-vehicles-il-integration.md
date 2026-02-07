# Israeli Government Vehicle API Integration

## Overview

This document provides a complete guide to how the Israeli Government Vehicle API (data.gov.il) is integrated into this codebase. The integration allows querying vehicle information by Israeli license plate number from the government's open data platform.

The integration is designed with a clean layered architecture:
- **Routes Layer**: HTTP endpoint mapping and request validation
- **Controller Layer**: Request orchestration and response formatting  
- **Service Layer**: Business logic and DTO mapping
- **Client Layer**: Raw HTTP calls to the external API

---

## External API Details

### Base Information

**API Provider**: Israeli Government Open Data Platform (data.gov.il)

**Base URL**: `https://data.gov.il/api/3/action/datastore_search`

**API Type**: Public open data API (no authentication required)

**HTTP Method**: GET

**Query Mechanism**: URL query parameters with JSON-encoded filters

### Endpoint Details

The API uses a single endpoint with different resource IDs to query different datasets:

```
GET https://data.gov.il/api/3/action/datastore_search
```

**Query Parameters**:
- `resource_id`: The dataset resource identifier (determines which vehicle database to query)
- `filters`: JSON-encoded filter object containing search criteria
- `limit`: Maximum number of results to return (typically set to 1)

**Example Request**:
```
GET https://data.gov.il/api/3/action/datastore_search?resource_id=053cea08-09bc-40ec-8f7a-156f0677aff3&filters={"mispar_rechev":1234567}&limit=1
```

---

## Two Query Types (Dataset Strategies)

The integration supports querying two different government datasets, implementing an intelligent fallback mechanism:

### Query Type 1: Active Vehicles Dataset (Primary)

**Purpose**: Query currently registered and active vehicles

**Resource ID**: `053cea08-09bc-40ec-8f7a-156f0677aff3` (default)

**Configuration**: 
- Environment variable: `GOV_RESOURCE_ID_ACTIVE` or `GOV_RESOURCE_ID`

**Input Parameters**:
- `carNumber` (string): Israeli license plate number (7-8 digits)

**Request Construction**:
```javascript
const filters = JSON.stringify({
  mispar_rechev: sanitizedNumber  // License plate as number
});

const queryParams = new URLSearchParams({
  resource_id: activeResourceId,
  filters: filters,
  limit: 1
});
```

**Response Structure** (success):
```json
{
  "success": true,
  "result": {
    "records": [
      {
        "mispar_rechev": "1234567",
        "tozeret_cd": "12",
        "tozeret_nm": "TOYOTA",
        "shem_tozeret": "TOYOTA",
        "kinuy_mishari": "TOYOTA COROLLA",
        "shnat_yitzur": "2016",
        "tzeva_rechev": "לבן",
        "misgeret": "JTDBU4EE9B9123456",
        "degem_manoa": "2ZR-FE"
      }
    ]
  }
}
```

**Key Response Fields**:
- `mispar_rechev`: Vehicle license number
- `tozeret_nm`: Manufacturer name (used as primary make field)
- `kinuy_mishari`: Commercial vehicle name (contains make + model)
- `shnat_yitzur`: Manufacturing year
- `tzeva_rechev`: Vehicle color (in Hebrew)
- `misgeret`: VIN (chassis number)
- `degem_manoa`: Engine model

**When to Use**: This is the primary query attempted for every request.

---

### Query Type 2: Inactive Vehicles Dataset (Fallback)

**Purpose**: Query historical data for vehicles no longer actively registered

**Resource ID**: Configured via environment variable

**Configuration**: 
- Environment variable: `GOV_RESOURCE_ID_INACTIVE_WITH_DATA`
- Optional: Only used if configured

**Input Parameters**:
- Same as Query Type 1: `carNumber` (string)

**Request Construction**:
- Identical to Query Type 1, but uses different resource_id

**Response Structure**:
- Same structure as Query Type 1

**Fallback Logic**:
1. First, query the Active Vehicles Dataset
2. If no records are returned AND inactive resource ID is configured
3. Then, query the Inactive Vehicles Dataset
4. Return whichever dataset has records, or empty if both are empty

**When to Use**: 
- Automatically used as fallback when active dataset returns no results
- Useful for historical lookups or vehicles taken off the road

---

## Internal Data Flow

### Request Flow Diagram

```
HTTP Request
   ↓
[Route Layer] /api/gov/vehicle/:carNumber
   ↓ (with validation middleware)
[Controller Layer] GovController.getVehicle()
   ↓ (orchestration)
[Service Layer] GovService.getVehicle()
   ↓ (business logic)
[Client Layer] gov.client.searchVehicle()
   ↓ (HTTP calls with retries/circuit breaker)
Government API (Active Dataset)
   ↓ (if empty, fallback)
Government API (Inactive Dataset)
   ↓
[Service Layer] mapToVehicleDTO()
   ↓
[Controller Layer] HTTP Response (200/404/error)
```

### Step-by-Step Flow for Each Query Type

#### Common Flow (Both Query Types)

1. **HTTP Request Arrives** at `/api/gov/vehicle/:carNumber`
   - Example: `GET /api/gov/vehicle/1234567`

2. **Validation Middleware** (`src/middlewares/validation.js`)
   - Validates `carNumber` using `GovVehicleSchema`
   - Must be 7-8 digits, numeric only
   - Returns 400 if validation fails

3. **Controller Receives Validated Input** (`src/controllers/GovController.js`)
   - Extracts `{ carNumber }` from `req.params`
   - Calls `GovService.getVehicle({ carNumber })`
   - Handles success (200) or not found (404)

4. **Service Layer** (`src/services/GovService.js`)
   - Calls `GovClientSearchVehicle(carNumber)`
   - Processes raw response
   - Maps to standardized VehicleDTO
   - Returns `{ vehicle, telemetry }`

5. **Client Layer - Active Dataset Query** (`src/clients/gov.client.js`)
   - Sanitizes input: strips non-digits, converts to number
   - Builds query with active resource ID
   - Makes HTTP GET request with retries and circuit breaker
   - Parses JSON response

6. **Fallback Decision**
   - If active dataset returns records → return immediately
   - If active dataset returns empty AND inactive resource configured → proceed to step 7
   - If inactive not configured → return empty

7. **Client Layer - Inactive Dataset Query** (if needed)
   - Same query structure as active
   - Uses inactive resource ID
   - Returns whichever has data

8. **Service Layer - DTO Mapping** (`src/services/GovService.js`)
   - Extracts first record from results
   - Calls `mapToVehicleDTO()` with record and requested carNumber
   - Uses `normalizeMakeModel()` utility for manufacturer/model parsing

9. **Controller Returns Response**
   - 200 OK: Returns VehicleDTO as JSON
   - 404 Not Found: Returns `{ error: "Vehicle not found" }`
   - 503/500: Returns error details via error handler middleware

---

## Error Handling

### Validation Errors (400)

**When**: Invalid license plate format
- Too short (< 7 digits)
- Too long (> 8 digits)
- Contains non-numeric characters

**Response**:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request parameters",
    "details": {
      "errors": [
        {
          "field": "carNumber",
          "message": "Car number must be at least 7 digits"
        }
      ]
    }
  }
}
```

### Not Found (404)

**When**: Valid request but vehicle not found in either dataset

**Response**:
```json
{
  "error": "Vehicle not found"
}
```

### Timeout Errors (503)

**When**: Government API doesn't respond within timeout (default 10 seconds)

**Handled by**: Client layer with retry logic (2 retries by default)

**Response**: AppError with code `UPSTREAM_ERROR`

### Circuit Breaker Open (503)

**When**: Too many consecutive failures to government API

**Purpose**: Prevents overwhelming the external service

**Response**: AppError with `SERVICE_UNAVAILABLE` and reason `circuit_breaker_open`

### Server Errors (500/503)

**When**: 
- Government API returns 5xx status
- Unexpected internal errors

**Response**: AppError with appropriate status and error details

---

## Data Transformation and Normalization

### VehicleDTO Structure

All successful lookups return this standardized DTO:

```typescript
{
  licenseNumber: string | null,
  manufacturer: string | null,
  model: string | null,
  year: number | null,
  color: string | null,
  vin: string | null,
  engine: string | null
}
```

### Make/Model Normalization

The `normalizeMakeModel` utility (`src/utils/normalizeMakeModel.js`) handles:

**Problem**: Government API returns manufacturer in both fields
- `tozeret_nm`: "TOYOTA"
- `kinuy_mishari`: "TOYOTA COROLLA"

**Solution**: 
1. Use `tozeret_nm` as manufacturer
2. Strip redundant manufacturer prefix from `kinuy_mishari` for model
3. Result: manufacturer="TOYOTA", model="COROLLA"

**Hebrew to English Translation**:
- Maps common Hebrew manufacturer names to English
- Example: "קיה" → "KIA", "טויוטה" → "TOYOTA"

**Edge Cases**:
- Handles missing fields gracefully (returns null)
- Handles non-numeric years (returns null)
- Collapses multiple spaces
- Removes leading separators after prefix removal

### Privacy Protection

**VIN Masking in Logs**: 
- Full VIN stored in DTO
- Only first 4 characters logged: `"JTDB****"`
- Prevents sensitive data leakage in logs

---

## Configuration and Environment Variables

### Required Environment Variables

| Variable | Purpose | Default | Required |
|----------|---------|---------|----------|
| `GOV_API_BASE_URL` | Base URL for government API | `https://data.gov.il/api/3/action/datastore_search` | Yes |
| `GOV_RESOURCE_ID` | Primary active vehicles dataset ID | `053cea08-09bc-40ec-8f7a-156f0677aff3` | Yes |

### Optional Environment Variables

| Variable | Purpose | Default |
|----------|---------|---------|
| `GOV_RESOURCE_ID_ACTIVE` | Override for active dataset ID | Falls back to `GOV_RESOURCE_ID` |
| `GOV_RESOURCE_ID_INACTIVE_WITH_DATA` | Inactive/historical vehicles dataset ID | None (feature disabled) |
| `GOV_API_TIMEOUT_MS` | Request timeout in milliseconds | `10000` (10 seconds) |
| `GOV_API_RETRIES` | Number of retry attempts | `2` |
| `GOV_API_BASE_DELAY_MS` | Initial retry delay | `1000` (1 second) |
| `GOV_API_ENABLED` | Enable/disable service | `true` |

### Configuration Loading

Configuration is loaded in `src/config/gov.config.js`:

```javascript
export const govConfig = {
  baseURL: process.env.GOV_API_BASE_URL || 'https://data.gov.il/api/3/action/datastore_search',
  resourceId: process.env.GOV_RESOURCE_ID || '053cea08-09bc-40ec-8f7a-156f0677aff3',
  timeoutMs: Number(process.env.GOV_API_TIMEOUT_MS) || 10000,
  retries: Number(process.env.GOV_API_RETRIES) || 2,
  baseDelayMs: Number(process.env.GOV_API_BASE_DELAY_MS) || 1000,
  enabled: process.env.GOV_API_ENABLED !== 'false',
};
```

**Fail-Fast Validation**: 
- Application startup fails if required variables are missing
- Prevents runtime errors from misconfiguration

---

## Key Files and Modules

### Routes Layer
- **`src/routes/gov.routes.js`**: HTTP endpoint definitions
  - `GET /vehicle/:carNumber` → `GovController.getVehicle`

### Controller Layer  
- **`src/controllers/GovController.js`**: Request orchestration
  - Translates HTTP concerns to service calls
  - Maps service results to HTTP responses

### Service Layer
- **`src/services/GovService.js`**: Business logic
  - `getVehicle()`: Main lookup function
  - `mapToVehicleDTO()`: Response transformation
  - `createTelemetry()`: Performance metrics

### Client Layer
- **`src/clients/gov.client.js`**: HTTP client
  - `searchVehicle()`: External API calls
  - Retry logic, circuit breaker, timeout handling
  - Active/inactive dataset fallback logic

### Utilities
- **`src/utils/normalizeMakeModel.js`**: Make/model parsing
  - Hebrew to English translation
  - Redundant prefix removal
  - Whitespace normalization

### Validation
- **`src/schemas/gov.schema.js`**: Input validation using Zod
  - `GovVehicleSchema`: License plate format rules

### Configuration
- **`src/config/gov.config.js`**: Environment variable loading
  - Centralized configuration object
  - Default values and validation

---

## Strengths and Best Practices

### ✅ Architectural Strengths

1. **Clean Layered Architecture**
   - Clear separation: Routes → Controllers → Services → Clients
   - Each layer has single responsibility
   - Easy to test each layer independently

2. **Comprehensive Error Handling**
   - Typed errors using `AppError` class
   - Proper HTTP status code mapping
   - Circuit breaker prevents cascading failures

3. **Resilience Patterns**
   - Automatic retries with exponential backoff
   - Configurable timeouts
   - Circuit breaker for external API
   - Graceful degradation (active → inactive fallback)

4. **Privacy and Security**
   - VIN masking in logs
   - Input sanitization (strips non-digits)
   - Validation at the edge (route level)

5. **Observability**
   - Structured logging with correlation IDs
   - Telemetry data (latency, success/failure)
   - Detailed debug logs for troubleshooting

6. **Data Normalization**
   - Standardized VehicleDTO output
   - Hebrew to English translation
   - Handles API quirks (redundant manufacturer prefixes)

7. **Configuration Management**
   - Environment-based configuration
   - Sensible defaults
   - Fail-fast validation

8. **Testing**
   - Unit tests for services (business logic)
   - Contract tests for controllers (HTTP layer)
   - Mocked dependencies for isolation

---

## Limitations and Considerations

### ⚠️ Current Limitations

1. **No Caching**
   - Every request hits the external API
   - Could add Redis/memory cache for frequently queried plates
   - Would reduce latency and API load

2. **Single Record Assumption**
   - Always takes first record from results
   - License plates should be unique, but edge cases possible

3. **Hebrew Color Field**
   - Color (`tzeva_rechev`) remains in Hebrew
   - Could translate to English like manufacturers

4. **No Batch Queries**
   - Only supports single vehicle lookup
   - Would need separate endpoint for multiple plates

5. **Fixed Fallback Order**
   - Always tries active first, then inactive
   - Could be smarter (e.g., check registration status)

6. **No VIN Direct Lookup**
   - Only supports license plate queries
   - VIN lookup would require different API endpoint or dataset

### 🔍 Technical Debt

1. **Resource ID Management**
   - Resource IDs are hardcoded strings
   - Government may change IDs without notice
   - Consider periodic validation or monitoring

2. **Response Format Assumptions**
   - Tightly coupled to current API response structure
   - Breaking changes in API would require code updates
   - Could add response schema validation

3. **Limited Field Extraction**
   - Only extracts subset of available fields
   - Government API may provide more vehicle data
   - Consider exposing more fields if needed

---

## Recommendations for Reuse in WhatsApp Chatbot

### Essential Setup Steps

1. **Install Dependencies**
   ```bash
   npm install zod  # For input validation
   ```

2. **Copy Required Files**
   - Core: `src/clients/gov.client.js`, `src/services/GovService.js`
   - Utils: `src/utils/normalizeMakeModel.js`, `src/utils/http.js`
   - Config: `src/config/gov.config.js`
   - Errors: `src/errors/AppError.js`

3. **Set Environment Variables**
   ```env
   GOV_API_BASE_URL=https://data.gov.il/api/3/action/datastore_search
   GOV_RESOURCE_ID=053cea08-09bc-40ec-8f7a-156f0677aff3
   GOV_RESOURCE_ID_INACTIVE_WITH_DATA=<optional-inactive-resource-id>
   GOV_API_TIMEOUT_MS=10000
   GOV_API_RETRIES=2
   ```

### Integration with WhatsApp Bot

**Scenario**: User sends license plate via WhatsApp message

```javascript
// Example WhatsApp bot integration
async function handleWhatsAppMessage(message) {
  const carNumber = extractLicensePlate(message.text);
  
  if (!carNumber) {
    return sendWhatsAppMessage(message.from, "אנא שלח מספר רישוי תקין (7-8 ספרות)");
  }
  
  try {
    // Use the government API service
    const result = await GovService.getVehicle({ carNumber });
    
    if (result.vehicle) {
      const response = formatVehicleMessage(result.vehicle);
      return sendWhatsAppMessage(message.from, response);
    } else {
      return sendWhatsAppMessage(message.from, "רכב לא נמצא במאגר משרד הרישוי");
    }
  } catch (error) {
    logger.error({ error, carNumber }, 'whatsapp-vehicle-lookup-failed');
    return sendWhatsAppMessage(message.from, "שגיאה בחיפוש הרכב. אנא נסה שוב מאוחר יותר.");
  }
}

function formatVehicleMessage(vehicle) {
  return `
🚗 מצאתי את הרכב:

📋 מספר רישוי: ${vehicle.licenseNumber}
🏭 יצרן: ${vehicle.manufacturer}
🚙 דגם: ${vehicle.model}
📅 שנה: ${vehicle.year}
🎨 צבע: ${vehicle.color || 'לא ידוע'}

האם תרצה לחפש חלפים לרכב זה?
  `.trim();
}
```

### Suggested Enhancements for WhatsApp Context

1. **Add Caching**
   - WhatsApp users may query same plate multiple times
   - Cache results for 1-24 hours

2. **Add Rate Limiting**
   - Prevent abuse via WhatsApp
   - Limit queries per user per day

3. **Localization**
   - Format responses in Hebrew for Israeli users
   - Consider English support for international users

4. **Conversation Flow**
   - After vehicle lookup, offer to search parts
   - Save vehicle info in user session
   - "Remember" user's vehicles for quick access

5. **Error Messages**
   - User-friendly Hebrew error messages
   - Provide helpful hints for common mistakes

6. **Validation**
   - Accept plates with spaces/dashes (normalize automatically)
   - Fuzzy matching for typos

---

## Testing Examples

### Unit Test (Service Layer)

```javascript
// Test vehicle lookup with mocked client
test('should return valid VehicleDTO for Toyota', async () => {
  const validResponse = {
    success: true,
    result: {
      records: [{
        mispar_rechev: "1234567",
        tozeret_nm: "TOYOTA",
        kinuy_mishari: "TOYOTA COROLLA",
        shnat_yitzur: "2016",
        tzeva_rechev: "לבן",
        misgeret: "JTDBU4EE9B9123456",
        degem_manoa: "2ZR-FE"
      }]
    }
  };

  mockGovClient.searchVehicle.mockResolvedValue(validResponse);
  
  const result = await GovService.getVehicle({ carNumber: "1234567" });
  
  expect(result.vehicle).toEqual({
    licenseNumber: "1234567",
    manufacturer: "TOYOTA",
    model: "COROLLA",
    year: 2016,
    color: "לבן",
    vin: "JTDBU4EE9B9123456",
    engine: "2ZR-FE"
  });
});
```

### Integration Test (HTTP Layer)

```javascript
// Test full HTTP request/response cycle
test('should return 200 with VehicleDTO for valid plate', async () => {
  const response = await request(app)
    .get('/api/gov/vehicle/1234567');

  expect(response.status).toBe(200);
  expect(response.body).toHaveProperty('licenseNumber');
  expect(response.body).toHaveProperty('manufacturer');
  expect(response.body).toHaveProperty('model');
});
```

---

## Summary

This integration provides a robust, production-ready implementation for querying Israeli government vehicle data. The key features are:

- **Two query strategies**: Active vehicles (primary) with fallback to inactive dataset
- **Layered architecture**: Clean separation of concerns
- **Resilience**: Retries, circuit breaker, timeout handling
- **Data quality**: Normalization, validation, and privacy protection
- **Observability**: Comprehensive logging and telemetry

The implementation can be easily adapted to other Node.js backends, including WhatsApp chatbots for auto parts searches.

---

**Document Version**: 1.0  
**Last Updated**: 2025-11-17  
**Maintainer**: Backend Team









