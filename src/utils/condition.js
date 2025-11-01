/**
 * Condition Helpers for Rainforest API
 * 
 * Handles multiple condition formats from Rainforest:
 * - String: "New", "Used - Good", "Refurbished", etc.
 * - Object: { is_new: true }, { is_refurbished: true }, etc.
 * - Object with raw: { raw: "New", is_new: true }
 * 
 * @module utils/condition
 */

import { normalizeCondition } from './price.js';

/**
 * Convert Rainforest condition (string or object) to canonical format
 * 
 * Accepts multiple shapes:
 * - String: "New", "Used - Good", "Refurbished", etc.
 * - Object with flags: { is_new: true, raw: "New" }
 * - Object with boolean fields: { is_refurbished: true }
 * 
 * @param {string|Object|null} c - Rainforest condition in any format
 * @returns {string|null} Canonical condition: "new"|"used"|"refurbished"|"open-box"|"for-parts"|null
 */
export function canonicalFromRFCondition(c) {
  if (!c) return null;

  // Handle string format: use existing normalizer
  if (typeof c === 'string') {
    return normalizeCondition(c);
  }

  // Handle object format with boolean flags
  if (typeof c === 'object') {
    // Priority order matches normalizeCondition precedence
    
    // 1. For parts (highest specificity)
    if (c.is_for_parts) return 'for-parts';
    
    // 2. Open box
    if (c.is_open_box) return 'open-box';
    
    // 3. Refurbished (includes renewed)
    if (c.is_refurbished || c.renewed) return 'refurbished';
    
    // 4. New
    if (c.is_new) return 'new';
    
    // 5. Used
    if (c.is_used) return 'used';
    
    // Fallback: if object has raw string, normalize it
    if (c.raw && typeof c.raw === 'string') {
      return normalizeCondition(c.raw);
    }
  }

  return null;
}

/**
 * Extract human-readable condition string for metadata
 * 
 * Prefers:
 * 1. Object.raw (human-readable string from API)
 * 2. String input as-is
 * 3. Derived from boolean flags
 * 
 * @param {string|Object|null} c - Rainforest condition in any format
 * @returns {string|null} Human-readable condition string or null
 */
export function rawStringFromRFCondition(c) {
  if (!c) return null;

  // If already a string, return as-is
  if (typeof c === 'string') {
    return c;
  }

  // If object, prefer raw string field
  if (typeof c === 'object') {
    // Priority 1: Use raw string if available
    if (typeof c.raw === 'string' && c.raw) {
      return c.raw;
    }

    // Priority 2: Derive from boolean flags (match precedence)
    if (c.is_for_parts) return 'For parts or not working';
    if (c.is_open_box) return 'Open Box';
    if (c.is_refurbished || c.renewed) return 'Refurbished';
    if (c.is_new) return 'New';
    if (c.is_used) return 'Used';
  }

  return null;
}

