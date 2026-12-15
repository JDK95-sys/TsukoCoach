import { useEffect, useRef } from 'react';
import { display, formAt, measureDisplay, story } from './story';

// Ambient light. The page is a smooth sky-blue ground (#0593c6). A few very large, very soft forms
// of colour drift through it: on the home page a soft white-cyan bloom up high, the blue deepening
// toward the edges and the foot, and one large hot-pink form, with a little coral at its foot and
// deep navy at its head, drifting slowly through it like a figure passing behind frosted glass,
// with a second, smaller pink glow low on the left and a pink glow that rises at the foot of the
// page. The other screens keep the bloom, the deeper edges and a quieter pink at the right;
// speaking warms the pink, listening and thinking lift the bloom, and Sharp mode adds coral low
// right. The forms drift and breathe on their own slow clocks (tens of seconds) and pan by a small,
// bounded fraction of the scroll.
//
// Nothing in a form is finer than a tenth of the screen, so the colour is worked out on a coarse
// mesh (one vertex every 32 CSS pixels) and the GPU blends between vertices: no per-pixel noise or
// exponentials, only a half-step dither against banding, so the ground is one cheap pass with no
// texture of its own. Over it, on the home page, several hundred white motes and eight round bokeh
// discs ride a current: an incompressible flow (the curl of a few drifting waves), so they stream
// in coherent sheets and eddies instead of jittering. Far motes are small and dim and move slowly,
// with the scroll too; near ones are larger, brighter and quicker. A sparse set of brighter tracers
// runs the same currents three times faster. A moving mote draws a short streak along its motion,
// so it reads as a sparkle: a dot at rest, longer when the page scrolls fast. The pointer, or a
// finger dragged on a phone, stirs a wake through them that curls and settles back into the flow.
// Round the home page's orb the current turns into a vortex, the way the orb's rings orbit, and
// flattens with them when the orb lays its dots into a disc; half the motes start in a halo round
// it, so it reads as dust in orbit: one current through the orb and the space around it. The motes
// move on the CPU (a few hundred microseconds a frame) and are drawn in one pass of point sprites;
// one rAF loop draws both layers.

/**
 * A form of colour over the ground. Centres are fractions of the viewport (x of its width, y of its
 * height), radii are Gaussian sigmas in viewport heights (widened a little on wide screens),
 * `angle` turns the ellipse (radians), `color` is its colour, `peak` how far it covers the ground
 * at its centre (0-1), and each form drifts by `drift` viewport heights over periods of `periods`
 * seconds and breathes by ±`breath` over `breathPeriod` seconds. Forms are laid over the ground
 * in order, each mixing its colour in, so a later one passes in front of an earlier one.
 */
type Field = {
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  color: number[];
  peak: number;
  drift: number[];
  periods: number[];
  breath: number;
  breathPeriod: number;
};
const still = { drift: [0, 0], periods: [60, 60], breath: 0, breathPeriod: 30 };
// The palette: sky blue, the tones derived from it and the hot-pink accent.
const SKY = [5 / 255, 147 / 255, 198 / 255],
  DEEP = [3 / 255, 95 / 255, 134 / 255],
  LOW = [3 / 255, 108 / 255, 151 / 255],
  BLOOM = [168 / 255, 229 / 255, 250 / 255],
  NAVY = [16 / 255, 39 / 255, 94 / 255],
  PINK = [216 / 255, 57 / 255, 149 / 255],
  CORAL = [240 / 255, 112 / 255, 94 / 255];
// The home page's light. Each entry pairs with the same entry in ROOM, so leaving the home page
// moves each form to its place on the other screens instead of cutting.
const HOME: Field[] = [
  // A soft white-cyan bloom up high, falling off before the headings, so white type over it keeps
  // its contrast.
  {
    x: 0.6,
    y: -0.17,
    rx: 0.62,
    ry: 0.12,
    angle: 0.06,
    color: BLOOM,
    peak: 0.62,
    drift: [0.05, 0.015],
    periods: [67, 49],
    breath: 0.1,
    breathPeriod: 31,
  },
  // The blue deepens toward the foot of the view.
  {
    x: 0.5,
    y: 1.24,
    rx: 1.1,
    ry: 0.28,
    angle: 0,
    color: LOW,
    peak: 0.8,
    drift: [0.02, 0.02],
    periods: [59, 83],
    breath: 0.06,
    breathPeriod: 37,
  },
  // The figure passing behind the glass: deep navy at its head and shoulder...
  {
    x: 0.77,
    y: 0.31,
    rx: 0.085,
    ry: 0.13,
    angle: 0.35,
    color: NAVY,
    peak: 0.6,
    drift: [0.06, 0.03],
    periods: [71, 53],
    breath: 0.12,
    breathPeriod: 23,
  },
  // ...one large, soft hot-pink body...
  {
    x: 0.71,
    y: 0.68,
    rx: 0.15,
    ry: 0.31,
    angle: -0.18,
    color: PINK,
    peak: 0.9,
    drift: [0.06, 0.035],
    periods: [71, 53],
    breath: 0.08,
    breathPeriod: 29,
  },
  // ...coral at its foot...
  {
    x: 0.61,
    y: 0.88,
    rx: 0.13,
    ry: 0.08,
    angle: -0.25,
    color: CORAL,
    peak: 0.62,
    drift: [0.06, 0.03],
    periods: [71, 53],
    breath: 0.14,
    breathPeriod: 19,
  },
  // ...and a long, thin smear of pink trailing it to the left, as if it moved past the glass.
  {
    x: 0.5,
    y: 0.57,
    rx: 0.3,
    ry: 0.05,
    angle: -0.05,
    color: PINK,
    peak: 0.45,
    drift: [0.06, 0.035],
    periods: [71, 53],
    breath: 0.18,
    breathPeriod: 17,
  },
  // A second, smaller pink glow low on the left.
  {
    x: 0.05,
    y: 1.06,
    rx: 0.22,
    ry: 0.12,
    angle: 0.12,
    color: PINK,
    peak: 0.42,
    drift: [0.05, 0.02],
    periods: [61, 47],
    breath: 0.12,
    breathPeriod: 27,
  },
  // Pink, rising at the foot of the page (scaled by how near the end the page is).
  {
    x: 0.5,
    y: 1.16,
    rx: 0.42,
    ry: 0.16,
    angle: 0,
    color: PINK,
    peak: 0.5,
    drift: [0.05, 0.01],
    periods: [61, 47],
    breath: 0.1,
    breathPeriod: 27,
  },
  // Coral, low right: Sharp mode only (strengths() gives it zero otherwise).
  {
    x: 0.8,
    y: 1.04,
    rx: 0.4,
    ry: 0.2,
    angle: 0,
    color: CORAL,
    peak: 0.55,
    drift: [0.04, 0.025],
    periods: [67, 47],
    breath: 0.1,
    breathPeriod: 31,
  },
];
// The other screens: the bloom wider overhead, the edges deeper, a quieter pink at the right.
const ROOM: Field[] = [
  {
    ...HOME[0],
    x: 0.5,
    y: -0.25,
    rx: 0.8,
    ry: 0.16,
    peak: 0.5,
    drift: [0.06, 0.02],
    periods: [71, 53],
  },
  { ...HOME[1], y: 1.3, peak: 0.85 },
  { ...HOME[2], x: 1.06, y: 0.42, rx: 0.12, ry: 0.22, peak: 0.4 },
  { ...HOME[3], x: 1.02, y: 0.78, rx: 0.12, ry: 0.24, peak: 0.5, drift: [0.03, 0.05] },
  { ...HOME[4], x: 0.96, y: 1.02, peak: 0.3 },
  { ...HOME[5], ...still, peak: 0 },
  { ...HOME[6], x: -0.06, y: 1.0, rx: 0.16, peak: 0.28 },
  { ...HOME[7], ...still, peak: 0 },
  HOME[8],
];
// The form that rises at the foot of the home page.
const END = 7;
const FIELDS = HOME.length;
// Field size per viewport height: UNIT[0] + UNIT[1] × aspect (aspect at least 0.6).
const UNIT = [0.45, 0.5];
// The edges deepen: the deep blue covers this much of the ground at the corners (more on the other
// screens than at home).
const VIGNETTE = { home: 0.28, room: 0.42 };
// The mesh the fields are worked out on, in CSS pixels per cell.
const CELL = 32;
const TAU = Math.PI * 2;
const glsl = (n: number) => (Number.isInteger(n) ? `${n}.` : `${n}`);
const vec = (v: number[]) => `vec${v.length}(${v.map(glsl).join(',')})`;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The current the motes ride: a stream function made of a few slow waves, as [amplitude in viewport
 * heights, wavenumbers along x and y in radians per viewport height, angular speed, phase]. Its
 * curl is a flow without sources or sinks, so the motes keep an even density while they stream.
 */
