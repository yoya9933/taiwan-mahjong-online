import { describe, expect, it } from 'vitest';
import { getHandLayout } from '../../src/client/table/handLayout';

describe('responsive hand geometry', () => {
  it.each([320, 390, 430, 600, 844, 1280])('fits every tile at %i px', (width) => {
    for (const slots of [2, 5, 8, 11, 14, 17]) {
      for (const tray of [0, 180, 680]) {
        const layout = getHandLayout(width, 650, slots, tray);
        for (let i = 0; i < slots; i++) {
          const { x, y } = layout.position(i, i === slots - 1);
          expect(x).toBeGreaterThanOrEqual(4);
          expect(x + layout.tileW + 3).toBeLessThanOrEqual(width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y + layout.tileH + 10).toBeLessThanOrEqual(650);
        }
      }
    }
  });
  it('uses two touch-sized rows for 17 tiles on a 390px viewport', () => {
    const layout = getHandLayout(390, 700, 17, 160);
    expect(layout.rows).toBe(2);
    expect(layout.tileW).toBeGreaterThanOrEqual(38);
    expect(layout.trayAbove).toBe(true);
    expect(layout.position(0)).toEqual(layout.position(0, false));
    expect(layout.position(9).y).toBeGreaterThan(layout.position(0).y);
  });
});
