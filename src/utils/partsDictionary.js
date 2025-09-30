/**
 * Parts Dictionary - Fixed Hebrew to English translations for car parts
 * 
 * Responsibilities:
 * - Provide exact Hebrew-to-English mappings for common car parts
 * - Enable deterministic translations without LLM calls for known terms
 * - Support both singular and plural forms
 * - Return null for non-matching terms to trigger LLM fallback
 * 
 * Architecture: Utils (stateless, deterministic helpers)
 * Dependencies: None (no IO, no state, no environment reads)
 * Used by: cleanSearch flow for Hebrew term detection and translation
 * 
 * @module utils/partsDictionary
 */

/**
 * Fixed Hebrew → English dictionary for common car parts
 * Keys are Hebrew terms (exact match required)
 * Values are lowercase English part names (no generic terms)
 */
const HE_EN_DICTIONARY = {
  // Filters
  "פילטרים": "filters",
  "פילטר": "filter",
  "מסנן": "filter",
  "מסננים": "filters",
  "מסנן שמן": "oil filter",
  "פילטר שמן": "oil filter",
  "פילטר אוויר": "air filter",
  "מסנן אוויר": "air filter",
  "פילטר דלק": "fuel filter",
  "מסנן דלק": "fuel filter",
  "מסנן מזגן": "cabin filter",
  "פילטר מזגן": "cabin filter",
  "פילטר חלקיקים": "particulate filter",
  "מסנן חלקיקים": "particulate filter",

  // Brakes
  "רפידות בלם": "brake pads",
  "בלמים": "brakes",
  "בלם": "brake",
  "דיסקי בלם": "brake discs",
  "דיסקים": "discs",
  "רפידות": "pads",
  "קליפר": "caliper",
  "קליפרים": "calipers",
  "צינור בלם": "brake hose",
  "נוזל בלמים": "brake fluid",
  "דיסק קדמי": "front disc",
  "דיסק אחורי": "rear disc",
  "תוף בלם": "brake drum",
  "דוושת בלם": "brake pedal",
  "משאבת בלם": "brake master cylinder",
  "בוסטר בלם": "brake booster",
  "חיישן ABS": "ABS sensor",
  "יחידת ABS": "ABS unit",
  "קווי בלם": "brake lines",

  // Engine & Transmission
  "מנוע": "engine",
  "מצמד": "clutch",
  "מצמדים": "clutches",
  "מערכת הילוכים": "transmission",
  "גיר": "gearbox",
  "גירים": "gearboxes",
  "תיבת הילוכים": "gearbox",
  "קלאץ'": "clutch",
  "קרטר שמן": "oil pan",
  "ציר ארכובה": "crankshaft",
  "טלטל": "connecting rod",
  "בוכנה": "piston",
  "בוכנות": "pistons",
  "טיימינג": "timing belt",
  "שרשרת טיימינג": "timing chain",
  "רצועת טיימינג": "timing belt",
  "משאבת שמן": "oil pump",
  "משאבת דלק": "fuel pump",
  "משאבת מים": "water pump",
  "ראש מנוע": "cylinder head",
  "מחשב מנוע": "ECU",
  "בקר מנוע": "engine control unit",
  "תושבת מנוע": "engine mount",
  "גל זיזים": "camshaft",
  "רצועת אביזרים": "accessory belt",
  "פולי": "pulley",
  "מגדש טורבו": "turbocharger",
  "בקר טורבו": "turbo actuator",
  "חיישן MAP": "MAP sensor",
  "חיישן MAF": "MAF sensor",
  "מזרק דלק": "fuel injector",
  "משאבת וואקום": "vacuum pump",
  "רכבת דלק": "fuel rail",
  "בקר תיבת הילוכים": "TCU",
  "מצנן שמן": "oil cooler",
  "חיישן נקישות": "knock sensor",
  "מדחס": "compressor",

  // Electrical
  "חשמל": "electrical",
  "מצבר": "battery",
  "מצברים": "batteries",
  "פנס": "headlight",
  "פנסים": "headlights",
  "פנס אחורי": "taillight",
  "פנסים אחוריים": "taillights",
  "פנס ערפל": "fog light",
  "נורה": "bulb",
  "נורות": "bulbs",
  "אלטרנטור": "alternator",
  "סטארטר": "starter",
  "כבל הצתה": "ignition cable",
  "מצת": "spark plug",
  "מצתים": "spark plugs",
  "חיישן חמצן": "oxygen sensor",
  "חיישן טמפרטורה": "temperature sensor",
  "מנוע חשמלי": "electric motor",
  "פיוז": "fuse",
  "פיוזים": "fuses",
  "קופסת פיוזים": "fuse box",
  "ממסר": "relay",
  "לוח בקרה": "control panel",
  "מודול תאורה": "lighting module",
  "כבל מצבר": "battery cable",
  "חוט חשמל": "wire",
  "צמת חשמל": "wiring harness",
  "סוויץ' הצתה": "ignition switch",
  "מתג חלון": "window switch",
  "מתג אורות": "light switch",
  "בקר נוחות": "comfort module",
  "מצבר עזר": "auxiliary battery",

  // Body & Interior
  "צמיג": "tire",
  "צמיגים": "tires",
  "גלגל": "wheel",
  "גלגלים": "wheels",
  "חישוק": "rim",
  "חישוקים": "rims",
  "מראה": "mirror",
  "מראות": "mirrors",
  "מראה צד": "side mirror",
  "מראה פנימית": "rear-view mirror",
  "דלת": "door",
  "דלתות": "doors",
  "חלון": "window",
  "חלונות": "windows",
  "שמשה קדמית": "windshield",
  "שמשה אחורית": "rear window",
  "מגבים": "wipers",
  "מגב": "wiper",
  "ידית הילוכים": "gear lever",
  "מושבים": "seats",
  "מושב": "seat",
  "ריפוד": "upholstery",
  "הגה": "steering wheel",
  "לוח מחוונים": "dashboard",
  "רכב": "body",
  "גג": "roof",
  "גג שמש": "sunroof",
  "פגוש": "bumper",
  "פגוש קדמי": "front bumper",
  "פגוש אחורי": "rear bumper",
  "ספויילר": "spoiler",
  "כנף": "fender",
  "כנפיים": "fenders",
  "ידית דלת": "door handle",
  "צירי דלת": "door hinges",
  "טמבון": "bumper (colloquial)",
  "חגורת בטיחות": "seat belt",
  "כרית אוויר": "airbag",
  "כריות אוויר": "airbags",
  "גלגל הגה": "steering wheel",
  "דוושת גז": "accelerator pedal",
  "דוושת מצמד": "clutch pedal",
  "מיזוג אוויר": "air conditioning",
  "מד חום": "temperature gauge",
  "מד מהירות": "speedometer",
  "מד דלק": "fuel gauge",

  // Cooling & Fluids
  "קירור": "cooling",
  "רדיאטור": "radiator",
  "מאוורר": "fan",
  "תרמוסטט": "thermostat",
  "מיכל עיבוי": "expansion tank",
  "משאבת מים": "water pump",
  "נוזל קירור": "coolant",
  "שמן": "oil",
  "שמנים": "oils",
  "משאבת שמן": "oil pump",
  "מדיד שמן": "dipstick",
  "מחליף חום": "heat exchanger",
  "נוזל": "fluid",
  "נוזלים": "fluids",
  "נוזל בלמים": "brake fluid",
  "נוזל הגה": "power steering fluid",
  "נוזל תיבה": "transmission fluid",
  "מצנן ביניים": "intercooler",
  "רדיאטור חימום": "heater core",
  "מאוורר קירור": "cooling fan",
  "כיסוי רדיאטור": "radiator cover",
  "צינור רדיאטור": "radiator hose",
  "פקק רדיאטור": "radiator cap",

  // Suspension & Steering
  "מתלה": "suspension",
  "מתלים": "suspensions",
  "בולם זעזועים": "shock absorber",
  "קפיץ": "spring",
  "קפיצים": "springs",
  "זרוע מתלה": "control arm",
  "זרועות מתלה": "control arms",
  "תפוח הגה": "tie rod end",
  "תיבת הגה": "steering box",
  "משאבת הגה": "steering pump",
  "הגה כוח": "power steering",
  "קצה מוט הגה": "steering rod end",
  "מוט מייצב": "stabilizer bar",
  "קישור מייצב": "stabilizer link",
  "בולג'וינט": "ball joint",
  "ציר קדמי": "front axle",
  "ציר אחורי": "rear axle",
  "מסבי גלגל": "wheel bearings",
  "מסב": "bearing",

  // Exhaust & Fuel
  "טורבו": "turbo",
  "אגזוז": "exhaust",
  "צנרת פליטה": "exhaust pipe",
  "ממיר קטליטי": "catalytic converter",
  "דוד פליטה": "muffler",
  "מיכל דלק": "fuel tank",
  "צינור דלק": "fuel hose",
  "מסנן דלק": "fuel filter",
  "משאבת דלק": "fuel pump",
  "מזרק": "injector",
  "מזרקים": "injectors",
  "קרבורטור": "carburetor",
  "בקר פליטה": "exhaust valve",
  "צינורית דלק": "fuel line",
  "פקק דלק": "fuel cap",
  "שסתום EGR": "EGR valve",
  "בקר EGR": "EGR controller",

  // Other / Drivetrain
  "צירייה": "drive shaft",
  "דריישפט": "driveshaft",
  "דיפרנציאל": "differential",
  "גשר": "axle",
  "ציר": "axle",
  "גלגל שיניים": "gear",
  "שרשרת": "chain",
  "חגורת מנוע": "serpentine belt",
  "תושבת מנוע": "engine mount",
  "תושבת גיר": "transmission mount",
  "תיבת הילוכים אוטומטית": "automatic transmission",
  "תיבת הילוכים ידנית": "manual transmission",
  "מצמד הידראולי": "hydraulic clutch",
  "ממיר מומנט": "torque converter",
  "ציר הנעה": "propeller shaft",
  "גל הינע": "prop shaft",
  "צלב": "universal joint",
  "מיסב גלגל": "wheel bearing",
  "קלאץ' כפול": "dual clutch"
};

/**
 * Translate Hebrew term to English using fixed dictionary
 * @param {string} query - Hebrew query to translate
 * @returns {string|null} English translation if exact match found, null otherwise
 */
function translateFromDict(query) {
  if (!query || typeof query !== 'string') {
    return null;
  }
  
  const key = query.trim();
  return HE_EN_DICTIONARY[key] || null;
}

/**
 * Check if a term exists in the Hebrew dictionary (for validation)
 * @param {string} query - Query to check
 * @returns {boolean} True if term exists in dictionary
 */
function isInDictionary(query) {
  if (!query || typeof query !== 'string') {
    return false;
  }
  
  const key = query.trim();
  return HE_EN_DICTIONARY.hasOwnProperty(key);
}

/**
 * Get all Hebrew keys for debugging/testing purposes
 * @returns {string[]} Array of all Hebrew keys in dictionary
 */
function getAllHebrewKeys() {
  return Object.keys(HE_EN_DICTIONARY);
}

module.exports = {
  HE_EN_DICTIONARY,
  translateFromDict,
  isInDictionary,
  getAllHebrewKeys
};
