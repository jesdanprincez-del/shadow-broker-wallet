import { DEFAULT_SETTINGS, normalizeSettings } from '../SettingsContext';

describe('appearance settings', () => {
  it('defaults to dark mode', () => {
    expect(DEFAULT_SETTINGS.appearance).toBe('dark');
    expect(normalizeSettings(null).appearance).toBe('dark');
    expect(normalizeSettings({}).appearance).toBe('dark');
  });

  it('preserves explicit system, light and dark choices', () => {
    expect(normalizeSettings({ appearance: 'dark' }).appearance).toBe('dark');
    expect(normalizeSettings({ appearance: 'light' }).appearance).toBe('light');
    expect(normalizeSettings({ appearance: 'system' }).appearance).toBe('system');
  });

  it('falls back to dark for an invalid appearance value', () => {
    expect(normalizeSettings({ appearance: 'neon' as never }).appearance).toBe('dark');
  });
});
