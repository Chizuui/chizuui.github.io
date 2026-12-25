const root = document.documentElement;
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

const works = $$('.tile a').map(link => ({
    link,
    image: $('img', link),
    name: $('span', link).textContent,
    theme: link.dataset.theme,
    full: link.dataset.full
}));
const posters = works.filter(work => work.link.closest('.poster'));
const setTheme = theme => { root.dataset.theme = theme; };
const canHover = matchMedia('(hover: hover)').matches;

/* ---------- Motion ----------
   On for everyone by choice, even where the system asks for reduced motion.
   "Pause animation" turns it off and is remembered. */
const store = {
    get() { try { return localStorage.getItem('chizui-motion'); } catch { return null; } },
    set(value) { try { localStorage.setItem('chizui-motion', value); } catch { /* private mode: applies to this visit only */ } }
};
let motion = store.get() !== 'off';
const motionToggle = $('.motion-toggle');
function applyMotion() {
    root.classList.toggle('motion', motion);
    motionToggle.textContent = motion ? 'Pause animation' : 'Play animation';
    mosaic?.setMoving(motion);
}

/* ---------- Opening ----------
   The wordmark sharpens on a dark cover, then the cover breaks into blocks and clears.
   Resolves when it starts to clear, so the hero artwork builds up behind it. Any input skips it. */
async function playOpening() {
    if (!root.classList.contains('intro')) return;
    const logo = Object.assign(new Image(), { crossOrigin: 'anonymous', src: 'Assets/Preview/wordmark.webp' });
    await Promise.race([logo.decode().catch(() => {}), new Promise(done => setTimeout(done, 1000))]);
    // On a slow connection the cover has already lifted, or soon will. Never cover a page someone is reading.
    if (performance.now() > 2500) return root.classList.remove('intro');

    const SHARPEN = 80, CLEAR = 720, SWEEP = 650, FLASH = 110; // ms
    const order = (x, y) => x * .6 + Math.random() * .4; // which blocks go first; x and y run 0 to 1
    const [width, height] = [innerWidth, innerHeight];
    const style = getComputedStyle(root);
    const [ink, paper, pop] = ['--ink', '--bg', '--pop'].map(name => style.getPropertyValue(name));
    const canvas = Object.assign(document.createElement('canvas'), { className: 'curtain', ariaHidden: 'true' });
    const context = canvas.getContext('2d');
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * scale;
    canvas.height = height * scale;
    context.scale(scale, scale);
    context.imageSmoothingEnabled = false;

    // The same wordmark at growing resolutions. Without it the cover simply clears.
    const ratio = logo.naturalHeight / logo.naturalWidth;
    const mark = { width: Math.min(width * .72, 1200) };
    mark.height = mark.width * ratio;
    const marks = !ratio ? [] : [18, 36, 72, 144, mark.width * scale].map(across => {
        const small = Object.assign(document.createElement('canvas'), { width: across, height: across * ratio });
        const pen = small.getContext('2d');
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(logo, 0, 0, small.width, small.height);
        pen.globalCompositeOperation = 'source-in';
        pen.fillStyle = paper;
        pen.fillRect(0, 0, small.width, small.height);
        return small;
    });

    // A third of the blocks are double size, like in the hero.
    const cell = Math.ceil(Math.max(width, height) / 36);
    const blocks = [];
    for (let y = 0; y < height; y += cell * 2) for (let x = 0; x < width; x += cell * 2) {
        const size = Math.random() < .34 ? cell * 2 : cell;
        for (let dy = 0; dy < cell * 2; dy += size) for (let dx = 0; dx < cell * 2; dx += size) {
            blocks.push([x + dx, y + dy, size, CLEAR + SWEEP * order((x + dx) / width, (y + dy) / height)]);
        }
    }

    let skipped = false;
    const inputs = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    const skip = () => { skipped = true; };
    inputs.forEach(type => addEventListener(type, skip, { passive: true }));

    await new Promise(clearing => {
        let start;
        requestAnimationFrame(function draw(now) {
            const time = now - (start ??= now);
            if (skipped || time > CLEAR) clearing();
            if (skipped || time > CLEAR + SWEEP + FLASH) {
                inputs.forEach(type => removeEventListener(type, skip));
                root.classList.remove('intro');
                return canvas.remove();
            }
            context.fillStyle = ink;
            context.fillRect(0, 0, width, height);
            const sharp = marks[Math.min(marks.length - 1, Math.floor(time / SHARPEN))];
            if (sharp) context.drawImage(sharp, (width - mark.width) / 2, (height - mark.height) / 2, mark.width, mark.height);
            context.fillStyle = pop;
            for (const [x, y, size, at] of blocks) {
                if (time > at + FLASH) context.clearRect(x, y, size, size);
                else if (time > at) context.fillRect(x, y, size, size);
            }
            if (!canvas.isConnected) { document.body.append(canvas); root.classList.remove('intro'); }
            requestAnimationFrame(draw);
        });
    });
}
const opened = playOpening().catch(() => root.classList.remove('intro')); // decoration only: never hold up the page

