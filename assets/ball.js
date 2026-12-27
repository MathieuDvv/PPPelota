// The game's ball, built and painted like the game does it (Source/Handball/Art/LiquidBall.cpp):
// 32 pillowed panels, and a skin that changes shape and colour with the power it carries.
// <canvas class="ball" data-mode="drive"> is all it needs. No library, nothing loaded from elsewhere.

const MODES = { none: [0, 0, 0, 0], drive: [1, 0, 0, 0], touch: [0, 1, 0, 0], flow: [0, 0, 1, 0], ricochet: [0, 0, 0, 1] };

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a); return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0]; };
const mix = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function build() {
  const data = [], faces = [], hull = [], phi = 1.61803398875, steps = 6;
  for (const a of [-1, 1]) for (const b of [-phi, phi]) hull.push([0, a, b], [a, b, 0], [b, 0, a]);
  const edge = (a, b) => { const d = add(hull[a], mul(hull[b], -1)); return dot(d, d) < 4.01; };
  const cut = (a, b) => unit(add(mul(hull[a], 2), hull[b]));
  // t: 0 in the middle of a panel, 1 on its seam. off: how far from the middle of its side, 0 to .5.
  const vertex = (axis, normal, radius, blue, t, off, even) => data.push(...axis, ...normal, radius, blue, t, off, even);
  const size = () => data.length / 11;

  const panel = corners => {
    const centre = unit(corners.reduce(add));
    let x = Math.abs(centre[2]) > Math.max(Math.abs(centre[0]), Math.abs(centre[1])) ? [1, 0, 0] : [0, 0, 1];
    x = unit(add(x, mul(centre, -dot(x, centre))));
    const y = cross(centre, x);
    const turn = p => Math.atan2(dot(p, y), dot(p, x));
    corners.sort((a, b) => turn(a) - turn(b));
    const blue = corners.length === 5 || Math.abs(centre[2]) > .91;
    const count = corners.length * steps, start = size();
    vertex(centre, centre, 50, +blue, 0, 0, 0);
    [.24, .49, .66, .72, .785, .84, .91, .957, .982, 1].forEach((t, r) => {
      const row = size();
      for (let j = 0; j < count; ++j) {
        const side = Math.floor(j / steps), u = (j % steps) / steps;
        const rim = unit(mix(corners[side], corners[(side + 1) % corners.length], u));
        const p = unit(mix(centre, rim, t));
        const out = unit(add(mul(p, dot(p, centre)), mul(centre, -1)));
        const groove = smooth(.92, 1, t), lip = smooth(.90, .99, t);
        vertex(p, unit(add(p, mul(out, .055 * t + .73 * lip))), 50 - .18 * t * t - 1.08 * groove, +blue, t, Math.abs(u - .5), side % 2 ? 0 : 1);
        const a = row + j, b = row + (j + 1) % count;
        if (!r) faces.push(start, b, a);
        else faces.push(a - count, b, a, b - count, b, a - count);
      }
    });
  };

  for (let i = 0; i < 12; ++i) {
    const cap = [];
    for (let j = 0; j < 12; ++j) if (i !== j && edge(i, j)) cap.push(cut(i, j));
    panel(cap);
    for (let j = i + 1; j < 12; ++j) if (edge(i, j))
      for (let k = j + 1; k < 12; ++k) if (edge(i, k) && edge(j, k))
        panel([cut(i, j), cut(j, i), cut(j, k), cut(k, j), cut(k, i), cut(i, k)]);
  }
  return { data: new Float32Array(data), faces: new Uint16Array(faces) };
}

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 axis; layout(location=1) in vec3 normal; layout(location=2) in vec4 look; layout(location=3) in float side;
uniform mat3 turn; uniform vec4 modes; uniform float phase, impulse, size; uniform vec3 hit;
out vec3 n, at; out float blue, t, off, even, tide;
void main() {
  float a = sin(phase), d = cos(phase);
  float x = d*axis.x + a*axis.y, y = d*axis.y - a*axis.x, z = axis.z;
  float stream = z + .25*sin(4.*x + phase) + .19*y;
  tide = sin(7.*stream - phase*2.);
  float wave = modes.x*(4.*x*y*z) + modes.y*sin(5.*stream) + modes.z*tide
    + modes.w*(3.*(x*x*x*x + y*y*y*y + z*z*z*z) - 1.8);
  float k = dot(axis, hit);
  float radius = look.x + .34*tide + 2.55*wave + impulse*cos(16.*impulse)*3.*(.5 - 1.5*k*k);
  at = turn*(axis*radius/50.);
  n = turn*normalize(normal + (vec3(0., 0., 1.) - axis*z)*(.063*smoothstep(.52, .98, tide)));
  blue = look.y; t = look.z; off = look.w; even = side;
  float away = 6. - at.z;
  gl_Position = vec4(at.xy*6.*size, (away - 6.)*.5*away, away);
}`;

const PIXEL = `#version 300 es
precision highp float;
uniform vec4 modes;
in vec3 n, at; in float blue, t, off, even, tide;
out vec4 color;
// The game paints its marks from corner to corner of its triangles. Seen this large they need
// clean edges, so each one is drawn here from its own shape.
float over(float v) { return clamp(v/max(fwidth(v), .0001) + .5, 0., 1.); }
void main() {
  float amount = modes.x + modes.y + modes.z + modes.w;
  vec3 deep = vec3(.008, .058, .68)*(1. - amount) + vec3(.86, .018, .035)*modes.x + vec3(.005, .49, .20)*modes.y
    + vec3(.012, .18, .89)*modes.z + vec3(.38, .016, .89)*modes.w;
  vec3 current = vec3(.008, .64, 1.)*(1. - amount) + vec3(1., .35, .036)*modes.x + vec3(.43, 1., .14)*modes.y
    + vec3(.06, .94, 1.)*modes.z + vec3(1., .14, .76)*modes.w;
  float along = over(.325 - off);
  float bar = along*over(t - .755)*over(.795 - t);
  float arrow = over(t - .70 - off*.62)*over(.78 - t);
  float gold = along*over(t - .82)*over(.862 - t);
  float chip = over(t - .575)*over(.70 - t)*over(.078 - off - (t - .575)*.42);
  float i = max(blue, max(max(bar, arrow), over(t - .985)));
  float g = step(.5, even)*mix(gold, chip, blue);
  float shade = 1. - .84*smoothstep(.92, 1., t);
  float band = smoothstep(.52, .98, tide), pool = smoothstep(.76, .98, tide)*(.04 + .46*amount);
  vec3 dye = mix(vec3(.94, .955, .98), deep, i);
  dye = mix(dye, current, i*(.16 + .40*band) + (1. - i)*pool);
  dye = mix(dye, vec3(1., .50, .03), g)*shade;

  vec3 N = normalize(n), V = normalize(vec3(0., 0., 6.) - at), L = normalize(vec3(-.45, .72, .62));
  float key = max(dot(N, L), 0.), up = N.y*.5 + .5, edge = pow(1. - max(dot(N, V), 0.), 3.);
  vec3 light = vec3(1.25, 1.18, 1.08)*key + mix(vec3(.42, .30, .32), vec3(.56, .66, .82), up);
  float shine = pow(max(dot(N, normalize(L + V)), 0.), 70.);
  vec3 c = dye*light + vec3(1., .97, .9)*shine*.55*shade + vec3(.55, .75, 1.)*edge*.16*up;
  c = c*(1. + c*.12)/(1. + c*.42);
  color = vec4(pow(c, vec3(1./2.2)), 1.);
}`;

let shape;
class Ball {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('no WebGL 2');
    Object.assign(this, { canvas, gl, mode: MODES[canvas.dataset.mode] || MODES.none, modes: [0, 0, 0, 0], phase: 0, impulse: 0, hit: [0, 0, 1], last: 0, held: null });
    this.modes = [...this.mode];
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    // Its idle spin, around a tilted axis. A drag replaces it and it slowly comes back.
    this.idle = [.10, .42, 0];
    this.spin = [...this.idle];
    // The first look, a white panel to the front.
    this.turn = [1, 0, 0, 0, .3, -.95, 0, .95, .3];
    this.program();
    this.watch();
  }

  program() {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, PIXEL]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    this.at = {};
    for (const name of ['turn', 'modes', 'phase', 'impulse', 'size', 'hit']) this.at[name] = gl.getUniformLocation(program, name);
    shape ||= build();
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, shape.data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, shape.faces, gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 4, 24], [3, 1, 40]].forEach(([i, n, from]) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, from);
    });
    gl.enable(gl.DEPTH_TEST);
  }

  watch() {
    const { canvas } = this;
    this.frame = this.frame.bind(this);
    this.resizing = new ResizeObserver(() => this.wake());
    this.resizing.observe(canvas);
    this.seeing = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.wake(); });
    this.seeing.observe(canvas);
    document.addEventListener('visibilitychange', () => this.wake());
    this.still.addEventListener('change', () => this.wake());
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.program(); this.wake(); });

    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      this.held = { x: e.clientX, y: e.clientY, far: 0 };
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.held) return;
      const k = 2.4 / canvas.clientWidth, dx = (e.clientX - this.held.x) * k, dy = (e.clientY - this.held.y) * k;
      this.held = { x: e.clientX, y: e.clientY, far: this.held.far + Math.hypot(dx, dy) };
      this.rotate([dy, dx, 0]);
      this.spin = mix(this.spin, [dy * 60, dx * 60, 0], .35);
      this.wake();
    });
    const drop = e => {
      // A tap is a hit: the ball squashes along it, as it does against a wall.
      if (this.held && this.held.far < .02 && e.type === 'pointerup') {
        const b = canvas.getBoundingClientRect(), x = (e.clientX - b.x) / b.width * 2 - 1, y = 1 - (e.clientY - b.y) / b.height * 2;
        this.knock([x, y, Math.sqrt(Math.max(.05, 1 - x * x - y * y))]);
        this.spin = add(this.spin, [y * -5, x * 5, 0]);
      }
      this.held = null;
      this.wake();
    };
    canvas.addEventListener('pointerup', drop);
    canvas.addEventListener('pointercancel', drop);
  }

  set(mode) {
    const next = MODES[mode] || MODES.none;
    if (next === this.mode) return;
    this.mode = next;
    if (this.still.matches) this.modes = [...next]; else this.knock([.3, .4, .85]);
    this.wake();
  }

  // Where it was hit, seen from the front, turned into the ball's own space.
  knock(way) {
    if (this.still.matches) return;
    const t = this.turn, w = unit(way);
    this.hit = [dot([t[0], t[1], t[2]], w), dot([t[3], t[4], t[5]], w), dot([t[6], t[7], t[8]], w)];
    this.impulse = 1;
  }

  rotate(by) {
    const angle = Math.hypot(...by);
    if (angle < 1e-6) return;
    const [x, y, z] = mul(by, 1 / angle), c = Math.cos(angle), s = Math.sin(angle), o = 1 - c;
    const m = [c + x * x * o, y * x * o + z * s, z * x * o - y * s, x * y * o - z * s, c + y * y * o, z * y * o + x * s, x * z * o + y * s, y * z * o - x * s, c + z * z * o];
    const columns = [0, 3, 6].map(i => {
      const v = this.turn.slice(i, i + 3);
      return [0, 1, 2].map(r => m[r] * v[0] + m[3 + r] * v[1] + m[6 + r] * v[2]);
    });
    // Straightened again each time, or small errors would slowly bend it.
    const a = unit(columns[0]), b = unit(add(columns[1], mul(a, -dot(a, columns[1]))));
    this.turn = [...a, ...b, ...unit(add(add(columns[2], mul(a, -dot(a, columns[2]))), mul(b, -dot(b, columns[2]))))];
  }

  wake() {
    if (!this.waiting && this.seen && !document.hidden) this.waiting = requestAnimationFrame(this.frame);
  }

  frame(now) {
    this.waiting = 0;
    const dt = Math.min(.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.still.matches) {
      if (!this.held) { this.rotate(mul(this.spin, dt)); this.spin = mix(this.spin, this.idle, 1 - Math.exp(-1.6 * dt)); }
      this.modes = this.modes.map((m, i) => m + (this.mode[i] - m) * (1 - Math.exp(-9 * dt)));
      this.impulse *= Math.exp(-6 * dt);
      this.phase += dt * (1.12 + this.modes[1] * 1.6 + this.modes[3] * .9);
    }
    this.draw();
    if (!this.still.matches) this.wake();
  }

  draw() {
    const { gl, canvas, at } = this, side = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
    if (!side || gl.isContextLost()) return;
    if (canvas.width !== side) canvas.width = canvas.height = side;
    gl.viewport(0, 0, side, side);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(at.turn, false, this.turn);
    gl.uniform4fv(at.modes, this.modes);
    gl.uniform1f(at.phase, this.phase);
    gl.uniform1f(at.impulse, this.impulse);
    gl.uniform1f(at.size, .86);
    gl.uniform3fv(at.hit, this.hit);
    gl.drawElements(gl.TRIANGLES, shape.faces.length, gl.UNSIGNED_SHORT, 0);
  }
}

for (const canvas of document.querySelectorAll('canvas.ball')) {
  try {
    canvas.ball = new Ball(canvas);
  } catch (error) {
    // Without WebGL 2, the ball's photo.
    console.warn(error);
    const photo = Object.assign(new Image(), { src: new URL('ball.png', import.meta.url).href, alt: '', className: 'ball' });
    canvas.replaceWith(photo);
  }
}

// On the front page, each link gives the ball one of its powers, and the page its colour.
const front = document.querySelector('canvas.ball')?.ball;
for (const link of document.querySelectorAll('[data-power]')) {
  const on = () => { front?.set(link.dataset.power); document.body.dataset.on = link.dataset.page; };
  const off = () => { front?.set('none'); delete document.body.dataset.on; };
  link.addEventListener('pointerenter', on);
  link.addEventListener('pointerleave', off);
  link.addEventListener('focus', on);
  link.addEventListener('blur', off);
}
// Coming back with the browser's Back button.
addEventListener('pageshow', e => { if (e.persisted && document.body.dataset.on) { delete document.body.dataset.on; front?.set('none'); } });
