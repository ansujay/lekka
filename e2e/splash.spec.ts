// The launch images in public/splash and their <link>s in index.html come
// from scripts/make-splash.mjs: every link points at a file of the size its
// media query describes, in both colour schemes and orientations.
import { readFileSync, existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const html = readFileSync('index.html', 'utf8');
const links = [...html.matchAll(/<link rel="apple-touch-startup-image" media="([^"]+)" href="%BASE_URL%(splash\/[^"]+)" \/>/g)];

test.describe('launch images', () => {
  test('cover each size in light and dark, portrait and landscape', () => {
    expect(links.length).toBeGreaterThanOrEqual(40);
    expect(links.length % 4).toBe(0);
  });

  test('each link names an existing PNG of the size its media query describes', () => {
    for (const [, media = '', href = ''] of links) {
      const m = /device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: (portrait|landscape)\) and \(prefers-color-scheme: (light|dark)\)/.exec(media);
      expect(m, media).not.toBeNull();
      const [, w, h, r, orient, scheme] = m!;
      const [pw, ph] = orient === 'portrait' ? [+w! * +r!, +h! * +r!] : [+h! * +r!, +w! * +r!];
      expect(href).toBe(`splash/splash-${pw}x${ph}-${scheme}.png`);
      const path = `public/${href}`;
      expect(existsSync(path), path).toBe(true);
      const png = readFileSync(path);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([pw, ph]);
    }
  });
});
