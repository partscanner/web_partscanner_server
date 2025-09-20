/**
 * Normalize Make/Model tests
 * 
 * Tests the GOV API field normalization logic for manufacturer and model extraction
 * @module tests/gov/normalizeMakeModel.test
 */

const { normalizeMakeModel } = require('../../src/utils/normalizeMakeModel');

describe('normalizeMakeModel', () => {
  describe('manufacturer and model extraction', () => {
    it('should extract manufacturer from tozeret_nm and clean model from kinuy_mishari', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'KIA',
        kinuy_mishari: 'KIA SPORTAGE'
      });

      expect(result).toEqual({
        make: 'KIA',
        model: 'SPORTAGE'
      });
    });

    it('should handle model without redundant manufacturer prefix', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'KIA',
        kinuy_mishari: 'SPORTAGE'
      });

      expect(result).toEqual({
        make: 'KIA',
        model: 'SPORTAGE'
      });
    });

    it('should extract HONDA and remove prefix', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'HONDA',
        kinuy_mishari: 'HONDA CIVIC'
      });

      expect(result).toEqual({
        make: 'HONDA',
        model: 'CIVIC'
      });
    });

    it('should handle TOYOTA without prefix duplication', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'TOYOTA',
        kinuy_mishari: 'COROLLA'
      });

      expect(result).toEqual({
        make: 'TOYOTA',
        model: 'COROLLA'
      });
    });

    it('should handle BMW with prefix removal', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'BMW',
        kinuy_mishari: 'BMW X5'
      });

      expect(result).toEqual({
        make: 'BMW',
        model: 'X5'
      });
    });

    it('should handle multi-word manufacturers like ALFA ROMEO', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'ALFA ROMEO',
        kinuy_mishari: 'ALFA ROMEO 159'
      });

      expect(result).toEqual({
        make: 'ALFA ROMEO',
        model: '159'
      });
    });

    it('should normalize case and trim whitespace', () => {
      const result = normalizeMakeModel({
        tozeret_nm: '  kia  ',
        kinuy_mishari: '  KIA   SPORTAGE  '
      });

      expect(result).toEqual({
        make: 'KIA',
        model: 'SPORTAGE'
      });
    });

    it('should collapse multiple spaces', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'MERCEDES   BENZ',
        kinuy_mishari: 'MERCEDES   BENZ   C-CLASS'
      });

      expect(result).toEqual({
        make: 'MERCEDES BENZ',
        model: 'C-CLASS'
      });
    });

    it('should handle missing or null fields gracefully', () => {
      // Missing tozeret_nm
      let result = normalizeMakeModel({
        tozeret_nm: null,
        kinuy_mishari: 'TOYOTA COROLLA'
      });
      expect(result).toEqual({
        make: null,
        model: 'TOYOTA COROLLA'
      });

      // Missing kinuy_mishari
      result = normalizeMakeModel({
        tozeret_nm: 'BMW',
        kinuy_mishari: null
      });
      expect(result).toEqual({
        make: 'BMW',
        model: null
      });

      // Both missing
      result = normalizeMakeModel({
        tozeret_nm: null,
        kinuy_mishari: null
      });
      expect(result).toEqual({
        make: null,
        model: null
      });
    });

    it('should handle edge cases with separators', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'KIA',
        kinuy_mishari: 'KIA - SPORTAGE'
      });

      expect(result).toEqual({
        make: 'KIA',
        model: 'SPORTAGE'
      });
    });

    it('should preserve complex model names', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'MERCEDES',
        kinuy_mishari: 'MERCEDES C-CLASS AMG'
      });

      expect(result).toEqual({
        make: 'MERCEDES',
        model: 'C-CLASS AMG'
      });
    });
  });

  describe('Hebrew manufacturer mapping', () => {
    it('should map Hebrew KIA to English', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'קיה סלובקיה',
        kinuy_mishari: 'SPORTAGE'
      });

      expect(result).toEqual({
        make: 'KIA',
        model: 'SPORTAGE'
      });
    });

    it('should map Hebrew Toyota to English', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'טויוטה',
        kinuy_mishari: 'COROLLA'
      });

      expect(result).toEqual({
        make: 'TOYOTA',
        model: 'COROLLA'
      });
    });

    it('should map Hebrew Honda to English', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'הונדה',
        kinuy_mishari: 'CIVIC'
      });

      expect(result).toEqual({
        make: 'HONDA',
        model: 'CIVIC'
      });
    });

    it('should map Hebrew BMW to English', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'ב מ וו',
        kinuy_mishari: 'X5'
      });

      expect(result).toEqual({
        make: 'BMW',
        model: 'X5'
      });
    });

    it('should handle unmapped Hebrew manufacturers', () => {
      const result = normalizeMakeModel({
        tozeret_nm: 'יצרן לא ידוע',
        kinuy_mishari: 'רכב לא ידוע'
      });

      expect(result).toEqual({
        make: 'יצרן לא ידוע', // Preserved as-is if not in mapping
        model: 'רכב לא ידוע'
      });
    });
  });

  describe('input validation', () => {
    it('should handle empty objects', () => {
      const result = normalizeMakeModel({});

      expect(result).toEqual({
        make: null,
        model: null
      });
    });

    it('should handle undefined input', () => {
      const result = normalizeMakeModel({
        tozeret_nm: undefined,
        kinuy_mishari: undefined
      });

      expect(result).toEqual({
        make: null,
        model: null
      });
    });

    it('should handle empty strings', () => {
      const result = normalizeMakeModel({
        tozeret_nm: '',
        kinuy_mishari: ''
      });

      expect(result).toEqual({
        make: null,
        model: null
      });
    });
  });
});
