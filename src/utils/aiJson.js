// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file provides AI JSON parsing utilities for OpenAI responses.
// Not needed in the new architecture which uses Google Translate (returns plain strings).

/**
 * AI JSON Utilities - Safe extraction and validation of JSON from OpenAI responses
 *
 * Responsibilities:
 * - Robust JSON extraction from OpenAI API responses (stream & non-stream)
 * - Handle various response formats and edge cases safely
 * - Schema validation integration for structured outputs
 * - Error recovery and fallback strategies for malformed JSON
 * - Support both legacy text responses and new structured outputs
 *
 * Architecture: Utils (stateless helpers)
 * Dependencies: JSON parsing libraries, schema validation
 * Used by: OpenAIManager (response processing)
 *
 * @module utils/aiJson
 */

/**
 * Safely parse JSON from OpenAI API response
 * Handles multiple response formats and provides fallback strategies
 * 
 * @param {Object} response - Raw OpenAI API response
 * @param {string} [response.output_text] - Direct structured output text
 * @param {Array} [response.output] - Array-based response format
 * @param {Object} [response.choices] - Legacy choices-based format
 * @returns {Object} Parse result with success/failure indication
 * @returns {boolean} returns.ok - Whether parsing succeeded
 * @returns {any} [returns.value] - Parsed JSON value if successful
 * @returns {string} [returns.error] - Error message if parsing failed
 * 
 * Response Format Support:
 * - Structured outputs: response.output_text (direct JSON)
 * - Array format: response.output[].content[].text (search and extract)
 * - Legacy format: response.choices[].message.content (text parsing)
 * - String fallback: attempt to extract {...} block via regex
 */
function safeParseAiJson(response) {
  if (!response) {
    return { ok: false, error: 'No response provided' };
  }

  // Check for incomplete GPT-5 responses
  if (response.status === 'incomplete') {
    const reason = response.incomplete_details?.reason || 'unknown';
    return { ok: false, error: `Response incomplete: ${reason}. Consider increasing max_output_tokens.` };
  }

  let textContent = null;

  try {
    // Strategy 1: Responses API output_text (preferred)
    if (response.output_text && typeof response.output_text === 'string') {
      textContent = response.output_text.trim();
    }
    // Strategy 2: GPT-5 output array format (response.output[])
    else if (Array.isArray(response.output)) {
      const chunks = [];
      for (const item of response.output) {
        // Handle message type with content array
        if (item.type === 'message' && Array.isArray(item.content)) {
          for (const c of item.content) {
            if (c.type === 'output_text' && typeof c.text === 'string') {
              chunks.push(c.text);
            }
            // Also check for direct text field
            else if (c.type === 'text' && typeof c.text === 'string') {
              chunks.push(c.text);
            }
          }
        }
        // Handle direct text content in output items
        else if (item.type === 'text' && typeof item.text === 'string') {
          chunks.push(item.text);
        }
        // Handle reasoning output with text
        else if (item.type === 'reasoning' && typeof item.text === 'string') {
          chunks.push(item.text);
        }
      }
      textContent = chunks.join('\n').trim();
    }
    // Strategy 3: Choices format (handles both legacy and reasoning models)
    else if (response.choices && Array.isArray(response.choices) && response.choices[0]) {
      const choice = response.choices[0];
      if (choice.message) {
        // Handle reasoning models (GPT-5): content is array of objects
        if (Array.isArray(choice.message.content) && choice.message.content[0]) {
          const contentItem = choice.message.content[0];
          if (contentItem.type === 'text' && typeof contentItem.text === 'string') {
            textContent = contentItem.text.trim();
          }
        }
        // Handle legacy models: content is direct string
        else if (typeof choice.message.content === 'string') {
          textContent = choice.message.content.trim();
        }
      }
    }
    // Strategy 4: Mock response (for stub mode)
    else if (response.mock && response.output_text) {
      textContent = response.output_text.trim();
    }
    // Strategy 5: Responses API output array format
    else if (response.object === 'response' && Array.isArray(response.output)) {
      // Look for text content in output array
      for (const item of response.output) {
        if (item.type === 'text' && typeof item.text === 'string') {
          textContent = item.text.trim();
          break;
        }
      }
    }

    if (!textContent) {
      return { ok: false, error: 'No text content found in response' };
    }

    // Try direct JSON parse first
    try {
      const parsed = JSON.parse(textContent);
      return { ok: true, value: parsed };
    } catch (directParseError) {
      // Fallback: Extract JSON block using regex
      const jsonMatch = textContent.match(/\{[\s\S]*\}$/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          return { ok: true, value: parsed };
        } catch (regexParseError) {
          return { 
            ok: false, 
            error: `JSON parse failed: ${regexParseError.message}` 
          };
        }
      }

      return { 
        ok: false, 
        error: `No valid JSON found in response: ${directParseError.message}` 
      };
    }
  } catch (error) {
    return { 
      ok: false, 
      error: `Response processing failed: ${error.message}` 
    };
  }
}

