// DEPRECATED: slated for removal by Phase 10 — superseded by tools/BackendArchitecture.md
// This file builds OpenAI user prompts for OEM extraction.
// The OEM feature (/api/oem endpoint) is not part of the new architecture.

/**
 * OEM User Prompt Builder
 * 
 * Dynamically builds user prompts for OEM extraction from incoming request data.
 * No hardcoded examples - all values come from request inputs.
 * 
 * @module managers/prompts/oemUserBuilder
 */

/**
 * Build dynamic user message for OEM extraction
 * @param {Object} params - Prompt parameters
 * @param {Object} params.vehicle - Vehicle information
 * @param {string} params.vehicle.make - Vehicle make
 * @param {string} params.vehicle.model - Vehicle model
 * @param {string|number} params.vehicle.year - Vehicle year
 * @param {string} [params.vehicle.engine] - Engine specification
 * @param {string} params.userQuery - Original user query
 * @param {string} [params.vin] - Vehicle VIN (optional)
 * @param {string} [params.evidenceJson='{}'] - External evidence JSON string
 * @param {boolean} [params.hebrewDetected=false] - Whether Hebrew text detected
 * @returns {string} Complete user prompt message
 */
function buildOemUserMessage(params) {
  const { 
    vehicle, 
    userQuery, 
    vin = null, 
    evidenceJson = '{}', 
    hebrewDetected = false 
  } = params;

  const hebrewNote = hebrewDetected ? ' (Hebrew text detected - provide translation)' : '';

  return `## Vehicle Information
- Make: ${vehicle.make || 'Not specified'}
- Model: ${vehicle.model || 'Not specified'}
- Year: ${vehicle.year || 'Not specified'}
- Engine: ${vehicle.engine || 'Not specified'}

## VIN Information
${vin || 'N/A'}

## EVIDENCE (External Catalog VIN Lookup)
${evidenceJson}

## User Query
"${userQuery}"${hebrewNote}

## Task
Using Vehicle + VIN + EVIDENCE + the rules in System, return JSON with fields:
- partNumber (from EVIDENCE or Known Examples only),
- cleanSearch,
- translated,
- confidence.
Do NOT include the VIN in the output.`;
}

module.exports = {
  buildOemUserMessage
};