const WAVES = [
  [0.022, 1.9, 1.2, 0.07, 0.3],
  [0.015, -1.1, 2.6, -0.05, 1.7],
  [0.0076, 3.4, -2.2, 0.11, 4.1],
  [0.0036, 5.3, 4.1, -0.13, 2.6],
];
// A slow drift up and to the right under the eddies, in viewport heights per second.
const DRIFT = [0.006, -0.003];
// The orb stirs the current round it (story.ts says where it sits and which form it holds): a vortex,
// the curl of a Gaussian stream function, so it too neither bunches nor thins the motes. It reaches
// about half the orb's square, turns clockwise on screen as the marks' rings orbit, and runs at
// `speed` viewport heights per second at its fastest, `disc` more while the orb is a flat disc and up
// to `scroll` more while the story scrolls.
const SWIRL = { reach: 0.5, speed: 0.07, disc: 0.06, scroll: 0.08 };
// How round the swirl is for each of the orb's forms (height over width): the orb, Goal, Weak spot,
// Better plan, Test and the opening's field of stars, as the forms are tilted toward you.
const ROUND = [1, 0.24, 0.3, 0.7, 0.9, 1];
// Motes per CSS pixel of viewport area, within these bounds, the share that starts in a halo round
// the orb (between these radii, in viewport heights), and the bokeh discs.
const MOTE_AREA = 1400;
const MOTES = [240, 1100];
const HALO = { share: 0.55, inner: 0.35, outer: 0.65 };
const BOKEH = 8;
// Motes wrap this far outside the viewport, in CSS pixels, so none pops in at an edge, the
// largest bokeh included.
const MARGIN = 72;
// Motes let go when frames run long fade out over this long, in seconds, rather than vanish.
const RETIRE = 0.8;
// How long a streak's exposure is at rest, in seconds (up to five times as long while the page scrolls
// fast, along each mote's own motion), its longest length in CSS pixels, and the longest share of it
// the scroll itself may draw (near motes only), kept short so a scrolling page never reads as rain.
const EXPOSURE = 0.035;
const STREAK = 46;
const SCROLL_STREAK = 3;
// The wake: its reach in CSS pixels and how long the stirred motes take to settle, in seconds.
const WAKE_REACH = 110;
const WAKE_SETTLE = 0.9;

// Mood and Sharp mode, shared by both renderers: speaking warms the pink a little, listening and
// thinking lift the white bloom and let the pink step back, muted lets every form recede into the
// blue, and Sharp adds the coral form and lets the pink step back.
function strengths(mood: number, sharp: number) {
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const speak = smooth(0.75, 1, mood),
    listen = smooth(0.2, 0.5, mood) * (1 - smooth(0.75, 1, mood)),
    mute = Math.max(0, -mood);
  const bloom = (1 + 0.45 * listen - 0.2 * speak) * (1 - 0.3 * mute),
    pink = (1 + 0.3 * speak - 0.3 * listen) * (1 - 0.5 * mute) * (1 - 0.3 * sharp);
  return [bloom, 1, 1 - 0.3 * mute, pink, pink, pink, pink, 1, sharp];
}

/**
 * Every form's place and colour at time `t` (seconds): centre and radii in viewport heights, its
 * turn, its colour and how far it covers the ground at its centre. `home` blends the home page's
 * light (1) with the other screens' (0); `end` (0-1) is how near the foot of the page the view is.
 */