/* ---------- Hero ---------- */
const hero = $('.hero');
const heroImage = $('.hero-art');
const pickerRow = $('.picker-row');
let mosaic = null;
let current = 0;
let heroInView = true;
let autoplay = true;
let request = 0;

// Always a fresh image: Firefox refuses to decode one whose source was just swapped.
async function load(source) {
    const art = Object.assign(new Image(), source);
    await art.decode();
    return art;
}

async function showPoster(index) {
    current = (index + posters.length) % posters.length;
    const mine = ++request;
    const { image, name, theme } = posters[current];
    [...pickerRow.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
    $('.picker-name').textContent = name;
    const small = image.getAttribute('src');
    const source = { srcset: `${small} 640w, ${small.replace('.webp', '-1280.webp')} 1280w`, src: small };
    try {
        // The picker already downloaded the small version, so a click answers at once and the sharp one follows.
        const quick = await load({ src: small });
        if (mine !== request) return;
        Object.assign(heroImage, source, { alt: image.alt });
        mosaic?.show(quick);
        setTheme(theme);
        const sharp = await load({ sizes: heroImage.sizes, ...source });
        if (mine !== request) return;
        mosaic?.sharpen(sharp);
    } catch { /* a failed download keeps whatever is on screen */ }
    if (mine === request) queueNext();
}

// The next poster comes in until the visitor picks one, scrolls on or pauses.
let nextTimer;
function queueNext() {
    clearTimeout(nextTimer);
    nextTimer = setTimeout(() => {
        if (motion && autoplay && heroInView && !document.hidden && !viewer.open) showPoster(current + 1);
        else queueNext();
    }, 7000);
}

posters.forEach(({ image, name }, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.append(Object.assign(new Image(), { src: image.getAttribute('src'), alt: '', width: 64, height: 80 }));
    button.addEventListener('click', () => { autoplay = false; showPoster(index); });
    pickerRow.append(button);
});
$('.picker').hidden = false;
$('.picker-open').addEventListener('click', () => openViewer(works.indexOf(posters[current])));
motionToggle.addEventListener('click', () => {
    motion = !motion;
    store.set(motion ? 'on' : 'off');
    applyMotion();
    if (motion) { autoplay = true; showPoster(current + 1); }
});

new IntersectionObserver(([entry]) => {
    heroInView = entry.intersectionRatio > .5;
    if (heroInView) setTheme(posters[current].theme);
    mosaic?.setActive(entry.isIntersecting);
}, { threshold: [0, .5, .51] }).observe(hero);

import('./hero.js?v=4.0.3')
    .then(({ createMosaic }) => {
        mosaic = createMosaic(hero, heroImage, () => { mosaic = null; hero.classList.remove('has-canvas'); });
        hero.classList.add('has-canvas');
        mosaic.setMoving(motion);
    })
    .catch(() => { /* No WebGL: the plain image is already in place. */ })
    .finally(() => opened.then(() => showPoster(current)));

/* ---------- Work wall ---------- */
// Same idea as the hero: a tile is a few big blocks at the edge of the screen and sharp once enough of it shows.
// Scrolling only sets the goal. Tiles walk there one step at a time, so a jumpy mouse wheel still looks smooth.
const columns = [5, 9, 16, 28, 52]; // blocks across, per step; the step after the last is the sharp image
const thresholds = columns.map((_, i) => (i + 1) * .09); // sharp from 45% visible, so nothing you stop at stays blurred
const tiles = new Map();

function walk(tile) {
    clearTimeout(tile.timer);
    if (!tile.source || tile.step === tile.goal) return;
    tile.step += Math.sign(tile.goal - tile.step);
    const { canvas, source } = tile;
    const across = columns[tile.step];
    canvas.hidden = !across;
    if (across) {
        canvas.width = across;
        canvas.height = Math.round(across * source.height / source.width);
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    }
    tile.timer = setTimeout(walk, 70, tile);
}

const reveal = new IntersectionObserver(entries => entries.forEach(({ target, intersectionRatio }) => {
    const tile = tiles.get(target);
    tile.goal = thresholds.filter(threshold => intersectionRatio >= threshold).length;
    walk(tile);
}), { threshold: [0, ...thresholds] });

async function pixelate(frame, image) {
    const canvas = Object.assign(document.createElement('canvas'), { className: 'blocks', hidden: true });
    const tile = { canvas, step: -1, goal: 0 };
    tiles.set(frame, tile);
    frame.append(canvas);
    image.classList.add('waiting');
    reveal.observe(frame);
    if (!image.complete) await new Promise(done => { image.onload = image.onerror = done; });
    // A tiny copy, so scrolling never has to decode the full image again.
    try { tile.source = await createImageBitmap(image, { resizeWidth: columns.at(-1) }); walk(tile); } catch { /* show whatever loaded */ }
    image.classList.remove('waiting');
}

// Touch screens have no hover, so the piece crossing the middle of the screen sets the palette.
const centre = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting && motion) setTheme(entry.target.dataset.theme);
}), { rootMargin: '-49% 0px -50% 0px' });

