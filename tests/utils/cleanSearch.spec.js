/**
 * Unit Tests - CleanSearch Builder Utility
 * 
 * Phase 09: Testing & Validation (No Network Calls)
 * 
 * Scope:
 * - Canonical format: "Maker Model Year [Submodel?] userQuery Engine"
 * - Space collapsing and normalization
 * - Submodel omission when empty
 * - Field order validation
 * - Edge cases (empty fields, special chars, etc.)
 * 
 * Reference: tools/BackendArchitecture.md
 * 
 * @module tests/utils/cleanSearch
 */

import { buildCleanSearch, canonicalize, finalizeCleanSearch } from '../../src/utils/cleanSearch.js';

describe('CleanSearch Utility', () => {
  describe('buildCleanSearch', () => {
    describe('canonical format', () => {
      it('produces correct order: Maker Model Year userQuery Engine (no submodel)', () => {
        const input = {
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          userQuery: 'brake pads',
          engine: '2.5L',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');
      });

      it('produces correct order: Maker Model Year Submodel userQuery Engine', () => {
        const input = {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          subModel: 'LX',
          userQuery: 'brakes',
          engine: 'G4FJ',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('KIA SPORTAGE 2017 LX brakes G4FJ');
      });

      it('omits subModel when empty string', () => {
        const input = {
          maker: 'BMW',
          model: 'X5',
          year: 2019,
          subModel: '',
          userQuery: 'oil filter',
          engine: 'B58',
        };

        const result = buildCleanSearch(input);

        // Should NOT contain double spaces where subModel was
        expect(result).toBe('BMW X5 2019 oil filter B58');
        expect(result).not.toContain('  '); // No double spaces
      });

      it('omits subModel when undefined', () => {
        const input = {
          maker: 'AUDI',
          model: 'A4',
          year: 2021,
          userQuery: 'air filter',
          engine: 'DETA',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('AUDI A4 2021 air filter DETA');
      });

      it('omits subModel when null', () => {
        const input = {
          maker: 'FORD',
          model: 'F150',
          year: 2022,
          subModel: null,
          userQuery: 'spark plugs',
          engine: '5.0L',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('FORD F150 2022 spark plugs 5.0L');
      });
    });

    describe('space normalization', () => {
      it('collapses multiple spaces to single space', () => {
        const input = {
          maker: 'TOYOTA   ',
          model: '  CAMRY  ',
          year: 2020,
          userQuery: 'brake    pads',
          engine: '  2.5L',
        };

        const result = buildCleanSearch(input);

        expect(result).not.toContain('  '); // No double spaces
        expect(result).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');
      });

      it('trims leading and trailing spaces', () => {
        const input = {
          maker: '  HONDA  ',
          model: '  ACCORD  ',
          year: 2018,
          userQuery: '  oil filter  ',
          engine: '  K24  ',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('HONDA ACCORD 2018 oil filter K24');
        expect(result[0]).not.toBe(' ');
        expect(result[result.length - 1]).not.toBe(' ');
      });

      it('handles tabs and newlines as spaces', () => {
        const input = {
          maker: 'MAZDA',
          model: 'CX5',
          year: 2020,
          userQuery: 'brake\tpads\n',
          engine: 'SKYACTIV',
        };

        const result = buildCleanSearch(input);

        expect(result).not.toContain('\t');
        expect(result).not.toContain('\n');
        expect(result).toBe('MAZDA CX5 2020 brake pads SKYACTIV');
      });
    });

    describe('case handling', () => {
      it('uppercases maker, model, subModel, engine', () => {
        const input = {
          maker: 'toyota',
          model: 'camry',
          year: 2020,
          subModel: 'le',
          userQuery: 'brake pads',
          engine: '2.5l',
        };

        const result = buildCleanSearch(input);

        expect(result).toContain('TOYOTA');
        expect(result).toContain('CAMRY');
        expect(result).toContain('LE');
        expect(result).toContain('2.5L');
      });

      it('preserves userQuery case (lowercase)', () => {
        const input = {
          maker: 'KIA',
          model: 'SPORTAGE',
          year: 2017,
          userQuery: 'Brake Pads',
          engine: 'G4FJ',
        };

        const result = buildCleanSearch(input);

        // userQuery should be normalized to lowercase
        expect(result).toContain('brake pads');
        expect(result).not.toContain('Brake Pads');
      });
    });

    describe('year handling', () => {
      it('handles year as number', () => {
        const input = {
          maker: 'FORD',
          model: 'F150',
          year: 2022,
          userQuery: 'oil filter',
          engine: '5.0L',
        };

        const result = buildCleanSearch(input);

        expect(result).toContain('2022');
      });

      it('handles year as string', () => {
        const input = {
          maker: 'FORD',
          model: 'F150',
          year: '2022',
          userQuery: 'oil filter',
          engine: '5.0L',
        };

        const result = buildCleanSearch(input);

        expect(result).toContain('2022');
      });
    });

    describe('edge cases', () => {
      it('handles empty userQuery gracefully', () => {
        const input = {
          maker: 'TOYOTA',
          model: 'CAMRY',
          year: 2020,
          userQuery: '',
          engine: '2.5L',
        };

        const result = buildCleanSearch(input);

        // Should omit empty userQuery
        expect(result).toBe('TOYOTA CAMRY 2020 2.5L');
      });

      it('handles missing engine', () => {
        const input = {
          maker: 'HONDA',
          model: 'CIVIC',
          year: 2019,
          userQuery: 'brake pads',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('HONDA CIVIC 2019 brake pads');
      });

      it('handles special characters in userQuery', () => {
        const input = {
          maker: 'BMW',
          model: 'X5',
          year: 2019,
          userQuery: 'oil filter (synthetic)',
          engine: 'B58',
        };

        const result = buildCleanSearch(input);

        expect(result).toContain('oil filter (synthetic)');
      });

      it('handles hyphenated model names', () => {
        const input = {
          maker: 'MERCEDES-BENZ',
          model: 'E-CLASS',
          year: 2020,
          userQuery: 'brake pads',
          engine: 'M264',
        };

        const result = buildCleanSearch(input);

        expect(result).toContain('MERCEDES-BENZ');
        expect(result).toContain('E-CLASS');
      });

      it('handles numbers in model names', () => {
        const input = {
          maker: 'AUDI',
          model: 'A4',
          year: 2021,
          userQuery: 'air filter',
          engine: 'DETA',
        };

        const result = buildCleanSearch(input);

        expect(result).toContain('A4');
      });
    });

    describe('minimal input', () => {
      it('handles only maker, model, year', () => {
        const input = {
          maker: 'TOYOTA',
          model: 'COROLLA',
          year: 2018,
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('TOYOTA COROLLA 2018');
      });

      it('handles maker, model, year, userQuery (most common)', () => {
        const input = {
          maker: 'HONDA',
          model: 'ACCORD',
          year: 2017,
          userQuery: 'oil filter',
        };

        const result = buildCleanSearch(input);

        expect(result).toBe('HONDA ACCORD 2017 oil filter');
      });
    });
  });

  describe('canonicalize', () => {
    it('uppercases input', () => {
      const result = canonicalize('toyota camry');
      expect(result).toBe('TOYOTA CAMRY');
    });

    it('trims whitespace', () => {
      const result = canonicalize('  honda accord  ');
      expect(result).toBe('HONDA ACCORD');
    });

    it('collapses multiple spaces', () => {
      const result = canonicalize('ford    f150');
      expect(result).toBe('FORD F150');
    });

    it('handles empty string', () => {
      const result = canonicalize('');
      expect(result).toBe('');
    });

    it('handles null/undefined gracefully', () => {
      expect(canonicalize(null)).toBe('');
      expect(canonicalize(undefined)).toBe('');
    });
  });

  describe('finalizeCleanSearch', () => {
    it('normalizes a complete cleanSearch string', () => {
      const input = '  TOYOTA   CAMRY  2020  brake pads  2.5L  ';
      const result = finalizeCleanSearch(input);

      expect(result).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');
      expect(result).not.toContain('  ');
    });

    it('uppercases the string', () => {
      const input = 'toyota camry 2020 brake pads 2.5l';
      const result = finalizeCleanSearch(input);

      expect(result).toBe('TOYOTA CAMRY 2020 BRAKE PADS 2.5L');
    });

    it('handles empty string', () => {
      const result = finalizeCleanSearch('');
      expect(result).toBe('');
    });
  });

  describe('integration scenarios', () => {
    it('produces identical output for English query (Phase 08 flow)', () => {
      // Simulate controller flow: English query → no translation → buildCleanSearch
      const userQueryEn = 'brake pads'; // Already English

      const input = {
        maker: 'TOYOTA',
        model: 'CAMRY',
        year: 2020,
        userQuery: userQueryEn,
        engine: '2.5L',
      };

      const result = buildCleanSearch(input);

      expect(result).toBe('TOYOTA CAMRY 2020 brake pads 2.5L');
    });

    it('produces correct output for translated Hebrew query (Phase 08 flow)', () => {
      // Simulate controller flow: Hebrew → dictionary → "brakes" → buildCleanSearch
      const userQueryEn = 'brakes'; // Translated from "בלמים"

      const input = {
        maker: 'KIA',
        model: 'SPORTAGE',
        year: 2017,
        subModel: 'LX',
        userQuery: userQueryEn,
        engine: 'G4FJ',
      };

      const result = buildCleanSearch(input);

      expect(result).toBe('KIA SPORTAGE 2017 LX brakes G4FJ');
    });

    it('handles mixed-script translated tokens (Phase 08 flow)', () => {
      // Simulate controller flow: "brake כיסוי" → "brake cover" → buildCleanSearch
      const userQueryEn = 'brake cover'; // Mixed → translated

      const input = {
        maker: 'BMW',
        model: 'X5',
        year: 2019,
        userQuery: userQueryEn,
        engine: 'B58',
      };

      const result = buildCleanSearch(input);

      expect(result).toBe('BMW X5 2019 brake cover B58');
    });
  });
});