function layout(
  t: number,
  home: number,
  end: number,
  strength: number[],
  aspect: number,
  pan: number[],
  fade: number,
) {
  const unit = UNIT[0] + UNIT[1] * Math.max(aspect, 0.6);
  return HOME.map((a, i) => {
    const b = ROOM[i],
      at = (pick: (f: Field) => number) => mix(pick(b), pick(a), home);
    const drift = [at(f => f.drift[0]), at(f => f.drift[1])],
      breath = 1 + at(f => f.breath) * Math.sin((t * TAU) / at(f => f.breathPeriod));
    const cover = Math.min(
      1,
      at(f => f.peak) * strength[i] * breath * fade * (i === END ? end : 1),
    );
    return {
      x: at(f => f.x) * aspect + drift[0] * Math.sin((t * TAU) / at(f => f.periods[0])) + pan[0],
      y: at(f => f.y) + drift[1] * Math.cos((t * TAU) / at(f => f.periods[1])) + pan[1],
      rx: at(f => f.rx) * unit,
      ry: at(f => f.ry) * unit,
      angle: at(f => f.angle),
      color: [0, 1, 2].map(c => at(f => f.color[c])),
      cover,
    };
  });
}

const fieldVertex = `
precision highp float;
attribute vec2 aPosition;
uniform vec2 uViewport;
uniform vec4 uPlace[${FIELDS}];
// Each form's colour and how far it covers the ground at its centre, and its turn.
uniform vec4 uTint[${FIELDS}];
uniform float uTurn[${FIELDS}];
uniform float uVignette;
// Each form's falloff: its core's share, its skirt's share and how far the skirt reaches.
uniform vec3 uSkirt;
// The ground's colour here.
varying vec3 vLight;
const vec3 GROUND=${vec(SKY)},DEEP=${vec(DEEP)};
void main(){
 vec2 uv=aPosition*.5+.5;
 // Viewport-height units, y down: the same space layout() places the forms in.
 vec2 s=vec2(uv.x*uViewport.x/uViewport.y,1.-uv.y);
 vec3 c=GROUND;
 for(int i=0;i<${FIELDS};i++){
  float a=uTurn[i],ca=cos(a),sa=sin(a);
  vec2 d=s-uPlace[i].xy;
  vec2 u=vec2(ca*d.x+sa*d.y,ca*d.y-sa*d.x)/uPlace[i].zw;
  // A Gaussian core with a faint skirt beyond it: a soft form, never a disc.
  float q=dot(u,u)*.5,core=uSkirt.x*exp(-q),skirt=uSkirt.y*exp(-q*uSkirt.z);
  c=mix(c,uTint[i].rgb,uTint[i].a*(core+skirt));
 }
 // The edges deepen toward the deep blue, the corners most.
 vec2 e=(vec2(uv.x,1.-uv.y)-vec2(.5,.42))/vec2(.8,.72);
 float v=uVignette*smoothstep(.4,1.1,length(e));
 vLight=mix(c,DEEP,v);
 gl_Position=vec4(aPosition,0.,1.);
}`;

