import {
  buildColors,
  DASHBOARD_DESIGNS,
  LOGO_STYLES,
  PALETTE_IDS,
  PALETTES,
  type PaletteId,
} from '../index';

describe('theme palettes and design options', () => {
  it('keeps the default gold palette identical to the v1.1.0 base tokens', () => {
    const c = buildColors(true, 'gold');
    expect(c.bg).toBe('#070A0F');
    expect(c.surface).toBe('#0F1621');
    expect(c.accent).toBe('#E8B44A');
    expect(c.accentText).toBe('#1A1205');
    expect(c.heroBg).toBe('#0C131D');
    expect(c.text).toBe('#F3F6FA');
    expect(buildColors(false, 'gold').bg).toBe('#F3F5F9');
  });

  it('exposes unique, complete logo styles and dashboard designs', () => {
    expect(new Set(LOGO_STYLES.map(s => s.id)).size).toBe(LOGO_STYLES.length);
    expect(LOGO_STYLES.map(s => s.id)).toEqual(['circle', 'rounded', 'squircle', 'ring', 'glass']);
    expect(new Set(DASHBOARD_DESIGNS.map(d => d.id)).size).toBe(DASHBOARD_DESIGNS.length);
    expect(DASHBOARD_DESIGNS.map(d => d.id)).toEqual(['classic', 'aurora', 'grid', 'minimal']);
  });

  it('provides distinct dark and light tokens for every palette', () => {
    expect(PALETTES.map(p => p.id)).toEqual(PALETTE_IDS);
    const darkAccents = new Set<string>();
    const lightAccents = new Set<string>();
    for (const id of PALETTE_IDS as PaletteId[]) {
      const dark = buildColors(true, id);
      const light = buildColors(false, id);
      expect(dark.dark).toBe(true);
      expect(light.dark).toBe(false);
      expect(dark.accent).toMatch(/^#[0-9A-F]{6}$/i);
      expect(light.accent).toMatch(/^#[0-9A-F]{6}$/i);
      expect(dark.accentSoft).toMatch(/^rgba\(/);
      expect(dark.heroBg).not.toBe(light.heroBg);
      expect(dark.heroText).toBeTruthy();
      expect(dark.success).not.toBe(dark.danger);
      darkAccents.add(dark.accent);
      lightAccents.add(light.accent);
    }
    expect(darkAccents.size).toBe(PALETTE_IDS.length);
    expect(lightAccents.size).toBe(PALETTE_IDS.length);
  });
});
