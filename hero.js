// Mosaic hero. One full-size quad; every effect is a decision made per block:
// is this block missing, a flat colour, or the real image?
// The flat page colour is never drawn here: empty blocks are transparent and CSS shows through.

const VERTEX = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uOld, uNew;
uniform vec2 uSize;      // hero size, CSS px
uniform vec4 uFrame;     // artwork box x, y, w, h, CSS px
uniform vec2 uPointer;
uniform float uPointerOn, uDpr, uCell, uTime, uMix, uHasOld, uStacked;
out vec4 color;

float hash(vec2 v) {
    vec3 q = fract(vec3(v.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z) * .98 + .01; // never exactly 0, which would pass every threshold
}

// object-fit: cover; object-position: 50% 15%. Keep in step with .hero-art in style.css.
vec2 fit() { return uFrame.z / uFrame.w > .8 ? vec2(uFrame.z, uFrame.z / .8) : vec2(uFrame.w * .8, uFrame.w); }
vec2 toUv(vec2 px) {
    vec2 size = fit();
    return abs((px - uFrame.xy - (uFrame.zw - size) * vec2(.5, .15)) / size);
}

// One flat colour for a whole block, whatever size the image was uploaded at.
vec3 flatColor(sampler2D art, vec2 uv, float cell) {
    return textureLod(art, uv, log2(cell * float(textureSize(art, 0).y) / fit().y)).rgb;
}

void main() {
    vec2 px = gl_FragCoord.xy / uDpr;
    px.y = uSize.y - px.y;

    // A third of the blocks are double size, like the pixel lettering in the posters.
    float cell = uCell;
    vec2 id = floor(px / (cell * 2.));
    if (hash(id + 11.) < .34) cell *= 2.;
    else id = floor(px / cell) + 500.;
    vec2 mid = (floor(px / cell) + .5) * cell;
    float h = hash(id);
    // One block in five near the edge slowly re-rolls, so the edge never looks frozen.
    if (hash(id + 3.) > .8) h = hash(id + floor(uTime * .5 + h * 9.) * 1.7);

    // How far inside the artwork this block sits, along the side that dissolves.
    float spill = uCell * 5.;
    float inside = uStacked > .5 ? (uFrame.y + uFrame.w - mid.y) / spill : (mid.x - uFrame.x) / spill;
    // The lower bound keeps stray blocks clear of the text column.
    float alpha = step(h, smoothstep(-.45, .6, inside)) * step(uFrame.y, px.y);
    float flatness = step(smoothstep(0., 1.3, inside), h);

    float near = 1. - distance(mid, uPointer) / (uCell * 5. * uPointerOn + .001);
    flatness = max(flatness, step(h * .85 + .05, near));

    // Blocks take turns: image > its flat colour > next flat colour > next image.
    float along = uStacked > .5 ? mid.y / uSize.y : 1. - mid.x / uSize.x;
    float turn = clamp((uMix * 1.7 - along * .7 - h * .5) / .5, 0., 1.);
    if (turn > 0. && turn < 1.) flatness = 1.;

    vec2 uv = toUv(px), flatUv = toUv(mid);
    vec3 before = flatness > .5 ? flatColor(uOld, flatUv, cell) : texture(uOld, uv).rgb;
    vec3 after = flatness > .5 ? flatColor(uNew, flatUv, cell) : texture(uNew, uv).rgb;
    float swap = smoothstep(.3, .7, turn);
    alpha *= mix(uHasOld, 1., step(.3, turn));
    color = vec4(mix(mix(after, before, uHasOld), after, swap) * alpha, alpha);
}`;

const DURATION = 1300;

/** Draws `img` as a mosaic inside `hero`. Throws when WebGL 2 is missing; the plain <img> then stays visible. */
export function createMosaic(hero, img, onLost) {
    const canvas = document.createElement('canvas');
    canvas.className = 'hero-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL 2 is unavailable');

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Shader failed');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const u = new Proxy({}, { get: (cache, name) => cache[name] ??= gl.getUniformLocation(program, name) });

    const makeTexture = () => {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        return texture;
    };
    let older = makeTexture();
    let newer = makeTexture();
    let hasOld = 0;
    let shown = 0;
    let started = -Infinity;
    let moving = false;
    let active = true;
    let frame = 0;
    let lastDraw = 0;
    const pointer = { x: 0, y: 0, toX: 0, toY: 0, on: 0, to: 0 };

    function upload(image) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, newer);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
    }

    function measure() {
        const box = hero.getBoundingClientRect();
        const art = img.getBoundingClientRect();
        // Blocks are large and flat, so 1.5x is plenty and keeps phones cool.
        const dpr = Math.min(devicePixelRatio || 1, 1.5);
        canvas.width = Math.round(box.width * dpr);
        canvas.height = Math.round(box.height * dpr);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(u.uDpr, dpr);
        gl.uniform2f(u.uSize, box.width, box.height);
        gl.uniform4f(u.uFrame, art.left - box.left, art.top - box.top, art.width, art.height);
        gl.uniform1f(u.uStacked, art.width > box.width * .9 ? 1 : 0);
        gl.uniform1f(u.uCell, Math.max(16, Math.round(art.height / 30)));
        draw(performance.now());
    }

    function draw(now) {
        lastDraw = now;
        pointer.x += (pointer.toX - pointer.x) * .22;
        pointer.y += (pointer.toY - pointer.y) * .22;
        pointer.on += (pointer.to - pointer.on) * .18;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, older);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, newer);
        gl.uniform1i(u.uOld, 0);
        gl.uniform1i(u.uNew, 1);
        gl.uniform1f(u.uHasOld, hasOld);
        gl.uniform1f(u.uMix, moving ? Math.min((now - started) / DURATION, 1) : 1);
        gl.uniform1f(u.uTime, moving ? now / 1000 : 0);
        gl.uniform2f(u.uPointer, pointer.x, pointer.y);
        gl.uniform1f(u.uPointerOn, pointer.on);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function loop(now) {
        frame = 0;
        if (!moving || !active) return;
        const busy = now - started < DURATION + 50 || pointer.on > .02 || pointer.to;
        // At rest only the edge flickers, and that needs a handful of frames a second.
        if (busy || now - lastDraw > 160) draw(now);
        frame = requestAnimationFrame(loop);
    }
    const wake = () => { if (moving && active && !frame) frame = requestAnimationFrame(loop); };

    hero.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') return;
        const box = hero.getBoundingClientRect();
        pointer.toX = event.clientX - box.left;
        pointer.toY = event.clientY - box.top;
        if (!pointer.to) { pointer.x = pointer.toX; pointer.y = pointer.toY; }
        pointer.to = 1;
        // Let go once the mouse rests, so the blocks never sit on top of what someone is looking at.
        clearTimeout(pointer.rest);
        pointer.rest = setTimeout(() => { pointer.to = 0; }, 350);
    });
    hero.addEventListener('pointerleave', () => { pointer.to = 0; });
    canvas.addEventListener('webglcontextlost', () => { active = false; observer.disconnect(); canvas.remove(); onLost(); });

    img.after(canvas);
    const observer = new ResizeObserver(measure);
    observer.observe(hero);
    measure();

    return {
        /** Dissolve to a decoded image. */
        show(image) {
            [older, newer] = [newer, older];
            upload(image);
            hasOld = shown;
            shown = 1;
            started = performance.now();
            draw(started);
            wake();
        },
        /** Replace the current image with a larger copy of itself, without a new dissolve. */
        sharpen(image) { upload(image); draw(performance.now()); },
        setMoving(value) { moving = value; pointer.to = 0; pointer.on = 0; draw(performance.now()); wake(); },
        setActive(value) { active = value; wake(); }
    };
}