// The ground: the colour from the mesh, with a half step of moving dither so its long, soft
// gradients never band.
const fieldFragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vLight;
uniform float uTime;
void main(){
 // Interleaved gradient noise, moved each frame: half a step of 8-bit dither hides banding.
 float n=fract(52.9829189*fract(dot(gl_FragCoord.xy+floor(fract(uTime*7.31)*64.),vec2(.06711056,.00583715))));
 gl_FragColor=vec4(clamp(vLight+(n-.5)/255.,0.,1.),1.);
}`;

// A mote is a point sprite holding a streak: a Gaussian dot swept along its motion over the
// exposure, brightest at its head, its light spread over its length as a long exposure spreads it.
// A bokeh disc (a size of 6 px or more) is a flat, round disc with a faint halo and no streak.
const moteVertex = `
precision highp float;
attribute vec4 aMove;
attribute float aFade;
attribute vec4 aLook;
uniform vec2 uViewport;
uniform float uDensity,uTime,uAlpha,uLargest;
varying vec4 vStreak;
varying vec3 vColor;
varying float vBox,vSigma;
const vec3 NEAR=vec3(.95,.99,1.),FAR=vec3(.72,.9,1.),BOKEH=vec3(.9,.97,1.);
void main(){
 vec2 streak=aMove.zw;
 float size=aLook.x,depth=aLook.w,len=length(streak);
 bool bokeh=size>4.;
 // Never finer than about a device pixel, so a mote moving between pixels never shimmers.
 float sigma=max(size*.5,.6/uDensity);
 float box=min(len+sigma*6.+2.,uLargest/uDensity);
 len=clamp(len,0.,max(box-sigma*6.,0.));
 vec2 centre=aMove.xy-streak*.5;
 gl_Position=vec4(centre/uViewport*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 gl_PointSize=box*uDensity;
 vBox=box;
 vSigma=sigma;
 vStreak=vec4(len>.01?normalize(streak):vec2(1.,0.),len,bokeh?size*.5:0.);
 // White sparkles: far motes a little bluer, as if seen deeper in the light.
 float hue=clamp((1.-depth)*.8+aLook.z,0.,1.);
 // The brightest motes, the tracers, run whiter still.
 float hot=smoothstep(.85,.95,aLook.y)*.5;
 float twinkle=.84+.16*sin(uTime*(.35+fract(aLook.z*37.)*.6)+aLook.z*61.);
 float light=aLook.y*twinkle*uAlpha*aFade*sigma/(sigma+len*.35);
 // Bokeh are soft white discs, a few a touch cooler.
 vColor=(bokeh?mix(BOKEH,FAR,.5*aLook.z):mix(mix(NEAR,FAR,hue),vec3(1.),hot))*light;
}`;

const moteFragment = `
precision mediump float;
varying vec4 vStreak;
varying vec3 vColor;
varying float vBox,vSigma;
void main(){
 vec2 q=(gl_PointCoord-.5)*vBox;
 float len=vStreak.z,g;
 if(vStreak.w>0.){
  // A bokeh disc: flat and round with a soft edge, in a faint halo.
  float d=length(q),r=vStreak.w;
  g=.85*smoothstep(r,r-1.2,d)+.15*exp(-d*d/(2.*r*r));
 }else{
  float t=len>.01?clamp(dot(q,vStreak.xy)/len+.5,0.,1.):1.;
  vec2 d=q-vStreak.xy*(t-.5)*len;
  g=exp(-dot(d,d)/(2.*vSigma*vSigma))*mix(.3,1.,t);
 }
 gl_FragColor=vec4(vColor*g,max(vColor.r,max(vColor.g,vColor.b))*g);
}`;

/** A small seeded random source, so the motes start in the same places on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Decorative ambient light behind the page. Never captures audio or handles input. `mood` runs
 * from -1 (muted) through 0 (idle) to 1 (speaking); `sharp` adds a coral field; `home` brings in
 * the home page's aurora and its flowing motes.
 */
export function AmbientLight({
  subdued = false,
  mood = 0,
  sharp = false,
  home = false,
}: {
  subdued?: boolean;
  mood?: number;
  sharp?: boolean;
  home?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ mood, sharp, home, subdued });
  latest.current = { mood, sharp, home, subdued };
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const host = surface.parentElement!;
    // The ground is opaque, so the page never has to blend a view-sized layer over its background.
    const gl = surface.getContext('webgl', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: 'low-power',
    });
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    measureDisplay();
    let frame = 0,
      last = 0,
      painted = -Infinity,
      time = 173.31,
      disposed = false,
      lost = false,
      sizeDirty = true;
    let width = 1,
      height = 1,
      mood = 0,
      sharp = 0,
      home = latest.current.home ? 1 : 0,
      end = 0,
      longest = 0;
    // The light leans toward the pointer on a critically damped spring.
    let leanX = 0,
      leanY = 0,
      velocityX = 0,
      velocityY = 0,
      aimX = 0,
      aimY = 0;
    // The wake follows the pointer or finger in viewport pixels; NaN until one moves.
    let stirX = NaN,
      stirY = NaN,
      stirredX = NaN,
      stirredY = NaN,
      stirVX = 0,
      stirVY = 0;
    let scrolled = scrollY,
      scrollSpeed = 0;
    // If frames run long, the WebGL light lets go of motes (share) but keeps its canvas size: a new
    // drawing buffer waits for all the work queued before it, a stall worse than the frames saved.
    // The 2D fallback has no motes and no such stall, so it steps its resolution down (scale).
    let share = 1,
      scale = 1,
      cadenceTotal = 0,
      cadenceFrames = 0,
      fade = 0,
      shownFade = 0;
    let render: () => void = () => {},
      release: () => void = () => {},
      resizeMotes: (w: number, h: number) => void = () => {},
      stepMotes: (dt: number, scroll: number) => void = () => {},
      thinMotes: () => void = () => {};
    // Device signals: four cores or fewer, or 4 GB of memory or less, mark a modest device.
    const modest =
      (navigator.hardwareConcurrency || 8) <= 4 ||
      ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    // The canvas is fixed to the viewport, at up to one and a half device pixels per CSS pixel, two
    // on a screen of three (a phone, where the motes would otherwise be drawn at half its
    // sharpness), and one on a modest device: the fields have no fine detail, but the motes are a
    // pixel or two across.
    // The 2D fallback draws only the fields, at a quarter of a CSS pixel: nothing in them is finer than
    // a tenth of the screen, the browser smooths the canvas as it scales it up, and a full-size 2D
    // canvas redrawn every frame queues more work than a software renderer can keep up with.
    // The canvas's CSS size, from the resize observer, so no frame reads layout.
    let cssWidth = surface.clientWidth || host.clientWidth,
      cssHeight = surface.clientHeight || innerHeight;
    const fit = () => {
      const w = Math.max(1, cssWidth),
        h = Math.max(1, cssHeight);
      if (w !== width || h !== height) resizeMotes(w, h);
      width = w;
      height = h;
      const flat = surface.dataset.renderer === 'canvas',
        density =
          (flat
            ? 0.25
            : Math.min(devicePixelRatio || 1, modest ? 1 : devicePixelRatio >= 2.5 ? 2 : 1.5)) *
          scale,
        cw = Math.max(1, Math.round(width * density)),
        ch = Math.max(1, Math.round(height * density));
      if (surface.width !== cw || surface.height !== ch) {
        surface.width = cw;
        surface.height = ch;
      }
      sizeDirty = false;
    };
    // How near the foot of the page the view is, from the page's height, read only when it changes.
    let foot = Infinity;
    const measure = () => {
      foot = document.documentElement.scrollHeight - innerHeight;
    };
    const fields = () => {
      const strength = strengths(mood, sharp),
        aspect = width / height,
        look = reduced.matches ? [0, 0] : [leanX, leanY];
      // The light pans up with the scroll, a twentieth as fast and never more than a third of the
      // viewport, so a long page never scrolls it away.
      const pan = reduced.matches ? 0 : 0.33 * Math.tanh((scrolled / height) * 0.15);
      return layout(
        time,
        home,
        end,
        strength,
        aspect,
        [look[0] * 0.015, -pan - look[1] * 0.012],
        shownFade,
      );
    };

    if (gl) {
      const compile = (type: number, source: string) => {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };
      const link = (vertex: string, fragment: string) => {
        const vs = compile(gl.VERTEX_SHADER, vertex),
          fs = compile(gl.FRAGMENT_SHADER, fragment);
        const program = vs && fs ? gl.createProgram() : null;
        if (program) {
          gl.attachShader(program, vs!);
          gl.attachShader(program, fs!);
          gl.linkProgram(program);
        }
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
        if (program) gl.deleteProgram(program);
        return null;
      };
      const light = link(fieldVertex, fieldFragment),
        dots = light && link(moteVertex, moteFragment);
      if (light && dots) {
        const uniform = (program: WebGLProgram, name: string) =>
          gl.getUniformLocation(program, name);
        const lightU = {
          viewport: uniform(light, 'uViewport'),
          place: uniform(light, 'uPlace'),
          tint: uniform(light, 'uTint'),
          turn: uniform(light, 'uTurn'),
          vignette: uniform(light, 'uVignette'),
          skirt: uniform(light, 'uSkirt'),
          time: uniform(light, 'uTime'),
        };
        const dotsU = {
          viewport: uniform(dots, 'uViewport'),
          density: uniform(dots, 'uDensity'),
          time: uniform(dots, 'uTime'),
          alpha: uniform(dots, 'uAlpha'),
          largest: uniform(dots, 'uLargest'),
        };
        const aPosition = gl.getAttribLocation(light, 'aPosition'),
          aMove = gl.getAttribLocation(dots, 'aMove'),
          aFade = gl.getAttribLocation(dots, 'aFade'),
          aLook = gl.getAttribLocation(dots, 'aLook');
        longest = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1] || 64;
        const mesh = gl.createBuffer(),
          indices = gl.createBuffer(),
          moves = gl.createBuffer(),
          looks = gl.createBuffer();
        let meshCount = 0,
          meshKey = '';
        // The mesh: one vertex every CELL pixels, two triangles a cell.
        const build = () => {
          const cols = Math.min(80, Math.max(12, Math.round(width / CELL))),
            rows = Math.min(60, Math.max(12, Math.round(height / CELL)));
          if (meshKey === `${cols}x${rows}`) return;
          meshKey = `${cols}x${rows}`;
          const points = new Float32Array((cols + 1) * (rows + 1) * 2),
            order = new Uint16Array(cols * rows * 6);
          for (let r = 0, k = 0; r <= rows; r++)
            for (let c = 0; c <= cols; c++, k += 2) {
              points[k] = (c / cols) * 2 - 1;
              points[k + 1] = (r / rows) * 2 - 1;
            }
          for (let r = 0, k = 0; r < rows; r++)
            for (let c = 0; c < cols; c++, k += 6) {
              const a = r * (cols + 1) + c,
                b = a + cols + 1;
              order.set([a, a + 1, b, b, a + 1, b + 1], k);
            }
          gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
          gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
          meshCount = order.length;
        };

        // The motes, in viewport CSS pixels: position, the wake's extra velocity, depth from 0
        // (far) to 1 (near), pace along the current, and the streak last drawn. The bokeh dots come
        // first and the motes follow in random order, so thinning them keeps an even spread.
        const seed = random(7);
        let count = 0,
          active = 0,
          keep = 0,
          motes = 0,
          x = new Float32Array(0),
          y = new Float32Array(0),
          wakeX = new Float32Array(0),
          wakeY = new Float32Array(0),
          depth = new Float32Array(0),
          pace = new Float32Array(0),
          fading = new Float32Array(0),
          drawn = new Float32Array(0);
        // A modest device starts with fewer motes; measured frames step them down further (share).
        const budget = modest ? 0.7 : 1;
        const target = (w: number, h: number) =>
          Math.round(Math.min(MOTES[1], Math.max(MOTES[0], (w * h) / MOTE_AREA)) * budget);
        const populate = (w: number, h: number) => {
          motes = target(w, h);
          count = BOKEH + motes;
          active = keep = BOKEH + Math.round(motes * share);
          x = new Float32Array(count);
          y = new Float32Array(count);
          wakeX = new Float32Array(count);
          wakeY = new Float32Array(count);
          depth = new Float32Array(count);
          pace = new Float32Array(count);
          fading = new Float32Array(count).fill(1);
          drawn = new Float32Array(count * 5);
          const look = new Float32Array(count * 4);
          // Jittered rows and columns rather than pure chance: no clumps, no grid, no moiré. A share
          // starts instead in a halo round the orb (or the middle of the view), evenly over its area.
          const halo = Math.round(motes * HALO.share),
            spread = motes - halo,
            across = Math.max(1, Math.round(Math.sqrt((spread * w) / h))),
            down = Math.ceil(spread / across),
            order = Array.from({ length: motes }, (_, k) => k),
            focus = story.focus[2] > 0 ? story.focus : [w / 2, h / 2];
          for (let k = motes - 1; k > 0; k--) {
            const j = Math.floor(seed() * (k + 1));
            [order[k], order[j]] = [order[j], order[k]];
          }
          for (let i = 0; i < count; i++) {
            const bokeh = i < BOKEH,
              cell = bokeh ? 0 : order[i - BOKEH];
            if (bokeh) {
              x[i] = seed() * (w + 2 * MARGIN) - MARGIN;
              y[i] = seed() * (h + 2 * MARGIN) - MARGIN;
            } else if (cell >= spread) {
              const angle = seed() * TAU,
                reach = h * Math.sqrt(mix(HALO.inner ** 2, HALO.outer ** 2, seed()));
              x[i] = focus[0] + Math.cos(angle) * reach;
              y[i] = focus[1] + Math.sin(angle) * reach;
            } else {
              x[i] = (((cell % across) + seed()) / across) * (w + 2 * MARGIN) - MARGIN;
              y[i] = ((Math.floor(cell / across) + seed()) / down) * (h + 2 * MARGIN) - MARGIN;
            }
            // Bokeh sit far back (small violet discs) or close up (large and faint); motes lean far,
            // where there is more depth to fill.
            const z = bokeh ? (i % 3 ? 0.08 + 0.2 * seed() : 0.88 + 0.12 * seed()) : seed() ** 1.6;
            const tracer = !bokeh && seed() < 0.08;
            depth[i] = z;
            // The farthest motes run at 0.4 of the nearest's pace, tracers about three times faster.
            pace[i] = (bokeh ? 0.35 : 0.4 + 0.85 * z) * (tracer ? 2.8 : 1) * (0.85 + 0.3 * seed());
            look[i * 4] = bokeh
              ? z < 0.5
                ? 6 + 6 * seed()
                : 20 + 16 * seed()
              : 1 + 1.6 * z * z + (tracer ? 0.6 : 0);
            look[i * 4 + 1] = bokeh
              ? z < 0.5
                ? 0.45 + 0.15 * seed()
                : 0.05 + 0.04 * seed()
              : tracer
                ? 1
                : (0.22 + 0.58 * z) * (0.75 + 0.25 * seed());
            // A mote's hue offset; a bokeh disc's colour, violet (0) or, one in three, teal (1).
            look[i * 4 + 2] = bokeh ? +(seed() < 0.3) : (seed() - 0.5) * 0.5;
            look[i * 4 + 3] = z;
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, looks);
          gl.bufferData(gl.ARRAY_BUFFER, look, gl.STATIC_DRAW);
          gl.bindBuffer(gl.ARRAY_BUFFER, moves);
          gl.bufferData(gl.ARRAY_BUFFER, drawn.byteLength, gl.DYNAMIC_DRAW);
        };
        resizeMotes = (w, h) => {
          // A very different viewport (a window dragged much larger or smaller) lays them out anew;
          // otherwise each mote keeps its place in proportion.
          const wanted = target(w, h);
          if (!count || wanted > motes * 1.5 || wanted < motes / 1.5) return populate(w, h);
          const sx = (w + 2 * MARGIN) / (width + 2 * MARGIN),
            sy = (h + 2 * MARGIN) / (height + 2 * MARGIN);
          for (let i = 0; i < count; i++) {
            x[i] = (x[i] + MARGIN) * sx - MARGIN;
            y[i] = (y[i] + MARGIN) * sy - MARGIN;
          }
        };
        thinMotes = () => {
          share = Math.max(0.35, share * 0.7);
          keep = BOKEH + Math.round(motes * share);
        };
        stepMotes = (dt, scroll) => {
          const spanX = width + 2 * MARGIN,
            spanY = height + 2 * MARGIN,
            unit = height;
          // The waves' phases at this moment, advanced once rather than per mote.
          const phase = WAVES.map(w => w[3] * time + w[4]);
          // The wake: the pointer's travel since the last frame, if it moved.
          const stirring = dt > 0 && Number.isFinite(stirX) && Number.isFinite(stirredX);
          if (stirring) {
            const k = 1 - Math.exp(-dt / 0.05);
            stirVX += ((stirX - stirredX) / dt - stirVX) * k;
            stirVY += ((stirY - stirredY) / dt - stirVY) * k;
          }
          stirredX = stirX;
          stirredY = stirY;
          // The orb's vortex: its centre and reach in viewport heights, its roundness and strength.
          const [fx, fy, side] = story.focus,
            morph = Math.max(0, story.morph || 0),
            below = Math.floor(morph),
            round = mix(ROUND[formAt(below)], ROUND[formAt(below + 1)], morph - below),
            sigma2 = (SWIRL.reach * side) ** 2 / (unit * unit),
            fastest =
              SWIRL.speed +
              (SWIRL.disc * (1 - round)) / (1 - ROUND[1]) +
              SWIRL.scroll * Math.min(1, Math.abs(story.velocity) / 2),
            // Scaled so the fastest point of the ellipse (its top and bottom) runs at `fastest`.
            swirl = side > 0 ? ((fastest * Math.sqrt(sigma2) * round) / Math.exp(-0.5)) * home : 0,
            cu = fx / unit,
            cv = fy / unit;
          const wake = stirring && Math.hypot(stirVX, stirVY) > 20,
            reach = 2 * WAKE_REACH * WAKE_REACH,
            settle = Math.exp(-dt / WAKE_SETTLE),
            push = Math.min(1, dt * 2.5),
            // Held still (reduced motion), a mote is a dot with no streak; the scroll lengthens it.
            exposure = dt > 0 ? EXPOSURE * (1 + 4 * Math.min(1, Math.abs(story.velocity))) : 0;
          // Motes being let go fade out first; once they have, they stop being moved and drawn.
          if (keep < active) {
            for (let i = keep; i < active; i++) fading[i] = Math.max(0, fading[i] - dt / RETIRE);
            if (!fading[active - 1] || dt === 0) active = keep;
          }
          for (let i = 0; i < active; i++) {
            const u = x[i] / unit,
              v = y[i] / unit;
            let vx = DRIFT[0],
              vy = DRIFT[1];
            for (let m = 0; m < WAVES.length; m++) {
              const w = WAVES[m],
                c = w[0] * Math.cos(w[1] * u + w[2] * v + phase[m]);
              vx += w[2] * c;
              vy -= w[1] * c;
            }
            if (swirl) {
              const du = u - cu,
                dv = v - cv,
                psi = swirl * Math.exp(-(du * du + (dv * dv) / (round * round)) / (2 * sigma2));
              vx -= (psi * dv) / (round * round * sigma2);
              vy += (psi * du) / sigma2;
            }
            vx *= unit * pace[i];
            vy *= unit * pace[i];
            if (wake) {
              const dx = x[i] - stirX,
                dy = y[i] - stirY,
                d2 = dx * dx + dy * dy;
              if (d2 < reach * 2) {
                // Drawn along with the hand, and curled to either side of its path.
                const pull = Math.exp(-d2 / reach) * push * (0.4 + 0.6 * depth[i]),
                  side = Math.sign(stirVX * dy - stirVY * dx) * 0.35;
                wakeX[i] += (stirVX * 0.55 - stirVY * side) * pull;
                wakeY[i] += (stirVY * 0.55 + stirVX * side) * pull;
              }
            }
            wakeX[i] *= settle;
            wakeY[i] *= settle;
            vx += wakeX[i];
            vy += wakeY[i];
            // Near motes move with the scroll more than far ones do: depth.
            const lag = 0.03 + 0.25 * depth[i] ** 1.5;
            x[i] += vx * dt;
            y[i] += vy * dt - scroll * lag;
            if (x[i] < -MARGIN || x[i] > width + MARGIN)
              x[i] = ((((x[i] + MARGIN) % spanX) + spanX) % spanX) - MARGIN;
            if (y[i] < -MARGIN || y[i] > height + MARGIN)
              y[i] = ((((y[i] + MARGIN) % spanY) + spanY) % spanY) - MARGIN;
            // The streak is the mote's motion on screen over the exposure. The scroll's share is drawn
            // only by near motes, and only so long, so a scrolling page never reads as falling rain. A
            // bokeh disc draws none.
            const scrolled =
              depth[i] > 0.6
                ? Math.max(-SCROLL_STREAK, Math.min(SCROLL_STREAK, -scrollSpeed * lag * exposure))
                : 0;
            let sx = i < BOKEH ? 0 : vx * exposure,
              sy = i < BOKEH ? 0 : vy * exposure + scrolled;
            const len = Math.hypot(sx, sy);
            if (len > STREAK) {
              sx *= STREAK / len;
              sy *= STREAK / len;
            }
            drawn[i * 5] = x[i];
            drawn[i * 5 + 1] = y[i];
            drawn[i * 5 + 2] = sx;
            drawn[i * 5 + 3] = sy;
            drawn[i * 5 + 4] = fading[i];
          }
        };
        gl.disable(gl.DEPTH_TEST);
        // The forms' places, colours and turns, filled in place each frame.
        const place = new Float32Array(FIELDS * 4),
          tint = new Float32Array(FIELDS * 4),
          turn = new Float32Array(FIELDS);
        render = () => {
          build();
          fields().forEach((f, i) => {
            place[i * 4] = f.x;
            place[i * 4 + 1] = f.y;
            place[i * 4 + 2] = f.rx;
            place[i * 4 + 3] = f.ry;
            tint[i * 4] = f.color[0];
            tint[i * 4 + 1] = f.color[1];
            tint[i * 4 + 2] = f.color[2];
            tint[i * 4 + 3] = f.cover;
            turn[i] = f.angle;
          });
          gl.viewport(0, 0, surface.width, surface.height);
          gl.disable(gl.BLEND);
          gl.useProgram(light);
          gl.uniform2f(lightU.viewport, width, height);
          gl.uniform4fv(lightU.place, place);
          gl.uniform4fv(lightU.tint, tint);
          gl.uniform1fv(lightU.turn, turn);
          gl.uniform1f(lightU.vignette, mix(VIGNETTE.room, VIGNETTE.home, home));
          gl.uniform3f(lightU.skirt, mix(0.85, 0.92, home), mix(0.15, 0.08, home), 0.4);
          gl.uniform1f(lightU.time, time);
          gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
          gl.enableVertexAttribArray(aPosition);
          gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
          gl.drawElements(gl.TRIANGLES, meshCount, gl.UNSIGNED_SHORT, 0);
          gl.disableVertexAttribArray(aPosition);
          // The motes only belong to the home page; elsewhere they fade out and stop.
          const shown = home * shownFade;
          if (shown < 0.004 || !active) return;
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.useProgram(dots);
          gl.uniform2f(dotsU.viewport, width, height);
          gl.uniform1f(dotsU.density, surface.width / width);
          gl.uniform1f(dotsU.time, time);
          gl.uniform1f(dotsU.alpha, shown);
          gl.uniform1f(dotsU.largest, longest);
          gl.bindBuffer(gl.ARRAY_BUFFER, moves);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, drawn.subarray(0, active * 5));
          gl.enableVertexAttribArray(aMove);
          gl.vertexAttribPointer(aMove, 4, gl.FLOAT, false, 20, 0);
          gl.enableVertexAttribArray(aFade);
          gl.vertexAttribPointer(aFade, 1, gl.FLOAT, false, 20, 16);
          gl.bindBuffer(gl.ARRAY_BUFFER, looks);
          gl.enableVertexAttribArray(aLook);
          gl.vertexAttribPointer(aLook, 4, gl.FLOAT, false, 0, 0);
          gl.drawArrays(gl.POINTS, 0, active);
          gl.disableVertexAttribArray(aMove);
          gl.disableVertexAttribArray(aFade);
          gl.disableVertexAttribArray(aLook);
        };
        release = () => {
          [mesh, indices, moves, looks].forEach(buffer => gl.deleteBuffer(buffer));
          gl.deleteProgram(light);
          gl.deleteProgram(dots);
        };
        surface.dataset.renderer = 'webgl';
      } else {
        if (light) gl.deleteProgram(light);
      }
    }
    if (surface.dataset.renderer !== 'webgl') {
      // Kept on the CPU (willReadFrequently asks the browser to): a few gradients at a quarter of a
      // pixel cost little there, and never queue behind the rest of the page's drawing on the GPU.
      const ctx = surface.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      // The same forms as radial gradients with Gaussian stops over the sky-blue ground; no motes.
      const rgb = (c: number[]) => c.map(v => Math.round(255 * v)).join(',');
      render = () => {
        const density = surface.width / width;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgb(${rgb(SKY)})`;
        ctx.fillRect(0, 0, surface.width, surface.height);
        const core = mix(0.85, 0.92, home),
          skirt = mix(0.15, 0.08, home);
        for (const f of fields()) {
          if (f.cover < 0.002) continue;
          // Drawn as a circle in a frame turned and squashed to the form's proportions.
          const squash = f.ry / f.rx,
            reach = 5.2 * f.rx * height,
            colour = rgb(f.color);
          ctx.setTransform(density, 0, 0, density, f.x * height * density, f.y * height * density);
          ctx.rotate(f.angle);
          ctx.scale(1, squash);
          const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
          for (let k = 0; k <= 8; k++) {
            const t = k / 8,
              alpha =
                f.cover * (core * Math.exp(-13.5 * t * t) + skirt * Math.exp(-13.5 * 0.4 * t * t));
            fill.addColorStop(t, `rgba(${colour},${alpha.toFixed(4)})`);
          }
          ctx.fillStyle = fill;
          ctx.fillRect(-reach, -reach, 2 * reach, 2 * reach);
        }
        // The edges deepen toward the deep blue.
        const edge = mix(VIGNETTE.room, VIGNETTE.home, home);
        ctx.setTransform(
          density * 0.8 * width,
          0,
          0,
          density * 0.72 * height,
          density * 0.5 * width,
          density * 0.42 * height,
        );
        const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.1),
          deep = rgb(DEEP);
        for (let k = 0; k <= 6; k++) {
          const t = 0.4 + (0.7 * k) / 6;
          shade.addColorStop(
            t / 1.1,
            `rgba(${deep},${(edge * (k / 6) ** 2 * (3 - (2 * k) / 6)).toFixed(3)})`,
          );
        }
        ctx.fillStyle = shade;
        ctx.fillRect(-2, -2, 4, 4);
      };
      surface.dataset.renderer = 'canvas';
    }
    const draw = (now: number) => {
      if (disposed || lost || document.hidden) {
        frame = 0;
        return;
      }
      const elapsed = now - last;
      last = now;
      // Real elapsed time, clamped only against long stalls: a slow device sees
      // the same motion at a lower frame rate rather than slower motion.
      const dt = Math.max(0, Math.min(elapsed / 1000, 0.25));
      const moving = !reduced.matches;
      if (moving && elapsed > 0 && elapsed < 1000) {
        cadenceTotal += elapsed;
        cadenceFrames++;
        if (cadenceFrames >= 45) {
          // Slow against the display's own interval: a display held to 30 Hz is not a slow device.
          if (cadenceTotal / cadenceFrames > Math.max(22, display.interval * 1.25)) {
            if (surface.dataset.renderer === 'canvas' && scale > 0.5) {
              scale = Math.max(0.5, scale * 0.75);
              sizeDirty = true;
            } else thinMotes();
          }
          cadenceTotal = 0;
          cadenceFrames = 0;
        }
      }
      const resized = sizeDirty;
      if (sizeDirty) fit();
      // The room settles into a new mood over a couple of seconds, and into or out of the home
      // page's aurora over about one.
      const ease = 1 - Math.exp(-dt / 1.6);
      mood += (Math.max(-1, Math.min(1, latest.current.mood)) - mood) * ease;
      sharp += ((latest.current.sharp ? 1 : 0) - sharp) * ease;
      home += ((latest.current.home ? 1 : 0) - home) * (1 - Math.exp(-dt / 0.6));
      if (!moving) {
        home = latest.current.home ? 1 : 0;
        mood = Math.max(-1, Math.min(1, latest.current.mood));
        sharp = latest.current.sharp ? 1 : 0;
      }
      const scroll = scrollY,
        moved = moving ? scroll - scrolled : 0;
      scrolled = scroll;
      // A jump (a link, the page returning to its top) is not a scroll: its speed is capped.
      const speed = dt > 0 ? Math.max(-6, Math.min(6, moved / height / dt)) * height : 0;
      if (dt > 0) scrollSpeed += (speed - scrollSpeed) * Math.min(1, dt / 0.08);
      else scrollSpeed = 0;
      // The glow at the foot of the page gathers over the last viewport of the scroll.
      end = Math.min(1, Math.max(0, 1 - (foot - scroll) / height)) * home;
      if (moving) {
        // Pointer: a spring with a damping ratio of one, about a second to settle.
        const k = 26,
          c = 2 * Math.sqrt(k);
        for (let s = 0, n = Math.ceil(dt / (1 / 60)); s < n; s++) {
          const h = dt / n;
          velocityX += (k * (aimX - leanX) - c * velocityX) * h;
          velocityY += (k * (aimY - leanY) - c * velocityY) * h;
          leanX += velocityX * h;
          leanY += velocityY * h;
        }
        // The light drifts more slowly while Tsuko speaks.
        time += dt * (1 - 0.5 * Math.max(0, mood));
        if (home > 0.004) stepMotes(dt, moved);
      } else if (home > 0.004) stepMotes(0, 0);
      // The light fades itself in over about two seconds when the page opens.
      fade = moving ? Math.min(1, fade + dt / 2.2) : 1;
      shownFade = fade * fade * (3 - 2 * fade);
      // The 2D fallback repaints its slow fields ten times a second rather than every frame, and not
      // at all while subdued behind a dialog: a dialog blurs the page, and each repaint would have
      // the whole view blurred again.
      const flat = surface.dataset.renderer === 'canvas';
      if (resized || !moving || !flat || (!latest.current.subdued && now - painted >= 100)) {
        painted = now;
        render();
      }
      const motion = moving ? 'continuous' : 'still';
      if (surface.dataset.motion !== motion) surface.dataset.motion = motion;
      frame = moving ? requestAnimationFrame(draw) : 0;
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      last = performance.now() - 16.67;
      cadenceTotal = 0;
      cadenceFrames = 0;
      if (!document.hidden && !lost) frame = requestAnimationFrame(draw);
    };
    const contextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      cancelAnimationFrame(frame);
    };
    const aim = (event: PointerEvent) => {
      stirX = event.clientX;
      stirY = event.clientY;
      if (event.pointerType === 'mouse') {
        aimX = event.clientX / innerWidth - 0.5;
        aimY = 0.5 - event.clientY / innerHeight;
      }
    };
    // A finger dragging the page stirs the motes too: touch moves keep coming while it scrolls.
    const drag = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      stirX = touch.clientX;
      stirY = touch.clientY;
    };
    const rest = () => {
      aimX = 0;
      aimY = 0;
      stirX = stirredX = NaN;
      stirVX = stirVY = 0;
    };
    addEventListener('pointermove', aim, { passive: true });
    addEventListener('touchmove', drag, { passive: true });
    addEventListener('touchend', rest, { passive: true });
    document.addEventListener('pointerleave', rest);
    // Under reduced motion nothing loops, so a resize, or a new state (leaving the home page, a new
    // mood), draws one new still frame.
    const invalidate = (entries: ResizeObserverEntry[]) => {
      const box = entries[entries.length - 1].contentRect;
      if (box.width && box.height) {
        cssWidth = box.width;
        cssHeight = box.height;
      }
      sizeDirty = true;
      measure();
      if (!disposed && !frame) restart();
    };
    const redraw = () => {
      if (!disposed && !frame) restart();
    };
    surface.addEventListener('light-state', redraw);
    const sizes = new ResizeObserver(invalidate);
    sizes.observe(surface);
    // The page's height decides where its foot is: observed, never read per frame.
    const page = new ResizeObserver(measure);
    page.observe(document.body);
    document.addEventListener('visibilitychange', restart);
    reduced.addEventListener('change', restart);
    surface.addEventListener('webglcontextlost', contextLost);
    restart();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      sizes.disconnect();
      page.disconnect();
      release();
      removeEventListener('pointermove', aim);
      removeEventListener('touchmove', drag);
      removeEventListener('touchend', rest);
      document.removeEventListener('pointerleave', rest);
      document.removeEventListener('visibilitychange', restart);
      reduced.removeEventListener('change', restart);
      surface.removeEventListener('webglcontextlost', contextLost);
      surface.removeEventListener('light-state', redraw);
    };
  }, []);
  // A still (reduced motion) light redraws only when something changes.
  useEffect(() => {
    canvas.current?.dispatchEvent(new Event('light-state'));
  }, [home, mood, sharp, subdued]);
  return (
    <canvas
      ref={canvas}
      className={`page-light${subdued ? ' is-subdued' : ''}`}
      aria-hidden="true"
    />
  );
}
