import { beforeEach, describe, expect, it } from 'vitest';
import { BODY_VISUALS } from '../../src/lib/bodyVisuals';
import { SATELLITES_BY_PARENT } from '../../src/lib/satellites';
import {
  MOON_FOCUS_FIT,
  buildPlanetSystemLayout,
  moonFocusFor,
  systemMoonRadiusFactor,
} from '../../src/lib/systemView';
import { useAppStore } from '../../src/store/useAppStore';

describe('planet system view layout', () => {
  it('lays out planets and moons in planet-radius units', () => {
    const mars = buildPlanetSystemLayout('mars', Date.UTC(2026, 0, 1), 'visual')!;
    expect(mars.planetId).toBe('mars');
    expect(mars.planetRadius).toBe(1);
    expect(mars.moons.map((m) => m.def.id)).toEqual(['phobos', 'deimos']);
    const [phobos, deimos] = mars.moons;
    expect(deimos.orbitRadius).toBeGreaterThan(phobos.orbitRadius);
    expect(mars.fitRadius).toBeGreaterThan(deimos.orbitRadius);
    expect(mars.fitRadius).toBeCloseTo(deimos.orbitRadius * 1.16, 6);
    for (const moon of mars.moons) {
      const dir = Math.hypot(...moon.direction3);
      expect(dir).toBeCloseTo(1, 8);
      expect(Math.hypot(...moon.direction2)).toBeCloseTo(1, 8);
    }

    const earth = buildPlanetSystemLayout('earth', Date.UTC(2026, 0, 1), 'visual')!;
    expect(earth.moons).toHaveLength(1);
    expect(earth.moons[0].def.id).toBe('moon');
    expect(earth.moons[0].radius).toBeGreaterThan(0.2);
    expect(earth.moons[0].radius).toBeLessThan(0.32);
  });

  it('keeps real ratios in real size mode and handles moonless planets', () => {
    const jupiter = BODY_VISUALS.jupiter;
    const real = buildPlanetSystemLayout('jupiter', Date.UTC(2026, 0, 1), 'real')!;
    const ioReal = real.moons.find((m) => m.def.id === 'io')!;
    expect(ioReal.orbitRadius).toBeCloseTo(ioReal.def.orbitKm / jupiter.radiusKm, 10);
    expect(ioReal.radius).toBeCloseTo(ioReal.def.radiusKm / jupiter.radiusKm, 10);

    const visual = buildPlanetSystemLayout('jupiter', Date.UTC(2026, 0, 1), 'visual')!;
    const ioVisual = visual.moons.find((m) => m.def.id === 'io')!;
    expect(ioVisual.orbitRadius).toBeCloseTo(Math.sqrt(ioVisual.def.orbitKm / jupiter.radiusKm), 10);
    expect(visual.fitRadius).toBeGreaterThan(1);
    expect(visual.fitRadius).toBeLessThan(real.fitRadius);

    const mercury = buildPlanetSystemLayout('mercury', Date.UTC(2026, 0, 1), 'visual')!;
    expect(mercury.moons).toHaveLength(0);
    expect(mercury.fitRadius).toBe(2.4);

    expect(systemMoonRadiusFactor(SATELLITES_BY_PARENT.jupiter[0], jupiter.radiusKm, 'visual')).toBeGreaterThanOrEqual(0.035);
    expect(buildPlanetSystemLayout('unknown', 0, 'visual')).toBeNull();
  });

  it('resolves moon focus targets', () => {
    const phobos = moonFocusFor('phobos')!;
    expect(phobos.parentId).toBe('mars');
    expect(phobos.parentNameZh).toBe('火星');
    expect(phobos.fitRadius).toBe(MOON_FOCUS_FIT);
    expect(moonFocusFor('nope')).toBeNull();
  });
});

describe('star-map navigation state', () => {
  beforeEach(() => {
    useAppStore.setState({
      frame: 'solar',
      preset: 'full',
      systemId: null,
      moonId: null,
      bodyFilter: null,
      category: 'all',
      query: '',
      listOpen: false,
      inspectRequest: null,
    });
  });

  it('enters a planet system, filters its missions, and returns to solar', () => {
    const store = useAppStore.getState();
    store.enterSystem('mars');
    let s = useAppStore.getState();
    expect(s.systemId).toBe('mars');
    expect(s.moonId).toBeNull();
    expect(s.frame).toBe('solar');
    expect(s.bodyFilter).toBe('mars');
    expect(s.listOpen).toBe(true);

    s.enterMoon('phobos');
    s = useAppStore.getState();
    expect(s.systemId).toBe('mars');
    expect(s.moonId).toBe('phobos');
    expect(s.bodyFilter).toBe('mars');

    s.exitMoon();
    s = useAppStore.getState();
    expect(s.moonId).toBeNull();
    expect(s.systemId).toBe('mars');

    s.exitSystem();
    s = useAppStore.getState();
    expect(s.systemId).toBeNull();
    expect(s.moonId).toBeNull();
    expect(s.frame).toBe('solar');
    expect(s.bodyFilter).toBeNull();
  });

  it('routes Earth to the existing Earth–Moon frame and keeps Sun as a filter only', () => {
    const store = useAppStore.getState();
    store.enterSystem('earth');
    let s = useAppStore.getState();
    expect(s.frame).toBe('earthMoon');
    expect(s.systemId).toBeNull();
    expect(s.moonId).toBeNull();
    expect(s.bodyFilter).toBe('earth');

    s.enterMoon('moon');
    s = useAppStore.getState();
    expect(s.frame).toBe('earthMoon');
    expect(s.moonId).toBe('moon');
    expect(s.bodyFilter).toBe('earth');

    s.exitSystem();
    s = useAppStore.getState();
    expect(s.frame).toBe('solar');
    expect(s.moonId).toBeNull();

    s.enterSystem('sun');
    s = useAppStore.getState();
    expect(s.systemId).toBeNull();
    expect(s.bodyFilter).toBe('sun');
  });

  it('clears focus on preset change, frame change and reset', () => {
    useAppStore.getState().enterSystem('jupiter');
    useAppStore.getState().setPreset('inner');
    expect(useAppStore.getState().systemId).toBeNull();
    expect(useAppStore.getState().moonId).toBeNull();

    useAppStore.getState().enterMoon('io');
    useAppStore.getState().setFrame('earthMoon');
    expect(useAppStore.getState().systemId).toBeNull();
    expect(useAppStore.getState().moonId).toBeNull();

    useAppStore.getState().enterSystem('mars');
    useAppStore.getState().resetView();
    expect(useAppStore.getState().systemId).toBeNull();
    expect(useAppStore.getState().moonId).toBeNull();
  });
});
