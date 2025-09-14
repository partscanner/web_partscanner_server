const express = require("express");
const router = express.Router();
const { askChatGPT } = require("../services/chatGptService");
const { 
  validateOEM, 
  translateHebrewToEnglish, 
  containsHebrew, 
  cleanSearchQuery 
} = require("../utils/oemParser");

/**
 * Health check endpoint for OEM extraction service
 * Returns service status and available features
 */
router.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    service: "OEM extraction",
    timestamp: new Date().toISOString(),
    features: {
      hebrewSupport: true,
      caching: true,
      rateLimiting: true,
      modelFallback: true
    }
  });
});

/**
 * OEM extraction endpoint
 * Extracts automotive part numbers from user queries using AI
 * Supports both frontend and backend field formats
 * Handles Hebrew to English translation automatically
 */
router.post("/extract", async (req, res) => {
  // Extract fields supporting both frontend and backend formats
  const { 
    model, 
    subModel, 
    year, 
    query, 
    manufacturer, 
    userQuery 
  } = req.body;

  console.log(`[OEM] Received request:`, req.body);

  // Map frontend fields to internal processing format
  const actualModel = model || manufacturer;
  const actualQuery = query || userQuery;
  const actualSubModel = subModel || "";

  // Validate required fields
  if (!actualModel || !year || !actualQuery) {
    console.log(`[OEM] Validation failed - model: ${actualModel}, year: ${year}, query: ${actualQuery}`);
    return res.json({
      partNumber: null,
      cleanSearch: actualQuery || "",
      confidence: 0
    });
  }

  // Sanitize and validate input data
  const cleanModel = actualModel.trim();
  const cleanSubModel = actualSubModel ? actualSubModel.trim() : "";
  const cleanQuery = actualQuery.trim();
  const cleanYear = String(year).trim();

  if (!cleanModel || !cleanYear || !cleanQuery) {
    console.log(`[OEM] Invalid input data - model: ${cleanModel}, year: ${cleanYear}, query: ${cleanQuery}`);
    return res.json({
      partNumber: null,
      cleanSearch: cleanQuery,
      confidence: 0
    });
  }

  try {
    console.log(`[OEM] Processing request: ${cleanModel} ${cleanSubModel} ${cleanYear} - ${cleanQuery}`);
    
    // Detect and translate Hebrew text to English
    const hasHebrew = containsHebrew(cleanQuery);
    const translatedQuery = hasHebrew ? translateHebrewToEnglish(cleanQuery) : cleanQuery;
    
    console.log(`[OEM] Hebrew detected: ${hasHebrew}, Translated: ${translatedQuery}`);

    // Create AI prompt for OEM extraction with Hebrew support
    const prompt = `
You are an expert automotive parts specialist. Your task is to extract OEM part numbers and create search-friendly queries.

IMPORTANT INSTRUCTIONS:
1. If the input contains Hebrew text, translate it to English first
2. Look for OEM part numbers in the format: letters/numbers with dashes (e.g., ABC-123, 12345-ABC)
3. If no clear OEM number is found, return null for partNumber
4. Create a clean English search phrase for marketplace searches
5. Assess confidence based on how certain you are about the part number

Return ONLY valid JSON in this exact format:
{
  "partNumber": "OEM part number or null if not found",
  "cleanSearch": "simplified English search phrase",
  "translated": "original query translated to English",
  "confidence": 0.0 to 1.0 (1.0 = very certain, 0.0 = uncertain)
}

Vehicle: ${cleanModel} ${cleanSubModel} ${cleanYear}
Original query: ${cleanQuery}
${hasHebrew ? `Translated query: ${translatedQuery}` : ''}

Examples of good responses:
- Input: "בלמים קדמיים BMW X5 2020" → {"partNumber": "34116798917", "cleanSearch": "front brakes BMW X5 2020", "translated": "front brakes BMW X5 2020", "confidence": 0.8}
- Input: "engine oil filter" → {"partNumber": null, "cleanSearch": "engine oil filter", "translated": "engine oil filter", "confidence": 0.9}
- Input: "ABC-123 part" → {"partNumber": "ABC-123", "cleanSearch": "ABC-123 part", "translated": "ABC-123 part", "confidence": 0.95}

Answer with ONLY the JSON object:`;

    console.log(`[OEM] Sending prompt to ChatGPT`);
    const raw = await askChatGPT(prompt);
    console.log(`[OEM] Received response from ChatGPT: ${raw.substring(0, 200)}...`);

    // Parse and validate AI response
    let parsed;
    try {
      // Remove markdown formatting from response
      const cleanedResponse = raw.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      parsed = JSON.parse(cleanedResponse);
      
      // Validate response structure
      if (typeof parsed.partNumber !== 'string' && parsed.partNumber !== null) {
        parsed.partNumber = null;
      }
      if (typeof parsed.cleanSearch !== 'string') {
        parsed.cleanSearch = translatedQuery;
      }
      if (typeof parsed.translated !== 'string') {
        parsed.translated = translatedQuery;
      }
      if (typeof parsed.confidence !== 'number' || parsed.confidence < 0 || parsed.confidence > 1) {
        parsed.confidence = 0.5;
      }
      
    } catch (parseError) {
      console.error(`[OEM] JSON parse error:`, parseError.message);
      console.error(`[OEM] Raw response:`, raw);
      
      // Fallback: extract part number using regex pattern matching
      const partNumberMatch = raw.match(/([A-Z0-9-]{5,20})/i);
      const extractedPartNumber = partNumberMatch ? partNumberMatch[1] : null;
      
      parsed = {
        partNumber: extractedPartNumber,
        cleanSearch: cleanSearchQuery(translatedQuery),
        translated: translatedQuery,
        confidence: extractedPartNumber ? 0.3 : 0.1,
      };
    }

    // Validate extracted OEM part number format
    if (parsed.partNumber && !validateOEM(parsed.partNumber)) {
      console.log(`[OEM] Invalid OEM format: ${parsed.partNumber}`);
      parsed.partNumber = null;
      parsed.confidence = Math.max(0.1, parsed.confidence - 0.2);
    }

    // Ensure cleanSearch is properly formatted
    if (!parsed.cleanSearch || parsed.cleanSearch.trim() === '') {
      parsed.cleanSearch = cleanSearchQuery(translatedQuery);
    }

    // Return structured response in frontend format
    const result = {
      partNumber: parsed.partNumber,
      cleanSearch: parsed.cleanSearch,
      confidence: parsed.confidence
    };

    console.log(`[OEM] Success:`, result);
    res.json(result);

  } catch (error) {
    console.error(`[OEM] Error:`, error.message);
    
    // Return graceful fallback response
    const fallbackResult = {
      partNumber: null,
      cleanSearch: cleanSearchQuery(translateHebrewToEnglish(cleanQuery)),
      confidence: 0
    };
    
    console.log(`[OEM] Fallback result:`, fallbackResult);
    res.json(fallbackResult);
  }
});

module.exports = router;
