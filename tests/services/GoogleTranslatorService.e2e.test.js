/**
 * E2E tests for GoogleTranslatorService with real Google Cloud Translation API
 *
 * Phase 12: Optional e2e tests for Hebrew automotive terms
 *
 * These tests hit the LIVE Google Cloud Translation API and are SKIPPED by default.
 *
 * Requirements to run:
 * 1. GOOGLE_TRANSLATE_ENABLED=true
 * 2. GOOGLE_TRANSLATE_PROJECT_ID=<your-project-id>
 * 3. GOOGLE_APPLICATION_CREDENTIALS=<path-to-key.json>
 * 4. RUN_E2E_TRANSLATE=1
 *
 * Usage:
 *   export GOOGLE_TRANSLATE_ENABLED=true
 *   export GOOGLE_TRANSLATE_PROJECT_ID=carparts-474711
 *   export GOOGLE_APPLICATION_CREDENTIALS=/Users/alenwuhl/.config/gcloud/service-accounts/carparts-sa.json
 *   export RUN_E2E_TRANSLATE=1
 *   npm test -- tests/services/GoogleTranslatorService.e2e.test.js
 *
 * Network Calls: Yes (real API calls)
 * Cost: Yes (consumes Google Cloud Translation quota)
 * CI: Should be skipped in CI (no env vars set)
 *
 * @module tests/services/GoogleTranslatorService.e2e
 */

import { translateToEnglish, isConfigured } from '../../src/services/GoogleTranslatorService.js';

// Skip all tests if not explicitly enabled
const shouldRun =
  process.env.GOOGLE_TRANSLATE_ENABLED === 'true' &&
  process.env.RUN_E2E_TRANSLATE === '1';

const describeOrSkip = shouldRun ? describe : describe.skip;

describeOrSkip('GoogleTranslatorService E2E (Real API)', () => {
  beforeAll(() => {
    // Verify env setup
    expect(process.env.GOOGLE_TRANSLATE_ENABLED).toBe('true');
    expect(process.env.GOOGLE_TRANSLATE_PROJECT_ID).toBeTruthy();
    expect(process.env.GOOGLE_APPLICATION_CREDENTIALS).toBeTruthy();
    expect(isConfigured()).toBe(true);

    console.log('\n========================================');
    console.log('⚠️  RUNNING E2E TESTS WITH REAL API ⚠️');
    console.log('========================================');
    console.log('Project ID:', process.env.GOOGLE_TRANSLATE_PROJECT_ID);
    console.log('Credentials:', process.env.GOOGLE_APPLICATION_CREDENTIALS);
    console.log('These tests will consume Google Cloud Translation quota');
    console.log('========================================\n');
  });

  describe('Hebrew Automotive Terms', () => {
    it('translates "בלמים" (brakes) to English containing "brake"', async () => {
      const result = await translateToEnglish('בלמים');
      
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
      expect(result.toLowerCase()).toMatch(/brake/);
      
      console.log('✅ "בלמים" →', result);
    }, 10000); // 10s timeout for network call

    it('translates "מגבים" (wipers) to English containing "wiper"', async () => {
      const result = await translateToEnglish('מגבים');
      
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
      expect(result.toLowerCase()).toMatch(/wiper/);
      
      console.log('✅ "מגבים" →', result);
    }, 10000);

    it('translates "מסנן שמן" (oil filter) to English containing "oil filter"', async () => {
      const result = await translateToEnglish('מסנן שמן');
      
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
      const lower = result.toLowerCase();
      expect(lower).toMatch(/oil/);
      expect(lower).toMatch(/filter/);
      
      console.log('✅ "מסנן שמן" →', result);
    }, 10000);

    it('translates "פלאגים" (spark plugs) to English containing "plug"', async () => {
      const result = await translateToEnglish('פלאגים');
      
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
      const lower = result.toLowerCase();
      // Google may return "plugs" or "spark plugs" - accept either
      expect(lower).toMatch(/plug/);
      
      console.log('✅ "פלאגים" →', result);
    }, 10000);

    it('translates "רדיאטור" (radiator) to English containing "radiator"', async () => {
      const result = await translateToEnglish('רדיאטור');
      
      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');
      expect(result.toLowerCase()).toMatch(/radiator/);
      
      console.log('✅ "רדיאטור" →', result);
    }, 10000);
  });

  describe('Translation Quality', () => {
    it('returns trimmed strings with no leading/trailing whitespace', async () => {
      const result = await translateToEnglish('בלמים');
      
      expect(result).not.toMatch(/^\s/);
      expect(result).not.toMatch(/\s$/);
      
      console.log('✅ Result is trimmed:', JSON.stringify(result));
    }, 10000);

    it('handles multi-word Hebrew phrases', async () => {
      const result = await translateToEnglish('בלמים אחוריים');
      
      expect(result).toBeTruthy();
      const lower = result.toLowerCase();
      expect(lower).toMatch(/brake/);
      // May contain "rear" or "back" or similar
      
      console.log('✅ "בלמים אחוריים" →', result);
    }, 10000);

    it('handles mixed Hebrew with Latin characters', async () => {
      const result = await translateToEnglish('בלמים ABS');
      
      expect(result).toBeTruthy();
      const lower = result.toLowerCase();
      expect(lower).toMatch(/brake/);
      expect(lower).toMatch(/abs/);
      
      console.log('✅ "בלמים ABS" →', result);
    }, 10000);
  });

  describe('Error Handling', () => {
    it('throws 400 for empty strings', async () => {
      await expect(translateToEnglish('')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        status: 400,
      });
    });

    it('throws 400 for whitespace-only strings', async () => {
      await expect(translateToEnglish('   ')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        status: 400,
      });
    });
  });

  afterAll(() => {
    console.log('\n========================================');
    console.log('✅ E2E TESTS COMPLETE');
    console.log('========================================\n');
  });
});

