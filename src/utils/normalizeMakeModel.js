/**
 * Pure function for normalizing manufacturer and model from GOV API records
 * 
 * Handles common cases where manufacturer appears in both tozeret_nm and kinuy_mishari
 * and needs to be deduplicated.
 * 
 * @module utils/normalizeMakeModel
 */

// Hebrew to English manufacturer mapping
const HEBREW_MANUFACTURER_MAP = {
  'קיה': 'KIA',
  'טויוטה': 'TOYOTA', 
  'הונדה': 'HONDA',
  'ניסאן': 'NISSAN',
  'מאזדה': 'MAZDA',
  'פורד': 'FORD',
  'שברולט': 'CHEVROLET',
  'יונדאי': 'HYUNDAI',
  'מרצדס': 'MERCEDES',
  'ב מ וו': 'BMW',
  'אאודי': 'AUDI',
  'פולקסווגן': 'VOLKSWAGEN',
  'אלפא רומיאו': 'ALFA ROMEO',
  'וולוו': 'VOLVO',
  'קיה סלובקיה': 'KIA' // Special case for Kia Slovakia
};

/**
 * Normalize manufacturer and model from GOV record fields
 * @param {Object} fields - GOV record fields
 * @param {string} fields.tozeret_nm - Manufacturer name field
 * @param {string} fields.kinuy_mishari - Full vehicle name field
 * @returns {Object} Normalized { make, model }
 */
function normalizeMakeModel({ tozeret_nm, kinuy_mishari }) {
  // Clean and normalize manufacturer from tozeret_nm
  let make = tozeret_nm ? tozeret_nm.trim() : null;
  
  // Convert Hebrew manufacturer names to English
  if (make && HEBREW_MANUFACTURER_MAP[make]) {
    make = HEBREW_MANUFACTURER_MAP[make];
  } else if (make) {
    // Try partial matching for complex Hebrew names
    for (const [hebrewName, englishName] of Object.entries(HEBREW_MANUFACTURER_MAP)) {
      if (make.includes(hebrewName)) {
        make = englishName;
        break;
      }
    }
    
    // If still not mapped, keep as uppercase
    if (!HEBREW_MANUFACTURER_MAP[make]) {
      make = make.toUpperCase();
    }
  }
  
  // Clean and normalize model from kinuy_mishari
  let model = kinuy_mishari ? kinuy_mishari.trim() : null;
  
  // If model starts with manufacturer, remove the redundant manufacturer part
  if (make && model) {
    const makeUpper = make.toUpperCase();
    const modelUpper = model.toUpperCase();
    
    // Check if model starts with manufacturer name
    if (modelUpper.startsWith(makeUpper)) {
      // Remove manufacturer prefix and clean up
      model = model.substring(make.length).trim();
      
      // Remove any leading separators or spaces
      model = model.replace(/^[-\s]+/, '').trim();
    }
  }
  
  // Collapse multiple spaces and ensure proper formatting
  if (make) {
    make = make.replace(/\s+/g, ' ').trim();
  }
  
  if (model) {
    model = model.replace(/\s+/g, ' ').trim();
  }
  
  return {
    make: make || null,
    model: model || null
  };
}

module.exports = {
  normalizeMakeModel
};
