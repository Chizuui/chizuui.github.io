import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const posterLinks = [
    'https://www.instagram.com/p/DIATJgmTR5A/', 'https://www.instagram.com/p/DHA6sUEzA-r/',
    'https://www.instagram.com/p/DJMTrq9zUdq/', 'https://www.instagram.com/p/DI8359JzzZO/',
    'https://www.instagram.com/p/DGPUvpWzdsJ/', 'https://www.instagram.com/p/DGznEsGxW2n/',
    'https://www.instagram.com/p/DF9FMJyT4Ua/', 'https://www.facebook.com/share/p/19CBXvKZwx/'
];
// Animation is on by default, so tests that need a still page start with it paused.
const calm = page => page.addInitScript(() => localStorage.setItem('chizui-motion', 'off'));

test('every artwork, link and local file is in place', async ({ page, request }) => {
    await calm(page);
    await page.goto('/');
    expect(await page.locator('.poster a').evaluateAll(links => links.map(link => link.href))).toEqual(posterLinks);
    await expect(page.locator('.wide a')).toHaveCount(5);
    const html = await (await request.get('/')).text();
    expect(html).not.toContain('chizui.dev');
    const files = [...html.matchAll(/(?:src|href|data-full)="((?:Assets|style|script)[^"]*)"/g)].map(match => match[1]);
    const large = [1, 2, 3, 4, 5, 6, 7, 8].map(number => `Assets/Preview/poster${number}-1280.webp`);
    for (const file of new Set([...files, ...large, 'hero.js', 'Assets/cover.jpg'])) {
        expect((await request.head(`/${file}`)).status(), file).toBe(200);
    }
});

test('the brief adds up prices and follows the chosen service', async ({ page }) => {
    await calm(page);
    await page.goto('/#request');
    const brief = page.locator('.brief-text');
    const estimate = page.locator('.estimate');
    await expect(estimate).toHaveText('Starts at $16');
    await page.locator('[data-for=overlay]').getByLabel('Editable .PSD file').check();
    await page.getByLabel('Extra slides').fill('2');
    await expect(estimate).toHaveText('Starts at $41');
    await expect(brief).toContainText('Extras: Editable .PSD file, Extra slide x2');

    await page.getByRole('radio', { name: /Website/ }).check();
    await expect(estimate).toHaveText('Starts at $30');
    await expect(brief).not.toContainText('.PSD');
    await expect(page.locator('.open-vgen')).toHaveAttribute('href', /website-project-for-vtuber-artist/);
    await page.getByLabel('Custom domain setup').check();
    await page.getByLabel('Who is it for?').fill('A fox VTuber & friends');
    await expect(estimate).toHaveText('Starts at $40');
    const mail = new URL(await page.locator('.send-email').getAttribute('href'));
    expect(mail.pathname).toBe('keju@chizuui.com');
    expect(mail.searchParams.get('body')).toContain('A fox VTuber & friends');

    await page.getByRole('radio', { name: /Poster/ }).check();
    await expect(estimate).toHaveText('Starts at $20');
    await page.locator('[data-for=poster]').getByLabel('Editable .PSD file').check();
    await expect(estimate).toHaveText('Starts at $25');
    // Posters have no VGen listing yet, so only copy and email are offered.
    await expect(page.locator('.open-vgen')).toBeHidden();
});

test('copying the brief works, and says so when the browser blocks it', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await calm(page);
    await page.goto('/#request');
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.locator('.copy-status')).toHaveText(/^Brief copied/);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('commission a stream overlay');
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
    await page.getByRole('button', { name: 'Copy brief' }).click();
    await expect(page.locator('.copy-status')).toHaveText(/blocked copying/);
    expect(await page.evaluate(() => getSelection().toString())).toContain('commission a stream overlay');
});

test('animation plays by default, and pausing it is remembered', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/motion/);
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'castorice', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Pause animation' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/motion/);
});

test('the opening plays once and can be skipped', async ({ page }) => {
    // The opening is dropped when the page took over 2.5 s to start. A frozen clock keeps a busy computer from triggering that.
    await page.addInitScript(() => {
        performance.now = () => 0;
        window.seen = [];
        new MutationObserver(changes => changes.forEach(({ addedNodes, removedNodes }) => {
            if ([...addedNodes].some(node => node.className === 'curtain')) {
                seen.push('on');
                if (sessionStorage.skip) dispatchEvent(new KeyboardEvent('keydown'));
                requestAnimationFrame(() => requestAnimationFrame(() => seen.push(document.querySelector('.curtain') ? 'still on' : 'skipped')));
            }
            if ([...removedNodes].some(node => node.className === 'curtain')) seen.push('off');
        })).observe(document, { childList: true, subtree: true });
    });
    const seen = () => page.evaluate(() => window.seen.join());
    await page.goto('/');
    await expect.poll(seen).toBe('on,still on,off');
    await expect(page.locator('html')).not.toHaveClass(/intro/);
    await page.evaluate(() => { sessionStorage.skip = 1; });
    await page.reload();
    await expect.poll(seen).toMatch(/^on,(off,skipped|skipped,off)$/);
});

test('the opening stays away from section links and paused animation, and never traps the page', async ({ page }) => {
    await page.goto('/#request');
    // Links to a section go straight there, and paused animation has no opening.
    for (const [path, choice] of [['/#request', 'on'], ['/', 'off']]) {
        await page.evaluate(choice => localStorage.setItem('chizui-motion', choice), choice);
        await page.goto('about:blank');
        await page.goto(path, { waitUntil: 'commit' });
        await page.waitForFunction(() => document.querySelector('.picker-row button'));
        expect(await page.evaluate(() => document.documentElement.matches('.intro') || !!document.querySelector('.curtain')), path).toBe(false);
    }

    // Script never arrives: the cover lifts on its own.
    await page.evaluate(() => localStorage.clear());
    await page.route('**/script.js*', route => route.abort());
    await page.goto('about:blank');
    await page.goto('/');
    const cover = () => page.evaluate(() => getComputedStyle(document.documentElement, '::before').visibility);
    await expect(page.locator('html')).toHaveClass(/intro/);
    await expect.poll(cover).toBe('hidden');
});

