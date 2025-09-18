// src/utils/inputBuilders.js
export const buildInputResolve = (p = {}) => {
    const make = p.make || p.manufacturer || "Not provided";
    const model = p.model || "Not provided";
    const year = p.year || "Not provided";
    const engine = p.actualEngine || p.engine || "Not provided";
    const vin = p.actualVin || p.vin || "Not provided";
    const query = p.cleanQuery || p.userQuery || "Not provided";
    const translated = p.hasHebrew ? `Translated query: ${p.translatedQuery || ""}` : "";
  
    const lines = [
      `Make: ${make}`,
      `Model: ${model}`,
      `Year: ${year}`,
      `Engine: ${engine}`,
      `VIN: ${vin}`,
      `Original query: ${query}`,
      translated
    ].filter(Boolean).join("\n");
  
    return `INPUT SEARCH:\n[\n${lines}\n]`;
  };
  
  export const buildInputVerify = ({ targetOEM, vehicle, listings }) => {
    const v = vehicle || {};
    return `TARGET:
  OEM: ${targetOEM}
  Vehicle: ${v.make || 'Not provided'} ${v.model || 'Not provided'} ${v.year || 'Not provided'} | Engine: ${v.engine || 'Not provided'} | VIN: ${v.vin || 'Not provided'}
  
  LISTINGS(JSON):
  ${JSON.stringify(listings || [], null, 2)}`;
  };