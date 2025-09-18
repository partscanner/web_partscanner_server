// JSON Schemas de Structured Outputs
export const OEM_SCHEMA = {
    name: "oem_lookup_result",
    strict: true,
    schema: {
      type: "object",
      required: ["partNumber", "cleanSearch", "translated", "confidence"],
      additionalProperties: false,
      properties: {
        partNumber: { type: ["string","null"], pattern: "^[A-Za-z0-9 -]+$" },
        cleanSearch: { type: "string", minLength: 3, maxLength: 120 },
        translated: { type: "string" },              // "" si no hay hebreo
        confidence: { type: "number", minimum: 0, maximum: 1 }
      }
    }
  };
  
  export const VERIFY_SCHEMA = {
    name: "listings_verification",
    strict: true,
    schema: {
      type: "object",
      required: ["best","results"],
      additionalProperties: false,
      properties: {
        best: { type: ["string","null"] },
        results: {
          type: "array",
          items: {
            type: "object",
            required: [
              "url","marketplace","title","detectedPartNumbers",
              "isOEMExact","isRealProduct","matchScore","reason"
            ],
            additionalProperties: false,
            properties: {
              url: { type: "string" },
              marketplace: { type: "string" },
              title: { type: "string" },
              detectedPartNumbers: { type: "array", items: { type: "string" } },
              isOEMExact: { type: "boolean" },
              isRealProduct: { type: "boolean" },
              matchScore: { type: "number", minimum: 0, maximum: 1 },
              reason: { type: "string", maxLength: 240 }
            }
          }
        }
      }
    }
  };
  