test('picking a poster changes the artwork and the page palette, also when going back', async ({ page }) => {
    await calm(page);
    // Firefox rejects decode() on a visible image whose source was just swapped. Chromium rarely does, so force it.
    await page.addInitScript(() => {
        const original = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = function () { return this.isConnected ? Promise.reject(new DOMException('swapped', 'EncodingError')) : original.call(this); };
    });
    await page.goto('/');
    // The large file never arrives: the click still has to answer from the small one.
    await page.route('**/poster6-1280.webp', () => {});
    await page.getByRole('button', { name: "Kal'tsit, Arknights" }).click();
    await expect(page.locator('.hero-art')).toHaveAttribute('src', 'Assets/Preview/poster6.webp');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'kaltsit');
    await page.getByRole('button', { name: 'Castorice, Honkai: Star Rail' }).click();
    await expect(page.locator('.hero-art')).toHaveAttribute('src', 'Assets/Preview/poster1.webp');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'castorice');
});

test('tiles break into blocks at both edges of the screen, every time', async ({ page }) => {
    await page.goto('/');
    const tile = page.locator('.tile-image').nth(3);
    const blocks = tile.locator('.blocks');
    // Share of the tile left on screen: positive = entering from below, negative = leaving at the top.
    const scrollTo = share => tile.evaluate((element, share) => {
        const { top, height } = element.getBoundingClientRect();
        scrollBy({ top: top + (share > 0 ? share * height - innerHeight : (1 + share) * height), behavior: 'instant' });
    }, share);
    for (const share of [.2, 1, -.2, -1, .2, 1]) {
        await scrollTo(share);
        if (Math.abs(share) === 1) await expect(blocks).toBeHidden();
        else {
            await expect(blocks).toBeVisible();
            await expect(blocks).toHaveJSProperty('width', 16);
        }
    }
    await scrollTo(.2);
    await page.evaluate(() => document.querySelector('.motion-toggle').click());
    await expect(blocks).toBeHidden();
});

test('without WebGL the plain artwork stays and the picker still works', async ({ page }) => {
    await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl2' ? null : original.call(this, kind, ...rest); };
    });
    await calm(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Shu, Arknights' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'shu');
    await expect(page.locator('.hero-canvas')).toHaveCount(0);
    await expect(page.locator('.hero-art')).toHaveCSS('opacity', '1');
});

test('the viewer opens, steps with arrow keys and returns focus', async ({ page }) => {
    await calm(page);
    await page.goto('/');
    const first = page.locator('.tile a').first();
    await first.click();
    const viewer = page.getByRole('dialog', { name: 'Artwork' });
    await expect(viewer.locator('.viewer-image')).toHaveAttribute('src', 'Assets/Poster/poster1.webp');
    await expect(viewer.getByRole('link', { name: 'See it on Instagram' })).toHaveAttribute('href', posterLinks[0]);
    await page.keyboard.press('ArrowRight');
    await expect(viewer.locator('.viewer-image')).toHaveAttribute('src', 'Assets/Other/2.webp');
    await page.keyboard.press('Escape');
    await expect(viewer).not.toBeVisible();
    await expect(first).toBeFocused();
});

test('without JavaScript the work, prices and contact links are still there', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(baseURL);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.tile img').first()).toHaveCSS('opacity', '1');
    await expect(page.getByText('From $16', { exact: true })).toBeVisible();
    await expect(page.locator('.links a[href="https://vgen.co/ChizzUI"]')).toBeVisible();
    await context.close();
});

test('commissions can be switched to closed from one attribute', async ({ page }) => {
    await calm(page);
    await page.goto('/');
    await expect(page.locator('.lead')).toContainText('Commissions are open', { useInnerText: true });
    await page.evaluate(() => { document.documentElement.dataset.commissions = 'closed'; });
    await expect(page.locator('.lead')).toContainText('Commissions are closed', { useInnerText: true });
    await expect(page.locator('.lead')).not.toContainText('Commissions are open', { useInnerText: true });
});

test('every palette is readable', async ({ page }) => {
    await calm(page);
    await page.goto('/');
    const ratios = await page.evaluate(() => {
        const themes = [...new Set([...document.querySelectorAll('[data-theme]')].map(element => element.dataset.theme))];
        const channel = value => (value /= 255) <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
        const luminance = colour => { const [r, g, b] = colour.match(/[\d.]+/g).map(Number).map(channel); return .2126 * r + .7152 * g + .0722 * b; };
        const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };
        return themes.map(theme => {
            document.documentElement.dataset.theme = theme;
            const style = getComputedStyle(document.documentElement);
            const read = name => style.getPropertyValue(name);
            return { theme, ink: ratio(read('--ink'), read('--bg')), pop: ratio(read('--pop'), read('--bg')) };
        });
    });
    expect(ratios).toHaveLength(11);
    for (const { theme, ink, pop } of ratios) {
        expect(ink, `${theme} text`).toBeGreaterThanOrEqual(6);
        expect(pop, `${theme} accent`).toBeGreaterThanOrEqual(4.5);
    }
});

test('no accessibility violations and no sideways scroll', async ({ page }) => {
    await calm(page);
    await page.goto('/');
    await page.locator('details').evaluateAll(all => all.forEach(element => { element.open = true; }));
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(node => node.target).join(' | ')}`)).toEqual([]);
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    }
});
