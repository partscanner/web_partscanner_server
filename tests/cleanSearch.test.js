/**
 * Unit tests for cleanSearch functionality in OpenAIManager
 * Verifies that "component" is never injected and user queries are preserved
 */

const { generateCleanSearch } = require('../src/managers/OpenAIManager');

describe('generateCleanSearch', () => {
  const mockVehicle = {
    maker: 'KIA',
    model: 'SPORTAGE', 
    year: 2017
  };

  beforeEach(() => {
    // Set OpenAI to disabled mode for predictable testing
    process.env.OPENAI_ENABLED = 'false';
  });

  afterEach(() => {
    // Clean up env vars
    delete process.env.OPENAI_ENABLED;
  });

  test('should never inject "component" word for English query', async () => {
    const result = await generateCleanSearch({
      ...mockVehicle,
      userQuery: 'brakes G4FJ'
    });

    expect(result.cleanSearch).toContain('brakes G4FJ');
    expect(result.cleanSearch).not.toContain('component');
    expect(result.cleanSearch).toBe('KIA SPORTAGE 2017 brakes G4FJ');
    expect(result.telemetry.fallbackUsed).toBe(true);
  });

  test('should handle Hebrew query without injecting "component"', async () => {
    const result = await generateCleanSearch({
      ...mockVehicle,
      userQuery: 'צמיגים'
    });

    expect(result.cleanSearch).toContain('צמיגים');
    expect(result.cleanSearch).not.toContain('component');
    expect(result.cleanSearch).toBe('KIA SPORTAGE 2017 צמיגים');
    expect(result.telemetry.fallbackUsed).toBe(true);
  });

  test('should work without engine/subModel (schema compatibility)', async () => {
    const result = await generateCleanSearch({
      maker: 'HONDA',
      model: 'CIVIC',
      year: 2020,
      userQuery: 'oil filter'
      // No engine or subModel provided
    });

    expect(result.cleanSearch).toBe('HONDA CIVIC 2020 oil filter');
    expect(result.cleanSearch).not.toContain('component');
    expect(result.termsUsed).toHaveProperty('userQueryTerm', 'oil filter');
    expect(result.termsUsed.engine).toBeNull();
    expect(result.termsUsed.subModel).toBeNull();
  });

  test('should include engine when provided', async () => {
    const result = await generateCleanSearch({
      ...mockVehicle,
      engine: 'G4FJ',
      userQuery: 'spark plugs'
    });

    expect(result.cleanSearch).toBe('KIA SPORTAGE 2017 spark plugs G4FJ');
    expect(result.cleanSearch).not.toContain('component');
  });

  test('should have correct termsUsed structure with userQueryTerm', async () => {
    const result = await generateCleanSearch({
      ...mockVehicle,
      engine: 'G4FJ',
      subModel: 'LX',
      userQuery: 'brake pads'
    });

    expect(result.termsUsed).toEqual({
      maker: 'KIA',
      model: 'SPORTAGE',
      year: '2017',
      engine: 'G4FJ',
      subModel: 'LX',
      userQueryTerm: 'brake pads'
    });
  });
});