/**
 * Validate extracted JSON against provided schema
 * Lightweight validation for OpenAI structured output schemas
 * 
 * @param {Object} jsonData - Extracted JSON data to validate
 * @param {Object} schema - JSON schema for validation
 * @param {string} [schema.name] - Schema name for error reporting
 * @param {Object} schema.schema - Schema definition object
 * @returns {Object} Validation result with detailed feedback
 * @returns {boolean} returns.ok - Whether data passes schema validation
 * @returns {string[]} [returns.errors] - Array of validation error messages
 * 
 * Validation Checks:
 * - Required fields presence
 * - Basic type checking (string, number, boolean, null)
 * - Enum/range constraints where specified
 * - Additional properties when additionalProperties: false
 */
function validateAgainstSchema(jsonData, schema) {
  if (!jsonData || typeof jsonData !== 'object' || !schema || !schema.schema) {
    return { ok: false, errors: ['Invalid data or schema provided'] };
  }

  const errors = [];
  const schemaProps = schema.schema.properties || {};
  const required = schema.schema.required || [];
  const additionalProperties = schema.schema.additionalProperties !== false;

  try {
    // Check required fields
    for (const field of required) {
      if (!(field in jsonData)) {
        errors.push(`Missing required field: ${field}`);
      }
    }

    // Check field types and constraints
    for (const [field, value] of Object.entries(jsonData)) {
      const fieldSchema = schemaProps[field];
      
      if (!fieldSchema) {
        if (!additionalProperties) {
          errors.push(`Additional property not allowed: ${field}`);
        }
        continue;
      }

      // Type validation
      if (fieldSchema.type) {
        const expectedTypes = Array.isArray(fieldSchema.type) ? fieldSchema.type : [fieldSchema.type];
        const actualType = value === null ? 'null' : typeof value;
        
        if (!expectedTypes.includes(actualType)) {
          errors.push(`Field ${field} expected ${expectedTypes.join(' or ')}, got ${actualType}`);
          continue;
        }
      }

      // Number constraints
      if (typeof value === 'number' && fieldSchema.minimum !== undefined) {
        if (value < fieldSchema.minimum) {
          errors.push(`Field ${field} must be >= ${fieldSchema.minimum}, got ${value}`);
        }
      }
      if (typeof value === 'number' && fieldSchema.maximum !== undefined) {
        if (value > fieldSchema.maximum) {
          errors.push(`Field ${field} must be <= ${fieldSchema.maximum}, got ${value}`);
        }
      }

      // String constraints
      if (typeof value === 'string') {
        if (fieldSchema.minLength && value.length < fieldSchema.minLength) {
          errors.push(`Field ${field} must be at least ${fieldSchema.minLength} characters`);
        }
        if (fieldSchema.maxLength && value.length > fieldSchema.maxLength) {
          errors.push(`Field ${field} must be at most ${fieldSchema.maxLength} characters`);
        }
        if (fieldSchema.pattern) {
          const regex = new RegExp(fieldSchema.pattern);
          if (!regex.test(value)) {
            errors.push(`Field ${field} does not match required pattern`);
          }
        }
      }
    }

    return errors.length === 0 
      ? { ok: true } 
      : { ok: false, errors };

  } catch (error) {
    return { ok: false, errors: [`Validation error: ${error.message}`] };
  }
}

/**
 * Extract JSON from text-based OpenAI responses
 * Used for legacy responses without structured output format
 * 
 * @param {string} textContent - Raw text content from OpenAI
 * @param {Object} [options] - Extraction options
 * @param {boolean} [options.strict] - Whether to require perfect JSON formatting
 * @param {boolean} [options.multipleObjects] - Whether to extract multiple JSON objects
 * @returns {Object|Array} Extracted JSON object(s)
 * @throws {Error} When no valid JSON found in text
 * 
 * TODO: Implement text-based JSON extraction with multiple strategies
 */