let hoverTimer;
works.forEach(({ link, image, theme }, index) => {
    const frame = Object.assign(document.createElement('div'), { className: 'tile-image' });
    image.replaceWith(frame);
    frame.append(image);
    pixelate(frame, image);
    if (canHover) {
        // A short delay, so crossing the wall with the mouse doesn't flash every palette.
        link.addEventListener('pointerenter', () => { if (motion) hoverTimer = setTimeout(setTheme, 140, theme); });
        link.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
    } else centre.observe(link);
    link.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openViewer(index);
    });
});

/* ---------- Viewer ---------- */
const viewer = $('.viewer');
let viewed = 0;
function view(index) {
    viewed = (index + works.length) % works.length;
    const { link, image, name, theme, full } = works[viewed];
    const large = $('.viewer-image');
    large.src = full;
    large.alt = image.alt;
    $('.viewer-name').textContent = name;
    const source = $('.viewer-source');
    source.href = link.href;
    source.textContent = link.href.includes('instagram') ? 'See it on Instagram'
        : link.href.includes('facebook') ? 'See it on Facebook' : 'Open the image';
    setTheme(theme);
}
function openViewer(index) {
    view(index);
    viewer.showModal();
    root.classList.add('is-locked');
}
$('.viewer-prev').addEventListener('click', () => view(viewed - 1));
$('.viewer-next').addEventListener('click', () => view(viewed + 1));
$('.viewer-close').addEventListener('click', () => viewer.close());
viewer.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') view(viewed - 1);
    if (event.key === 'ArrowRight') view(viewed + 1);
});
viewer.addEventListener('close', () => {
    root.classList.remove('is-locked');
    if (heroInView) setTheme(posters[current].theme);
});

/* ---------- Brief ---------- */
const form = $('#brief-form');
const briefText = $('.brief-text');
const copyStatus = $('.copy-status');

function updateBrief() {
    const service = form.elements.service;
    const chosen = $(`[value="${service.value}"]`, form);
    const extras = [];
    let total = Number(chosen.dataset.base);
    $$('.extras', form).forEach(group => {
        group.hidden = group.disabled = group.dataset.for !== service.value;
        if (group.hidden) return;
        $$('input', group).forEach(input => {
            const quantity = input.type === 'number' ? Math.max(0, Math.floor(input.valueAsNumber || 0)) : Number(input.checked);
            if (!quantity) return;
            extras.push(quantity > 1 ? `${input.dataset.name} x${quantity}` : input.dataset.name);
            total += quantity * Number(input.dataset.price || 0);
        });
    });
    const { about, links, date } = form.elements;
    // No data-base means the service is quoted per piece.
    const estimate = total ? `Starts at $${total}` : 'I\'ll quote this one';
    const lines = [
        `Hi Chizui! I'd like to commission ${chosen.dataset.label}.`,
        about.value.trim() && `Who it's for: ${about.value.trim()}`,
        extras.length && `Extras: ${extras.join(', ')}`,
        links.value.trim() && `References: ${links.value.trim()}`,
        date.value && `Needed by: ${new Date(`${date.value}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`,
        total && `Estimate from your site: from $${total}`
    ].filter(Boolean);
    briefText.textContent = lines.join('\n');
    $('.estimate').textContent = estimate;
    const vgen = $('.open-vgen');
    vgen.hidden = !chosen.dataset.url;
    if (chosen.dataset.url) vgen.href = chosen.dataset.url;
    $('.send-email').href = `mailto:keju@chizuui.com?subject=${encodeURIComponent(`Commission: ${$('strong', chosen.parentElement).textContent}`)}&body=${encodeURIComponent(briefText.textContent)}`;
    copyStatus.textContent = '';
}
form.addEventListener('input', updateBrief);
form.addEventListener('submit', event => event.preventDefault());
$('.copy-brief').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(briefText.textContent);
        copyStatus.textContent = 'Brief copied. Paste it into your request.';
    } catch {
        getSelection().selectAllChildren(briefText);
        copyStatus.textContent = 'Your browser blocked copying. The brief is selected, so press Ctrl+C or Cmd+C.';
    }
});
updateBrief();

/* ---------- Floating button: only where no other request button is on screen ---------- */
const floating = $('.floating-cta');
const covered = new Set();
const cover = new IntersectionObserver(entries => {
    entries.forEach(({ target, isIntersecting }) => covered[isIntersecting ? 'add' : 'delete'](target));
    floating.hidden = covered.size > 0;
});
[$('.hero-copy .button'), $('.request')].forEach(element => cover.observe(element));

applyMotion();
