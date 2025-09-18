// /**
//  * Validates if a string matches common OEM part number patterns
//  * Supports various formats: ABC-123, 12345-ABC, 12345678, AB123456
//  */
// function validateOEM(oem) {
//   if (!oem || typeof oem !== 'string') return false;
  
//   const cleaned = oem.trim().toUpperCase();
  
//   // Common OEM part number patterns
//   const patterns = [
//     /^[A-Z0-9-]{5,20}$/, // Standard alphanumeric with dashes
//     /^[A-Z0-9]{6,15}$/,  // Alphanumeric without dashes
//     /^[0-9]{8,12}$/,     // Numeric only (some part numbers)
//     /^[A-Z]{2,4}[0-9]{4,8}$/, // Letter prefix + numbers
//   ];
  
//   return patterns.some(pattern => pattern.test(cleaned));
// }

// /**
//  * Hebrew to English automotive terms dictionary
//  * Maps common Hebrew automotive terms to their English equivalents
//  */
// const HEBREW_TO_ENGLISH = {
//   'מנוע': 'engine',
//   'בלמים': 'brakes',
//   'תיבת הילוכים': 'transmission',
//   'גלגל': 'wheel',
//   'צמיג': 'tire',
//   'שמן': 'oil',
//   'פילטר': 'filter',
//   'נורה': 'bulb',
//   'פנס': 'headlight',
//   'מראה': 'mirror',
//   'דלת': 'door',
//   'חלון': 'window',
//   'מושב': 'seat',
//   'כיסא': 'seat',
//   'חגורת בטיחות': 'seatbelt',
//   'כרית אוויר': 'airbag',
//   'מגבים': 'wipers',
//   'רדיאטור': 'radiator',
//   'תריס': 'grille',
//   'פח': 'body',
//   'צבע': 'paint',
//   'פאנל': 'panel',
//   'מגן': 'guard',
//   'ספוילר': 'spoiler',
//   'אגזוז': 'exhaust',
//   'קפיץ': 'spring',
//   'בולם': 'shock',
//   'ציר': 'axle',
//   'דיסק': 'disc',
//   'לוח': 'pad',
//   'שעון': 'gauge',
//   'מד': 'meter',
//   'מחוון': 'indicator',
//   'מתג': 'switch',
//   'כפתור': 'button',
//   'ידית': 'handle',
//   'מפתח': 'key',
//   'מנעול': 'lock',
//   'מפתח': 'wrench',
//   'בורג': 'bolt',
//   'אום': 'nut',
//   'ברגים': 'screws',
//   'דבק': 'glue',
//   'סרט': 'tape',
//   'חוט': 'wire',
//   'כבל': 'cable',
//   'צינור': 'hose',
//   'צינורית': 'tube',
//   'אלפא רומיאו': 'alfa romeo',
//   'אודי': 'audi',
//   'ב.מ.וו': 'bmw',
//   'מרצדס': 'mercedes',
//   'פולקסווגן': 'volkswagen',
//   'פורד': 'ford',
//   'טויוטה': 'toyota',
//   'הונדה': 'honda',
//   'ניסן': 'nissan',
//   'מזדה': 'mazda',
//   'סובארו': 'subaru',
//   'מיצובישי': 'mitsubishi',
//   'היונדאי': 'hyundai',
//   'קיה': 'kia',
//   'שברולט': 'chevrolet',
//   'דודג': 'dodge',
//   'גיפ': 'jeep',
//   'קדילק': 'cadillac',
//   'לינקולן': 'lincoln',
//   'פורשה': 'porsche',
//   'למבורגיני': 'lamborghini',
//   'פרארי': 'ferrari',
//   'מאזראטי': 'maserati',
//   'אסטון מרטין': 'aston martin',
//   'בנטלי': 'bentley',
//   'רולס רויס': 'rolls royce',
//   'יגואר': 'jaguar',
//   'לנד רובר': 'land rover',
//   'מיני': 'mini',
//   'סמארט': 'smart',
//   'פיאט': 'fiat',
//   'לנציה': 'lancia',
//   'אלפא': 'alfa',
//   'למבורגיני': 'lamborghini',
//   'פרארי': 'ferrari',
//   'מאזראטי': 'maserati',
//   'אסטון מרטין': 'aston martin',
//   'בנטלי': 'bentley',
//   'רולס רויס': 'rolls royce',
//   'יגואר': 'jaguar',
//   'לנד רובר': 'land rover',
//   'מיני': 'mini',
//   'סמארט': 'smart',
//   'פיאט': 'fiat',
//   'לנציה': 'lancia',
//   'אלפא': 'alfa'
// };

// /**
//  * Translates Hebrew automotive terms to English
//  * Uses comprehensive dictionary for accurate translation
//  */
// function translateHebrewToEnglish(text) {
//   if (!text || typeof text !== 'string') return text;
  
//   let translated = text;
  
//   // Replace Hebrew terms with English equivalents
//   Object.entries(HEBREW_TO_ENGLISH).forEach(([hebrew, english]) => {
//     const regex = new RegExp(hebrew, 'gi');
//     translated = translated.replace(regex, english);
//   });
  
//   return translated;
// }

// /**
//  * Detects if text contains Hebrew characters
//  * Uses Unicode range for Hebrew script detection
//  */
// function containsHebrew(text) {
//   if (!text || typeof text !== 'string') return false;
//   return /[\u0590-\u05FF]/.test(text);
// }

// /**
//  * Cleans and normalizes search queries
//  * Translates Hebrew, removes stop words, and normalizes whitespace
//  */
// function cleanSearchQuery(query) {
//   if (!query || typeof query !== 'string') return '';
  
//   // Translate Hebrew to English first
//   let cleaned = translateHebrewToEnglish(query);
  
//   // Normalize whitespace
//   cleaned = cleaned.replace(/\s+/g, ' ').trim();
  
//   // Remove common stop words for better search results
//   const stopWords = ['for', 'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by'];
//   cleaned = cleaned.split(' ')
//     .filter(word => !stopWords.includes(word.toLowerCase()))
//     .join(' ');
  
//   return cleaned;
// }

// module.exports = { 
//   validateOEM, 
//   translateHebrewToEnglish, 
//   containsHebrew, 
//   cleanSearchQuery 
// };