function extractJsonFromText(textContent, options = {}) {
  const { strict = false, multipleObjects = false } = options;
  
  // TODO: Implement text extraction strategies:
  // 1. Direct JSON.parse() attempt (fastest path)
  // 2. Regex-based JSON object extraction (```json blocks, {})
  // 3. Line-by-line parsing for streaming content
  // 4. Repair common JSON formatting issues (trailing commas, quotes)
  // 5. Multiple object extraction if requested
  // 6. Provide fallback for partial/malformed JSON
  
  throw new Error('Text-based JSON extraction not implemented yet');
}

/**
 * Handle streaming JSON reconstruction
 * Assembles complete JSON from partial streaming chunks
 * 
 * @param {string[]} chunks - Array of streaming text chunks
 * @param {Object} [options] - Streaming options
 * @param {boolean} [options.allowPartial] - Whether to return partial valid objects
 * @returns {Object} Reconstructed JSON object
 * @throws {Error} When streaming JSON cannot be reconstructed
 * 
 * TODO: Implement streaming JSON reconstruction
 */
function reconstructStreamingJson(chunks, options = {}) {
  const { allowPartial = false } = options;
  
  // TODO: Implement streaming reconstruction:
  // 1. Concatenate chunks into complete text
  // 2. Handle partial JSON objects (incomplete brackets)
  // 3. Detect and repair streaming artifacts
  // 4. Validate intermediate results if allowPartial
  // 5. Return complete object when stream ends
  
  throw new Error('Streaming JSON reconstruction not implemented yet');
}

/**
 * Apply JSON cleanup and normalization
 * Fixes common AI response formatting issues
 * 
 * @param {string} rawJsonText - Raw JSON text that may need cleanup
 * @returns {string} Cleaned JSON text ready for parsing
 * 
 * Common Issues Fixed:
 * - Trailing commas in objects/arrays
 * - Missing quotes around property names
 * - Escaped newlines and special characters
 * - Mixed quote types (normalize to double quotes)
 * - Incomplete bracket/brace pairs
 * 
 * TODO: Implement JSON cleanup and normalization
 */
function cleanupAiJson(rawJsonText) {
  // TODO: Implement JSON cleanup:
  // 1. Remove trailing commas before closing brackets
  // 2. Add missing quotes around property names
  // 3. Normalize quote types (single → double)
  // 4. Fix escaped characters and newlines
  // 5. Balance incomplete brackets/braces
  // 6. Remove non-JSON prefixes/suffixes (markdown, explanations)
  
  return rawJsonText; // Placeholder - no cleanup yet
}

/**
 * Extract error information for retry logic
 * Used by OpenAIService for intelligent retry handling
 * 
 * @param {Error} error - Error object from HTTP request
 * @returns {Object} Extracted error information
 * @returns {number} [returns.status] - HTTP status code
 * @returns {number} [returns.retryAfterMs] - Retry-After delay in milliseconds
 * @returns {string} [returns.message] - Error message
 */
function extractErrorInfo(error) {
  if (!error) {
    return { message: 'Unknown error' };
  }

  const result = {
    message: error.message || 'Unknown error'
  };

  // Extract HTTP status code
  if (error.response?.status) {
    result.status = error.response.status;
  } else if (error.status) {
    result.status = error.status;
  }

  // Extract Retry-After header (can be in seconds or HTTP date)
  const retryAfter = error.response?.headers?.['retry-after'] || 
                     error.response?.headers?.['Retry-After'];
  
  if (retryAfter) {
    // Try parsing as seconds first
    const seconds = parseInt(retryAfter, 10);
    if (!isNaN(seconds)) {
      result.retryAfterMs = Math.max(300, Math.min(seconds * 1000, 5000)); // 300ms - 5s bounds
    } else {
      // Try parsing as HTTP date
      try {
        const retryDate = new Date(retryAfter);
        const now = new Date();
        if (retryDate > now) {
          const delayMs = retryDate.getTime() - now.getTime();
          result.retryAfterMs = Math.max(300, Math.min(delayMs, 5000)); // Same bounds
        }
      } catch (dateError) {
        // Invalid date format, ignore
      }
    }
  }

  return result;
}

module.exports = {
  safeParseAiJson,
  validateAgainstSchema,
  extractJsonFromText,
  reconstructStreamingJson,
  cleanupAiJson,
  extractErrorInfo
};
