import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { display, holdAt, measureDisplay, story as scroll } from './story';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'muted';
// The SDK exposes a normalised voice-band meter. Amplify normal speech gently,
// suppress its noise floor, then use a quick attack and softer release.
function audioEnvelope(previous: number, sample: number, dt: number) {
  const target = Number.isFinite(sample)
    ? Math.min(1, Math.sqrt(Math.max(0, sample - 0.006)) * 2.1)
    : 0;
  return previous + (target - previous) * (1 - Math.exp(-dt / (target > previous ? 0.055 : 0.18)));
}
// The same meter split into [100-300 Hz, 300 Hz-2 kHz, 2-8 kHz], each the
// mean of the SDK's normalised frequency bytes over its range. In speech the
// low and mid bands sit above the overall level and the high band below it;
// `share` is a band's usual share of the level, so a caller without bands can
// derive them from the level. Each band has its own floor, gain and release:
// the breath lingers, articulation follows syllables, air comes and goes. The
// high band's floor sits above the air in vowels, so only sibilance (an s, a
// sh, a t's release) lights it; derived from the level, it stays faint.
const BANDS = [
  { share: 3, floor: 0.018, gain: 1.21, release: 0.55 },
  { share: 2.4, floor: 0.014, gain: 1.36, release: 0.24 },
  { share: 0.3, floor: 0.03, gain: 2.5, release: 0.16 },
] as const;
const BAND_ATTACK = 0.05;
function bandEnvelope(previous: number, sample: number, dt: number, band: (typeof BANDS)[number]) {
  const target = Number.isFinite(sample)
    ? Math.min(1, Math.sqrt(Math.max(0, sample - band.floor)) * band.gain)
    : 0;
  return (
    previous +
    (target - previous) * (1 - Math.exp(-dt / (target > previous ? BAND_ATTACK : band.release)))
  );
}
// Ignition: an emission surge that peaks at 120 ms, a radius kick on an
// underdamped spring (peak about +4 % at 130 ms, one small undershoot) and a
// burst of dust that decays over about 0.8 s.
const IGNITE = {
  surge: 0.55,
  surgePeak: 0.12,
  kickOmega: 9,
  kickDamping: 0.55,
  kickVelocity: 0.69,
  burst: 2,
  burstDecay: 0.27,
  length: 1.1,
};

// A body of fine dots that never stops flowing. Every dot's place is worked
// out fresh each frame from its seeds, the clocks and the form, so there is no
// simulation to keep and any moment can be drawn exactly.
//
// The orb is a closed, whole sphere of light drawn as one fine, even mesh: a
// golden-angle lattice on its surface, with two faint shells under it for depth,
// over a faint body of its own colour. Its current runs from a pole just behind
// its top edge, down across the face and round into a pole at its bottom edge,
// so the face is covered evenly and no opening ever faces you. The mesh never
// stops turning: the body spins slowly about that axis, its latitudes slide past
// each other on a slow wave and two storms on the face swirl it, so every dot
// travels while its neighbours stay its neighbours and the rows stay visible. The
// breath is drawn in light: bands roll down the current across the face, and a
// few tracers race along it and ride arches out of the body and back. Its edge
// rises in uneven lobes that roll slowly round it, and a faint veil of dust turns
// round it. The dots are white over a deeper sky-blue body, a little cooler toward
// the bottom; the rim is whiter, the far side, seen through the face, dimmer and
// bluer, and a flush of hot pink rides each band of the breath. Inhaling is the
// same flow run backwards.
//
// On the home page the same dots take the story's forms as it scrolls
// (story.ts): a field of stars you fly through (the opening), a tilted target
// of rings orbiting one bright aim (Goal), the rings cracked along one fault
// with a hot point and sparks (Weak spot), lanes streaming forward and up into
// one path (Better plan) and one bright dial of loose dots with flowing ticks
// and a pulse (Test). While a form holds, the scroll still moves it: the target
// tips toward edge-on, the crack widens, the view travels along the path and
// the pulse sweeps round. Between forms each dot leaves on its own time and
// spirals into its new place, so a form dissolves from one side and assembles
// on the other; strands of neighbours leave together and bend through one
// shared current, so a flight streams in ribbons. Nothing crossfades. At the
// close a ring is drawn round the orb for each mark, and at the foot of the
// page the orb rises out of the footer's hairline.
//
// Motion reads as light: tracers, and in flights or a fast scroll every dot
// the device can afford, draw a 1 px streak from where they were a moment ago,
// its light spread along its length as a long exposure would; a fast scroll
// draws each streak longer along the dot's own motion. On the bright ground each
// dot is laid over what is behind it rather than added as light (which would wash
// out to white on the blue): its light sets how opaque it is and eases toward
// white, so dense light rolls off instead of clipping flat. A pointer or a finger draws a wake
// through the dots: they are carried along behind the hand and two eddies curl
// either side of its path, settling over about a second.
//
// The voice arrives in three bands. The low band (the voice's fundamental) is
// its breath: the body swells and the arches rise. The mid band (its formants)
// is articulation: the flow quickens and ripples run along it, down the current
// while Tsuko speaks and back up it while it listens, when the whole flow turns
// to an inhale. The high band (sibilance and air) glints across the surface and
// sparks the tracers. A call connecting ignites the body once; a call closing
// exhales it into one line of light.

/** How long the exhale takes to gather the orb into its line, in milliseconds. */
export const EXHALE_MS = 900;
/**
 * The held line's half width in orb radii (the orb radius is 30 % of the canvas, centred at
 * 50 % / 44.2 %). Its light is full out to 45 % of this and fades smoothly to nothing at its ends.
 */
export const LINE_HALF_WIDTH = 1.25;
// Where things sit, in stage units: half the side of the orb's square is 1, x runs
// across it (to ±aspect, how far the scene reaches either side) and y up. The orb's
// centre and radius; the marks' forms are framed by uDisc (centre, scale, tilt)
// instead. uFrame places the square in the canvas: the call room's canvas is the
// square itself, the home page's covers the whole view with the square where the
// page puts it, so no form ever stops at the edge of a box.
const BODY = { x: 0, y: 0.116, r: 0.6 };
/** Where the orb sits in its square: its centre's depth from the top and its radius, as shares of the side. */
export const ORB_SQUARE = { centre: 0.5 - BODY.y / 2, radius: BODY.r / 2 };
// Weak spot breaks along this angle of the target: at its near edge, a little to the right, where
// the crack opens across the view instead of along the line of sight.
const FAULT = 1;
// The marks' frame is tilted this far toward you (radians): low, so the target lies nearly flat.
const TILT = 0.21;
// The dots' program is compiled for one form (FROM = TO) or one flight between
// two (FROM to TO), and for the dots or for their streaks (LINE), so each
// program holds only the work it draws: a renderer that runs both sides of a
// branch (as software renderers do) never pays for forms it is not showing.
const dotVertex = (from: number, to: number, line: boolean) => `
#define FROM ${from}
#define TO ${to}
#define LINE ${+line}
precision highp float;
#define PI 3.14159265
#define TAU 6.2831853
// Every clock in here repeats every 600 s (Q is one turn in that time), so
// uTime wraps there and stays precise for as long as the page is open.
const float Q=TAU/600.;
// The palette on the sky-blue ground: white dots, shaded toward a light sky blue (LIGHT) and a
// deeper one (BLUE) for depth, ice for the listening cool, and the hot-pink accent (PINK, with a
// lighter BLUSH) for the breath's bands, some tracers, the speaking warmth and the marks' aims.
const vec3 WHITE=vec3(.99,1.,1.),ICE=vec3(.86,.96,1.),LIGHT=vec3(.62,.86,.97),BLUE=vec3(.2,.6,.82);
const vec3 PINK=vec3(.85,.22,.58),BLUSH=vec3(.97,.62,.82);
const vec3 BODY=vec3(${BODY.x.toFixed(3)},${BODY.y.toFixed(3)},${BODY.r.toFixed(3)});
const float FAULT=${FAULT.toFixed(3)};
const vec3 HOT=vec3(.64*cos(FAULT),.012,.64*sin(FAULT));
// The exhale's line: its half width in radii, how far out its light stays
// full (a share of the half width), its colour, how thin it is against the
// body and how much of the light crowded together by flattening each dot gives up.
const float LINE_HALF=${LINE_HALF_WIDTH.toFixed(3)},LINE_FULL=.45,LINE_THIN=.01,CONCENTRATE=.7;
const vec3 LINE_TINT=vec3(.94,.99,1.);
// Seeds: four randoms; the lattice (place along the flow, azimuth, shell
// radius, kind + strand); and which end of its streak a vertex is.
attribute vec4 aSeed,aLat;
attribute float aEnd;
uniform float uTime,uPhase,uPhaseRate,uMix,uMixRate,uExposure,uPx,uAspect,uFast,uCap,uHorizon;
uniform float uWave,uLow,uMid,uHigh,uEnergy,uListen,uSpeak,uThink,uMuted,uWarmth,uIntro,uScale,uBurst,uLineGain,uEmit,uWakeOn;
// How far the orb's own lattice (its net of dots) steps back behind the energy body, 0 to 1.
uniform float uNet;
// The exhale, each 0 to 1: dust gone, body flattened, line widened, light gathered.
uniform vec4 uClose;
// The marks' frame (centre, scale, tilt); the pointer's wake now and a moment behind (place, velocity);
// how far each mark's ring round the orb has been drawn, at the close.
uniform vec4 uDisc,uWakeA,uWakeB,uLit;
// The orb's square in the canvas: its centre in clip space, and its side over the canvas's width and height.
uniform vec4 uFrame;
// The orb's turn (its lean and slow sway) and the two storms' centres on its face.
uniform mat3 uTurn;
uniform vec3 uStormA,uStormB;
// How far each of the two forms drawn (FROM, TO) is through its hold, as the page scrolls.
uniform vec2 uTilt,uRes,uHold;
varying vec4 vColor;
varying float vRadius,vSoft;
// The dot's kind (0 lattice, 1 tracer, 2 dust, 3 aim) and its strand's seed,
// shared by about 400 neighbours so they fly together; the hold of the form being placed.
float K,STRAND,H;
// The orb's undisplaced direction, for the exhale's line.
vec3 N;
struct Form{vec3 p;vec3 col;float lum;float soft;};
vec3 turnX(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z);}
vec3 turnY(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
float wrapAngle(float a){return mod(a+PI,TAU)-PI;}
// A clock rate rounded to whole turns in 600 s.
float turns(float w){return floor(w/Q+.5)*Q;}
vec3 hash3(float n){return fract(sin(vec3(n*127.1,n*311.7,n*74.7))*43758.5453);}
// Arnold-Beltrami-Childress flow: divergence-free, so a flock neither clumps nor thins.
vec3 abc(vec3 p){return vec3(sin(p.z)+.8*cos(p.y),.9*sin(p.x)+cos(p.z),.8*sin(p.y)+.9*cos(p.x));}
// The surface's slow lumps: three travelling waves across the sphere.
float lumps(vec3 n,float t){
 return .5*sin(dot(n,vec3(3.1,1.4,-2.))+t*Q*13.)+.42*sin(dot(n,vec3(-1.9,3.4,1.2))-t*Q*9.)
       +.36*sin(dot(n,vec3(1.1,-1.8,3.6))+t*Q*17.);
}
// Uneven lobes round its edge: waves of five, seven and eleven round the line of
// sight, strongest at the silhouette, each rolling round it at its own pace.
float scallops(vec3 n,float t){
 float a=atan(n.y,n.x);
 return (.018*sin(5.*a+t*Q*7.)+.014*sin(7.*a-t*Q*11.)+.008*sin(11.*a+t*Q*13.))*(1.-n.z*n.z);
}
// A storm: a twist about c that the current flows through, so dots trace an eddy.
vec3 storm(vec3 d,vec3 c,float amount){
 float w=amount*exp((dot(d,c)-1.)*14.),cw=cos(w),sw=sin(w);
 return d*cw+cross(c,d)*sw+c*dot(c,d)*(1.-cw);
}
// A form's local point (with its own perspective) placed on the stage; z keeps the depth.
vec3 stage(vec3 q,vec2 c,float s){float k=5./(5.-q.z);return vec3(c+q.xy*k*s,q.z*s);}
vec3 toDisc(vec3 p){return turnX(vec3((p.xy-uDisc.xy)/uDisc.z,p.z/uDisc.z),-uDisc.w);}
vec3 fromDisc(vec3 q){return stage(turnX(q,uDisc.w),uDisc.xy,uDisc.z);}
// The breath's rate per unit of phase: tracers race, dust idles, the inner
// dots drift. Thousandths, so the phase can wrap at 1000.
float orbRate(){
 if(K==1.)return floor(60.+40.*aSeed.z)/1000.;
 if(K==2.)return .006;
 return (16.+floor(.5+33.*(1.-aLat.z)))/1000.;
}
// A dot's direction on the body: its place along the current (u), from the pole
// at the top to the pole at the bottom, and its azimuth round that axis. The poles
// sit on the silhouette (uTurn tips the top one just behind it), so the current
// crosses the face and nothing opens toward you. The lattice covers both poles. The
// mesh spins once in 100 s, and its latitudes slide past each other on a slow wave,
// so it shears and recovers without ever tearing.
vec3 orbDirection(float u,float t){
 float cy=1.-2.*u,sy=sqrt(max(0.,1.-cy*cy));
 float phi=TAU*aLat.y+1.5*(1.-cy)+t*Q*6.+.45*sin(t*Q*7.+2.6*cy);
 return vec3(sy*cos(phi),cy,-sy*sin(phi));
}
// The mesh keeps its place along the flow; the tracers, dust and inner dots ride the breath.
float orbU(float ph){return K==0.?aLat.x:fract(aLat.x+ph*orbRate());}

// 0. The orb: a closed mesh breathing light down its current, across the face, from pole to pole.
Form orbForm(float t,float ph){
 Form f;
 float u=orbU(ph);
 vec3 d=orbDirection(u,t);
 // Two storms ride on the face and swirl the mesh into slow eddies.
 vec3 e=storm(storm(d,uStormA,.45),uStormB,-.38);
 vec3 n=uTurn*e;
 N=n;
 float lump=lumps(n,t);
 // Articulation: ripples run along the flow, down the current while Tsuko
 // speaks and back up it while it listens. Silent, the orb skips them.
 float voiced=uMid*(uSpeak+.9*uListen),ripple=0.;
 if(voiced>0.)ripple=sin(u*TAU*4.-uWave);
 float r=aLat.z*(1.+.022*sin(t*Q*86.)+.05*lump+scallops(n,t)+uLow*(.05-.075*uListen)-.02*uListen)*(1.+.035*voiced*ripple);
 vec3 p=n*r;
 float rim=1.-abs(n.z),lum;
 // White, a little cooler toward the bottom, as if lit from above, and whiter still at the rim.
 vec3 col=mix(mix(LIGHT,ICE,smoothstep(-.9,.2,n.y)),WHITE,smoothstep(.3,.9,rim)*.7+.3*smoothstep(.2,.9,n.y));
 // Speaking flushes the lower body hot pink; listening cools it to white ice.
 col=mix(col,PINK,.62*max(0.,uWarmth)*smoothstep(.4,-.9,n.y));
 col=mix(col,ICE,.5*max(0.,-uWarmth));
 lum=.85+1.1*rim*rim*rim;
 float far=1.-smoothstep(-.3,.25,n.z);
 lum*=1.-.62*far;
 col=mix(col,BLUE,.55*far);
 // What rides the current (tracers, dust) fades in at one pole and out at the
 // other, so it never pops as it starts again; the mesh stays whole.
 if(K>0.)lum*=smoothstep(0.,.06,u)*(1.-smoothstep(.9,1.,u));
 // The breath: bands of light roll down the current across the face on the flow's phase, a
 // flush of hot pink at each crest.
 float breath=sin(TAU*(3.*u-.1*ph));
 lum*=1.+.35*breath;
 col=mix(col,PINK,.5*pow(max(0.,breath),3.)*(1.-far));
 // Sibilance glints: a third of the dots flash briefly, each on its own beat (one to two a second).
 if(uHigh>0.&&aSeed.z<.33){
  float g=max(0.,1.-abs(fract(aSeed.x+t*floor(600.+600.*aSeed.w)/600.)-.5)*12.);
  lum*=1.+3.*uHigh*g;
  col=mix(col,ICE,.6*uHigh*g);
 }
 // The surface carries the light; the two shells under it only lend it depth.
 lum*=(K==0.?(aLat.z>.99?1.:.35):mix(.45,1.,smoothstep(.9,.99,aLat.z)))*(.85+.12*lump);
 lum*=1.+.9*voiced*max(0.,ripple);
 f.soft=0.;
 if(K==1.){
  lum*=2.1*(1.+1.2*uHigh);
  // A fifth of the tracers run hot pink, the rest white.
  col=aSeed.y<.2?mix(PINK,BLUSH,.25+.4*uHigh):mix(col,WHITE,.5+.4*uHigh);
  // A third of the tracers ride arches out of the body and back in, like
  // field lines; the voice's breath lifts them.
  if(aSeed.w<.33){
   float L=1.14+.22*aSeed.y+.5*uLow,f0=asin(1./sqrt(L));
   float s=fract(aSeed.x+t*floor(30.+30.*aSeed.z)/600.),th=mix(f0,PI-f0,s),a=TAU*aLat.y;
   float h=L*sin(th)*sin(th);
   p=uTurn*vec3(sin(th)*cos(a),cos(th),sin(th)*sin(a))*h;
   lum=.8*sin(PI*s)*(1.+uLow);
  }
 }
 if(K==2.){
  // Dust drifts in a thin veil just off the surface, turning round the body as one slow current;
  // an ignition flings it out, the exhale draws it in.
  p=turnY(n,t*Q*8.)*(1.03+.12*aSeed.w+.3*uBurst*aSeed.y)*(1.-.25*uClose.x);
  lum*=.05*(1.+3.*uBurst)*(1.-uClose.x);
  if(aSeed.x>.94)f.soft=1.+3.*aSeed.y;
 }
 // The close: a ring round the orb for each mark, lit in turn as the page
 // scrolls through it, in one plane tipped toward you like the target's. A
 // ring's dots (tracers and dust) leave the body for it and draw it round from
 // one side, then orbit there, the inner rings faster, a bright head running
 // round each; behind the body a ring dims.
 if(uLit.x>0.&&(K==1.||K==2.)){
  float i=floor(fract(aSeed.y*7.7)*4.),on=i<.5?uLit.x:i<1.5?uLit.y:i<2.5?uLit.z:uLit.w;
  float at=fract(aLat.y+.25),k=clamp(on*1.6-at*.6,0.,1.);
  if(k>0.){
   k=k*k*(3.-2.*k);
   // As wide as the canvas allows: 1.16 to 1.54 radii, closer in on a narrow (phone) canvas.
   float rr=mix(1.16,min(1.54,.8*uAspect/BODY.z),i/3.)+(aSeed.x-.5)*.012,th=TAU*aLat.y+turns(.5*pow(rr,-1.5))*t;
   vec3 q=turnX(vec3(rr*cos(th),(aSeed.w-.5)*.01,rr*sin(th)),.3);
   q.xy=mat2(.99,-.12,.12,.99)*q.xy;
   float head=wrapAngle(th-t*Q*(70.+20.*i)-1.7*i),ring=(.45+2.2*exp(-head*head*30.))*(K==1.?1.3:1.);
   if(q.z<0.)ring*=mix(.12,1.,smoothstep(.95,1.15,length(q.xy)));
   p=mix(p,q,k)+vec3(0.,.25*sin(PI*k),0.);
   lum=mix(lum,ring,k);
   // White rings, bluer behind the body, a hot-pink head running round each.
   col=mix(col,mix(mix(WHITE,LIGHT,.7*smoothstep(.1,-.7,q.z)),PINK,.75*exp(-head*head*30.)),k);
   f.soft*=1.-k;
  }
 }
 if(K==3.)lum*=.55;
 lum*=1.+uEnergy*(.4+.9*rim);
 // Thinking: a band of light passes one way across the body, again and again.
 if(uThink>0.){
  float sweep=fract(t*Q*120./TAU),band=(dot(n.xy,vec2(.6,.8))-mix(-1.25,1.25,sweep))/.22;
  lum+=uThink*exp(-band*band)*1.4*sin(PI*sweep);
 }
 f.p=stage(p*uScale,BODY.xy,BODY.z);
 f.soft+=max(0.,abs(p.z)-.8)*1.4;
 f.col=col;
 f.lum=lum;
 return f;
}

// The aim, at the heart of the target and of the dial: a small white knot of
// fast orbits inside a hot-pink puff of dots that rises above the plane and hangs
// below it and sums into a glow at its heart. When the target breaks the knot
// slides out to the fault and becomes the hot point, whose light is mostly its
// glow (drawn with the core); the puff stays, dimmer.
Form aimForm(float t,float broken,bool knot){
 Form f;
 if(knot){
  float rr=(.008+.028*aSeed.y*aSeed.y)*(1.+1.2*broken),a=TAU*aSeed.z+turns((2.6+2.*broken)/(.3+rr*10.))*t;
  f.p=HOT*broken+vec3(rr*cos(a),(aSeed.w-.5)*.025,rr*sin(a));
  f.col=vec3(1.);
  f.lum=.4-.28*broken;
 }else{
  float rr=(.05+.22*pow(aSeed.y,1.5))*(1.-.3*broken),a=TAU*fract(aSeed.z*20.)+t*Q*86.,el=acos(1.-2.*aSeed.w);
  f.p=vec3(cos(a)*sin(el),cos(el)*1.15+.02,sin(a)*sin(el))*rr;
  f.col=mix(PINK,BLUSH,aSeed.y);
  f.lum=(1.1-.5*aSeed.y)*.75*(1.-.5*broken);
 }
 f.soft=0.;
 return f;
}

// 1 and 2. The target, whole (broken 0) or cracked along one fault (broken 1).
// Most of its dots crowd the inner ring, a dense tube of light; the second ring
// is lighter and the outer ones are loose dust, a share of which fills the aim's
// puff. Rings follow the orb's place along the flow, so neighbours stay
// neighbours. Broken, the two inner rings loosen, so their cracked ends fray into dots.
float ringRadius(float broken,out float ring){
 ring=floor(5.*pow(aLat.x,1.8));
 float R=.2+.2*ring+.012*ring*ring;
 float r=R+(aSeed.x+aSeed.y-1.)*(ring<.5?mix(.005,.012,broken):ring<1.5?mix(.005,.02,broken):ring<2.5?.032:2.5*(.012+.01*ring));
 // Loose dust keeps to its strand's orbit, so it shears into arms as the rings turn.
 if(K==0.&&aSeed.z<.25)r=aSeed.z<.12?R+(aSeed.x+aSeed.y+aSeed.w-1.5)*.12:mix(.08,1.4,pow(fract(STRAND*7.13+.12*aSeed.w),.8));
 if(K==2.)r=1.25+.4*aSeed.w;
 return max(r,.05);
}
float ringAngle(float r,float t,float broken){
 // Keplerian: inner orbits run faster. Broken, each ring runs at its own pace.
 return TAU*aLat.y+turns(.18*pow(r,-1.5)*mix(1.,.55+.3*sin(r*13.),broken))*t;
}
Form ringForm(float t,float broken){
 Form f;
 float ring,r=ringRadius(broken,ring),th=ringAngle(r,t,broken),soft=0.;
 bool dust=K==0.&&aSeed.z<.2,puff=K==0.&&aSeed.z>=.2&&aSeed.z<.25;
 float y=(aSeed.w-.5)*(dust?.07:ring<1.5?.006:.012);
 // White rings, a touch of ice toward the outer ones.
 vec3 col=mix(WHITE,ICE,.6*smoothstep(.3,.9,r));
 float lum=dust?.3:ring==0.?.3:ring==1.?.42:ring==2.?.55:.35;
 // Two bright arms on each ring, set by each dot's own angle, so they orbit with
 // its dots and the inner rings visibly outrun the outer ones.
 float arm=pow(.5+.5*sin(2.*TAU*aLat.y+3.*ring),3.);
 if(!dust)lum*=ring==0.?.6+.4*arm:.2+.8*arm;
 if(K==1.){lum=1.2;col=WHITE;}
 if(K==2.)lum=.25;
 vec3 p;
 if(K==3.||puff){
  Form a=aimForm(t,broken,K==3.&&aSeed.x<.35);
  p=a.p;
  col=a.col;
  lum=a.lum;
 }else if(broken>0.){
  // The orbits break: each ring opens along the fault, its two lips shear
  // apart (one lifts, one drops) and the rings buckle a little out of plane.
  // The far dust only slows and sways; the rings and the dust that hugs them
  // crack. The crack widens as the page scrolls through it.
  float rel=wrapAngle(th-FAULT),au=abs(rel),gap=(mix(.22,.5,H)+.12*r)*step(K,1.)*step(aSeed.z,.12+.88*float(!dust));
  float t2=FAULT+sign(rel)*(gap+(PI-gap)*au/PI),lip=exp(-au*3.);
  // The lips fray: their dots scatter a little across and out of the ring.
  float rr=r*(1.+.02*sin(7.*t2+r*20.))+.05*lip*(aSeed.w-.5);
  p=vec3(rr*cos(t2),y,rr*sin(t2));
  p.y+=.04*rr*rr*cos(2.*(t2-FAULT))+.05*sign(rel)*exp(-au*4.)+.03*lip*(aSeed.x-.5);
  // Light pools at the lips and the intact arcs dim, so the break owns the frame.
  lum*=(.55+1.2*lip)*mix(1.,smoothstep(0.,.08,au),sign(gap));
  col=mix(col,vec3(1.),.25*exp(-au*4.));
  if(K<1.5&&!dust&&(aSeed.y<.26||K==1.)){
   // Sparks: dots leak out of the fault and spill away, falling and cooling
   // from white through hot pink to blush, then start again unseen.
   float s=fract(t*floor(180.+120.*aSeed.w)/600.+aSeed.z);
   float spread=(aSeed.w-.5)*2.4+(STRAND-.5)*.8;
   vec3 dir=normalize(vec3(cos(FAULT-.35+spread),.25+aSeed.x*1.1,sin(FAULT-.35+spread)));
   p=HOT+dir*(.6+1.1*fract(aSeed.z*13.1))*s*1.1-vec3(0.,.6*s*s,0.);
   p+=.05*s*vec3(sin(s*9.+aSeed.w*6.),0.,cos(s*7.+aSeed.z*6.));
   lum=(K==1.?1.5:1.1)*pow(1.-s,1.4)*smoothstep(0.,.04,s)*smoothstep(1.,.85,s);
   col=mix(WHITE,mix(PINK,BLUSH,smoothstep(.4,.95,s)),smoothstep(0.,.25,s));
  }
 }else p=vec3(r*cos(th),y,r*sin(th));
 // Goal's camera moves as the page scrolls through it: the target tips from open
 // toward edge-on and draws nearer. Weak spot keeps the story's own tilt.
 vec3 q=turnX(p,mix(mix(.38,.1,H),uDisc.w,broken))*(1.+.15*H*(1.-broken));
 // The far dust is bluer, as if deeper in the light; dust nearer you is white.
 if(dust||K==2.)col=mix(col,BLUE,.7*smoothstep(.1,-.7,q.z));
 f.p=stage(q,uDisc.xy,uDisc.z);
 f.soft=soft+max(0.,abs(q.z)-.85)*1.6+(K==2.&&aSeed.x>.9?1.+2.*aSeed.y:0.);
 // A scatter of the loose dust sits out of focus, brighter on the near side, in front of the rings.
 if(dust&&aSeed.x>.95){
  f.soft+=.6+1.6*aSeed.y;
  if(q.z>.3)lum*=1.6;
 }
 f.col=col;
 f.lum=lum;
 return f;
}

// 3. The better plan: the rings realign into five lanes that run side by side,
// stream forward and up and wind together into one path, which runs on past
// the merge as one thin thread, up and out of the frame. Dots stream along in
// packets, speed up into the merge and start again at the back. As the page
// scrolls through it the view travels along the path and the lanes turn round it.
Form planForm(float t){
 Form f;
 float lane=floor(5.*pow(aLat.x,.9)),v=floor(32.+22.*aSeed.y)/600.;
 bool dust=K==0.&&aSeed.z<.1;
 if(K==1.)v=floor(90.+50.*aSeed.y)/600.;
 float s0=fract(aLat.y+v*t),s=1.35*s0*(.7+.3*s0),m=min(s,1.);
 vec3 c=vec3(-1.15+2.1*s,-.42+.28*s+.5*s*s,-.55+.95*s);
 vec3 tg=normalize(vec3(2.1,.28+s,.95)),n1=normalize(cross(tg,vec3(0.,1.,0.))),n2=cross(n1,tg);
 c-=tg*.25*H;
 float w=.2*pow(1.-m,1.5)+.004,tw=.5+2.2*m+lane*TAU/5.+H*PI;
 vec3 around=n1*cos(tw)+n2*sin(tw),beside=n1*sin(tw)-n2*cos(tw);
 vec3 p=c+around*w*(K==1.?.15:1.)+beside*(aSeed.w-.5)*(.01+.06*w);
 float packet=fract(s*9.-t*.8+lane*.37);
 float lum=(.5+.7*m)*smoothstep(0.,.15,s0)*(1.-smoothstep(1.05,1.33,s))*(.4+.6*smoothstep(.25,.4,packet)*smoothstep(1.,.85,packet));
 // The merge stays a point of light rather than a blob.
 lum*=1.-.45*exp(-(s-1.)*(s-1.)/.006);
 // White strands, bluer at their far start, that turn hot pink as they wind into one path.
 vec3 col=mix(mix(LIGHT,WHITE,smoothstep(0.,.45,s)),PINK,.8*smoothstep(.72,1.12,s));
 if(dust){
  // A faint haze of slower dots close round the lanes.
  float a=TAU*aSeed.x;
  p=c+(n1*cos(a)+n2*sin(a))*(w*(1.05+.5*aSeed.w)+.02);
  lum*=.12;
 }
 if(K==1.){lum*=2.;col=mix(col,WHITE,.4);}
 if(K==2.){
  float a=TAU*aLat.y+t*Q*8.;
  p=vec3(2.4*(aSeed.x-.5),(aSeed.y-.5)*1.,(aSeed.w-.5)*1.2)+.08*vec3(sin(a),cos(a),0.);
  lum=.05;
  col=mix(WHITE,BLUE,.7*smoothstep(.2,-.5,p.z));
 }
 if(K==3.){
  // The aim runs down the middle as the path's spine, and on into its thread.
  p=c+beside*(aSeed.w-.5)*.01;
  lum*=1.3;
 }
 vec3 q=turnX(p,.12);
 // Nothing reaches up into the heading.
 lum*=smoothstep(1.,.8,abs(q.y)/.9);
 f.p=stage(q,uDisc.xy,uDisc.z);
 f.soft=max(0.,abs(q.z)-.7)*1.6;
 f.col=col;
 f.lum=lum;
 return f;
}

// 4. The test: one bright dial seen nearly face-on, made of the same loose dots
// as the rings: a tube of dots that turns once in about seven seconds in two
// slow arms, a dotted scale just outside it, ticks of four dots each that flow
// outward together and start again, dust circulating round it and Goal's violet
// puff round the aim at its heart. One pulse laps it every 2.4 s as a comet and
// lights each tick it passes; scrolling through it sweeps the pulse once more round.
Form gaugeForm(float t){
 Form f;
 // The dial keeps a readable size on a narrow (phone) canvas.
 const float TICKS=48.;
 float RG=.48*max(1.,.95/uDisc.z),pulse=t*Q*250.+H*TAU,th=0.,r=0.,y=0.,lum=0.;
 vec3 col=WHITE,p;
 if(K==1.){
  th=pulse-.75*aSeed.x*aSeed.x;
  r=RG+(aSeed.y-.5)*.02;
  y=(aSeed.w-.5)*.012;
  lum=1.1*(1.-.75*aSeed.x);
  // The pulse is the dial's hot-pink comet, white at its head.
  col=mix(BLUSH,PINK,smoothstep(0.,.35,aSeed.x));
 }else if(K==0.&&aSeed.z<.05){
  // Each tick's dots keep to four places a quarter of its length apart, sliding out together.
  float i=floor(aLat.y*TICKS),major=step(mod(i,6.),.5);
  float slide=fract(floor(aSeed.w*4.)/4.+t*floor(18.+12.*fract(i*.618))/600.)+.03*(aSeed.x-.5);
  th=(i+.5)*TAU/TICKS+.005*(aSeed.y-.5);
  r=RG+.045+(.04+.025*major)*slide;
  float d=wrapAngle(th-pulse),lit=exp(-max(0.,-d)*2.2)*step(d,.06);
  lum=(.5+.4*major+2.*lit)*sin(PI*clamp(slide,0.,1.));
  col=mix(WHITE,PINK,.7*lit);
 }else if(K==0.&&aSeed.z<.12){
  // The scale: a ring of 240 small clusters of dots just outside the dial, turning with it.
  th=(floor(aLat.y*240.)+.5)*TAU/240.+t*Q*90.;
  r=RG+.03+(aSeed.x-.5)*.004;
  lum=.28;
  col=ICE;
 }else if(K==0.&&aSeed.z<.67){
  th=TAU*aLat.y+t*Q*90.;
  r=RG+(aSeed.x+aSeed.y-1.)*.022;
  y=(aSeed.w-.5)*.02;
  float d=wrapAngle(th-pulse),lit=exp(-d*d*60.)+.7*exp(d*4.)*step(d,0.);
  lum=(.2+2.*lit)*(.45+.55*pow(.5+.5*sin(2.*TAU*aLat.y),2.));
  col=mix(ICE,mix(WHITE,BLUSH,.6),lit);
 }else if(K<2.5){
  // Dust circulates round the dial, the inner orbits faster: a faint disc of the
  // lattice's own dots and a brighter, looser ring of the dust's.
  r=K==2.?.55+.5*aSeed.w:RG*(.85+.75*aSeed.w);
  th=TAU*aLat.y+turns(.2*pow(r/RG,-1.5))*t;
  y=(aSeed.x-.5)*.06;
  lum=K==2.?.32:.1;
 }
 if(K==3.){
  Form a=aimForm(t,0.,aSeed.x<.35);
  p=a.p;
  col=a.col;
  lum=a.lum*.8;
 }else p=vec3(r*cos(th),y,r*sin(th));
 vec3 q=turnX(p,1.15);
 if(K==2.||(K==0.&&aSeed.z>=.67))col=mix(col,BLUE,.7*smoothstep(.1,-.6,q.z));
 f.p=stage(q,uDisc.xy,uDisc.z);
 f.soft=0.;
 f.col=col;
 f.lum=lum;
 return f;
}

// 5. The opening: the orb opened into a field of stars that you fly through, a
// pass every seven and a half seconds and further as the page scrolls on. The
// far stars are many, fine, dim and cool, gathered toward the middle; most pass
// you before they blur, and a third come close, large, out of focus and quick,
// streaming out past the edges as bokeh. One in seventy is a large soft disc
// wherever it is, and half the stars are only a faint haze between the others.
// The stars gather in slow drifts, so the field has clouds and lanes rather than
// an even speckle. Each fades in far away and out as it passes, and starts again
// at the back. The field fills the canvas and fades only toward its corners.
vec3 fieldPlace(float t){
 float s=fract(aSeed.z+t*80./600.+.6*H),z=mix(4.,.12,s),a=TAU*aSeed.x;
 vec2 at=vec2(cos(a)*(1.+.35*(uAspect-1.)),sin(a))*pow(aSeed.y,.8)*2.3;
 return vec3(at/z,s);
}
Form fieldForm(float t){
 Form f;
 vec3 at=fieldPlace(t);
 float s=at.z,z=mix(4.,.12,s),pick=fract(aSeed.x*37.13+aSeed.y*11.7);
 vec2 w=at.xy*z;
 // Far stars are faint; near ones, out of focus, keep most of their light as they spread.
 float soft=max(0.,1.1-z)*3.5;
 if(pick>.986)soft=max(soft,3.+4.*aSeed.z);
 // The large soft discs keep their light however far they are.
 float lum=.9*smoothstep(0.,.15,s)*smoothstep(1.,.92,s)*(pick>.986?3.:mix(.2,1.,smoothstep(4.,.9,z)))*pow(1.+soft,1.4);
 lum*=pick<.5?.16:pick<.82?smoothstep(.45,.9,z):1.;
 lum*=.3+.7*smoothstep(-.4,.8,sin(w.x*1.7+.8)*sin(w.y*2.3-.5)+.6*sin(w.x*.9-w.y*1.3+2.));
 lum*=smoothstep(1.8,1.,length(at.xy/vec2(uAspect,1.)));
 // White stars, one in nine hot pink; far ones a little bluer.
 vec3 col=mix(WHITE,mix(PINK,BLUSH,.3),step(.89,aSeed.w));
 col=mix(col,LIGHT,.5*smoothstep(1.7,4.,z));
 if(K==1.){lum*=3.;col=mix(col,WHITE,.5);}
 f.p=vec3(uDisc.xy+at.xy,(1.5-z)*.6);
 f.soft=soft;
 f.col=col;
 f.lum=lum;
 return f;
}

#if FROM==0
#define formA orbForm
#elif FROM==1
#define formA(t,ph) ringForm(t,0.)
#elif FROM==2
#define formA(t,ph) ringForm(t,1.)
#elif FROM==3
#define formA(t,ph) planForm(t)
#elif FROM==4
#define formA(t,ph) gaugeForm(t)
#else
#define formA(t,ph) fieldForm(t)
#endif
#if TO==0
#define formB orbForm
#elif TO==1
#define formB(t,ph) ringForm(t,0.)
#elif TO==2
#define formB(t,ph) ringForm(t,1.)
#elif TO==3
#define formB(t,ph) planForm(t)
#elif TO==4
#define formB(t,ph) gaugeForm(t)
#else
#define formB(t,ph) fieldForm(t)
#endif
// When a dot leaves its form in a flight, 0 first and 1 last: the orb comes
// apart from its left, the field from its left too, the target cracks outward
// from its fault, the lanes let go from their front and the dial round from its pulse.
float leaveAt(float t,float ph){
#if FROM==0
 return clamp(.5+.45*(uTurn*orbDirection(orbU(ph),t)).x,0.,1.);
#elif FROM<3
 float ring,r=ringRadius(float(FROM-1),ring);
 return abs(wrapAngle(ringAngle(r,t,float(FROM-1))-FAULT))/PI;
#elif FROM==3
 return 1.-fract(aLat.y+floor(32.+22.*aSeed.y)/600.*t);
#elif FROM==4
 return fract(aLat.y-t*Q*250./TAU-H);
#else
 return clamp(.5+.4*fieldPlace(t).x/uAspect,0.,1.);
#endif
}
// Where the dot is at time t, phase ph and flight progress m. Each dot only
// works out the forms it is between: one before it leaves, one after it lands.
Form place(float t,float ph,float m){
 H=uHold.x;
#if FROM==TO
 return formA(t,ph);
#else
 float pr=clamp((m-(leaveAt(t,ph)*.82+.12*STRAND+.02*aSeed.y)*.6)/.4,0.,1.);
 if(pr<=0.)return formA(t,ph);
 H=uHold.y;
 if(pr>=1.)return formB(t,ph);
 H=uHold.x;
 Form a=formA(t,ph);
 H=uHold.y;
 Form b=formB(t,ph),f;
 float e=pr*pr*pr*(pr*(pr*6.-15.)+10.),arc=sin(PI*e);
 // In the target's frame each dot spirals forward round the centre, the way the
 // rings turn, swinging wide and lifting as it goes: a whirlpool, not a blend.
 vec3 la=toDisc(a.p),lb=toDisc(b.p);
 float ra=length(la.xz),rb=length(lb.xz),aa=atan(la.z,la.x),ab=atan(lb.z,lb.x),span=length(lb-la);
 // A strand of neighbours leaves together and shares its swing and lift; only
 // its timing differs along it.
 vec3 sd=hash3(STRAND+float(FROM)*.13+float(TO)*.29)-.5;
 float turn=mix(mod(ab-aa+PI,TAU)-PI,mod(ab-aa,TAU)+1.5+.4*sd.x+.15*aSeed.x,smoothstep(.25,.7,span));
 float an=aa+turn*e,rr=mix(ra,rb,e)*(1.+.3*arc*min(1.,span));
 vec3 q=vec3(rr*cos(an),mix(la.y,lb.y,e)+arc*span*(.12*sd.y+.03*(aSeed.w-.5)+.06),rr*sin(an));
 // Every strand bends through one shared current, sampled where it is on its
 // way, so neighbouring strands sweep together in sheets and curl like ink.
 q+=abc(mix(la,lb,e)*1.3+vec3(0.,0.,t*Q*19.))*arc*.35*min(1.,span);
 q+=abc(q*2.2+vec3(1.7,0.,t*Q*23.))*arc*(.015+.04*span);
 // What the frame change leaves out (each form's own perspective) comes back in.
 f.p=fromDisc(q)+mix(a.p-fromDisc(la),b.p-fromDisc(lb),e);
 f.col=mix(mix(a.col,b.col,e),ICE,.2*arc);
 // Flights between two of the marks' forms dim at their peak, so they never burn white.
 f.lum=mix(a.lum,b.lum,e)*(1.-(FROM>0&&TO>0?.4:.15)*arc);
 f.soft=mix(a.soft,b.soft,e);
 return f;
#endif
}
// The pointer's wake: the hand carries the dots along behind it, and where it
// was a moment ago two eddies turn the opposite ways either side of its path,
// drawing the dots between them after it, as water follows a hand.
vec2 wake(vec2 q){
 vec2 d=q-uWakeA.xy;
 vec2 o=exp(-dot(d,d)*12.)*(uWakeA.zw*.09+d*.02*min(length(uWakeA.zw),3.));
 float sp=min(length(uWakeB.zw),3.);
 vec2 v=uWakeB.zw/max(sp,1e-4),n=vec2(-v.y,v.x);
 vec2 e1=q-uWakeB.xy-n*.16,e2=q-uWakeB.xy+n*.16;
 o+=(vec2(-e1.y,e1.x)*exp(-dot(e1,e1)*35.)-vec2(-e2.y,e2.x)*exp(-dot(e2,e2)*35.))*1.2*sp;
 return o;
}
void main(){
 K=floor(aLat.w);
 STRAND=fract(aLat.w)*1.02;
 Form h=place(uTime,uPhase,uMix);
 vec3 c=h.col;
 float lum=h.lum;
 vec2 s=h.p.xy;
 // The exhale: the body flattens onto a horizontal line through its centre and
 // widens along it, and its light evens out and gathers into the line: full
 // across the middle, fading to nothing at the ends. Each dot's place along the
 // line is its direction, so the dots spread evenly along it.
 #if FROM==0&&TO==0
 if(uClose.y>0.){
  vec2 l=(s-BODY.xy)/BODY.z;
  s=BODY.xy+vec2(mix(l.x,N.x*LINE_HALF,uClose.z),l.y*(1.-uClose.y))*BODY.z;
  float line=uLineGain*(1.-smoothstep(LINE_FULL,1.,abs(N.x)))*step(K,1.5);
  float thin=max(1.-uClose.y,LINE_THIN);
  lum=exp(mix(log(max(lum,1e-4)),log(max(line,1e-4)/pow(LINE_THIN,CONCENTRATE)),uClose.w))*pow(thin,CONCENTRATE)*step(1e-4,line+1.-uClose.w);
  c=mix(c,LINE_TINT,uClose.w);
 }
 #endif
 // The orb's net steps back so the energy body carries the orb: its loose dust (half as bright) and tracers stay,
 // and the closing line gathers every dot back. The marks' forms keep all their dots.
 if(K==0.)lum*=1.-uNet*(aSeed.z>=.25?1.:.5)*(1.-uClose.w);
 // Assembly: dots arrive from a wide, scattered shell, each with its own delay.
 float k=1.;
 vec3 from=vec3(0.);
 if(uIntro<1.){
  float delay=aSeed.w*.45;
  k=1.-pow(1.-clamp((uIntro-delay)/(1.-delay),0.,1.),3.);
  from=normalize(vec3(aSeed.zyx-.5)+.01)*(1.6+1.1*aSeed.y);
  s=mix(BODY.xy+from.xy*BODY.z,s,k);
  lum*=k;
 }
 vec2 stir=vec2(0.);
 if(uWakeOn>0.){
  stir=wake(s);
  // Stirred dots catch a little more light, keeping their colour.
  float moved=min(1.,length(stir)*14.);
  lum*=1.+.6*moved;
  c=mix(c,ICE,.15*moved);
 }
 s+=stir;
 // Nothing shows below the page's last edge, which the orb rises from at the end: the light
 // thins out over a short depth above that edge, so the orb rises out of mist, never cut by it.
 lum*=smoothstep(uHorizon+.02,uHorizon+.24,s.y);
 float rad=uPx*(1.+h.soft);
 vRadius=rad;
 vSoft=h.soft;
 #if LINE
  // A streak from where the dot was a moment ago. Both ends work out both
  // places, so a dot that wraps round (or starts again) draws no streak across
  // the form, and no streak runs longer than uCap device pixels. A fast scroll
  // draws every streak longer along the dot's own motion, as a longer exposure would.
  float back=uExposure*(K==1.?3.:K==2.?2.:1.);
  Form b=place(uTime-back,uPhase-back*uPhaseRate,clamp(uMix-back*uMixRate,0.,1.));
  vec2 tail=mix(BODY.xy+from.xy*BODY.z,b.p.xy,k)+stir*.25;
  tail=s+(tail-s)*(1.+2.5*uFast);
  #if FROM==0&&TO==0
  // Round the orb only the dust's few out-of-focus motes streak; the rest is a quiet veil.
  if(K==2.&&aSeed.x<.94)lum=0.;
  #endif
  vec2 run=(tail-s)*uFrame.zw*.5*uRes;
  float len=length(run);
  if(len>uCap*3.||lum<.004){
   gl_Position=vec4(2.,2.,0.,1.);
   vColor=vec4(0.);
   vRadius=-1.;
   return;
  }
  if(len>uCap)tail=s+(tail-s)*uCap/len;
  s=mix(s,tail,aEnd);
  // Its light spreads along its length, as a long exposure does, but a line a
  // pixel wide keeps enough of it to read.
  lum*=(1.-aEnd)*sqrt(min(1.,2.2*uPx/max(len,1.)));
  vRadius=-1.;
 #else
 lum*=1./((1.+h.soft)*(1.+h.soft));
 #endif
 vec2 ndc=uFrame.xy+s*uFrame.zw;
 // Light fades out toward the canvas's edges on an ellipse (a circle across the
 // canvas), so no form ever shows an edge and nothing reaches the border; soft,
 // wide dots stop sooner.
 float edge=length(ndc);
 lum*=smoothstep(.92,.74,edge)*(h.soft>.5?smoothstep(.84,.64,edge):1.);
 c=mix(c,vec3(dot(c,vec3(.3,.59,.11))),uMuted*.8);
 // On the bright ground a dot is paint, not added light: its light sets how opaque it is, easing
 // toward fully opaque past six tenths instead of clipping, and a very bright dot runs whiter, so
 // dense light rolls off toward white and keeps its hue.
 float x=lum*uEmit*(1.-.55*uMuted);
 float alpha=min(x,.6)+.4*(1.-exp(-max(x-.6,0.)/.4));
 c=mix(c,WHITE,.5*smoothstep(1.,2.4,x));
 vColor=vec4(c*alpha,alpha);
 gl_Position=vec4(ndc,0.,1.);
 gl_PointSize=2.*rad+2.;
}`;

const dotFragment = `
precision mediump float;
varying vec4 vColor;
varying float vRadius,vSoft;
void main(){
 float a=1.;
 // A dot is a crisp disc, anti-aliased by its coverage; a soft one (out of
 // focus) feathers. A streak (no radius) is its 1 px line.
 if(vRadius>0.){
  float d=length(gl_PointCoord-.5)*(2.*vRadius+2.);
  a=clamp((vRadius+.5-d)/(1.+vSoft*vRadius*.5),0.,1.);
 }
 gl_FragColor=vColor*a;
}`;
// Simplex noise (Ashima / Ian McEwan, MIT) for the energy streams.
const NOISE_GLSL = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 q0=vec3(a0.xy,h.x);
  vec3 q1=vec3(a0.zw,h.y);
  vec3 q2=vec3(a1.xy,h.z);
  vec3 q3=vec3(a1.zw,h.w);
  vec4 nr=taylorInvSqrt(vec4(dot(q0,q0),dot(q1,q1),dot(q2,q2),dot(q3,q3)));
  q0*=nr.x;q1*=nr.y;q2*=nr.z;q3*=nr.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(q0,x0),dot(q1,x1),dot(q2,x2),dot(q3,x3)));
}
`;
// The body behind the dots: a ball of energy, drawn as light over the sky so it never reads as
// a darker ball. Streams of light flow through the sphere, turning with the
// dots; a restrained warm centre, a hot-pink rim and a flickering corona just past the edge. The
// voice moods steer the flow: listening draws it inward, thinking circles it round a sweeping
// ring, speaking throws it outward with the voice. The glow of the aim, the hot point or where
// the path leads is laid over it in the marks' forms.
const coreVertex = `
attribute vec2 aPosition;
uniform vec4 uBox,uFrame;
varying vec2 vStage;
void main(){vec2 p=uBox.xy+aPosition*uBox.zw;vStage=p;gl_Position=vec4(uFrame.xy+p*uFrame.zw,0.,1.);}`;
const coreFragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vStage;
uniform vec3 uCore,uGlowColor;
uniform vec4 uGlow;
uniform float uHorizon,uTime,uListen,uThink,uSpeak,uEnergy,uLow,uMuted;
uniform mat3 uTurn;
const vec3 SNOW=vec3(.99,1.,1.),MIST=vec3(.62,.86,.97),PINK=vec3(.85,.22,.58);
${NOISE_GLSL}
void main(){
 vec2 o=(vStage-uCore.xy)/max(uCore.z,1e-3);
 // 1 is the body's edge, just inside the dots; the corona reaches past it.
 vec2 p=o*.92;
 float r=length(p);
 vec3 c=vec3(0.);
 float a=0.;
 if(uCore.z>0.&&r<1.6){
  float t=uTime,e=clamp(.35+.65*uEnergy,0.,1.);
  float calm=1.-.6*uMuted;
  // The flow's clock: thinking hurries it, listening slows it.
  float tf=t*(1.+1.1*uThink-.35*uListen);
  // Corona: rays that flicker and stream out just past the body's edge.
  float ang=atan(p.y,p.x);
  float rays=snoise(vec3(cos(ang)*2.2,sin(ang)*2.2,t*(.5+.6*uSpeak)-r*1.4))*.5+.5;
  float out_=max(r-.96,0.);
  float halo=exp(-out_*(6.-2.4*e-2.2*uSpeak*e+5.*uListen))*smoothstep(1.6,1.05,r)*smoothstep(.8,1.,r);
  float corona=halo*(.18+.82*rays*rays)*(.3+.7*e)*(1.+.8*uSpeak)*calm;
  c+=mix(MIST,PINK,.6)*corona;
  a+=corona*.7;
  if(r<1.){
   // The sphere seen through the face, turned with the dots. The body is light, not
   // paint: the sky shows through it, so it never reads as a darker ball.
   float z=sqrt(1.-r*r);
   vec3 n=uTurn*vec3(p,z);
   // Listening pulls the field toward the centre, speaking pushes it out.
   vec3 q=n*(1.1+.25*uListen-.2*uSpeak*e);
   float w=snoise(q+vec3(0.,tf*.27,tf*.19));
   float r1=1.-abs(snoise(q*1.25+w*.8+vec3(tf*.42,-tf*.31,tf*.23)));
   float r2=1.-abs(snoise(q*2.8-w*.6+vec3(-tf*.63,tf*.47,0.)));
   float fil=pow(r1,12.)*.95+pow(r2,18.)*.55*(.45+e);
   // Thinking: one ring of charge sweeps round the body.
   vec3 axis=normalize(vec3(sin(t*.9),.45,cos(t*.9)));
   float ring=smoothstep(.12,0.,abs(dot(n,axis)))*uThink;
   // Listening ripples run inward, speaking ripples run outward.
   float rip=pow(.5+.5*sin(r*16.+t*4.),10.)*uListen*.5
            +pow(.5+.5*sin(r*12.-t*5.),10.)*uSpeak*e*.45;
   float core=pow(z,2.4);
   float hot=exp(-r*r*7.)*(.1+.2*e+.1*uSpeak+.15*uThink*(.5+.5*sin(t*2.2)));
   float rim=pow(1.-z,3.);
   float edge=smoothstep(1.,.975,r);
   float pulse=.85+.15*sin(t*1.7)+.35*e+.2*uLow;
   vec3 body=MIST*.07+SNOW*core*(.07+.1*e)+SNOW*hot;
   body+=mix(SNOW,MIST,.5-.4*z)*(fil*(.8+.55*e)*pulse+rip*.7);
   body+=PINK*rim*(.95+.35*uSpeak);
   body*=calm;
   body+=mix(PINK,SNOW,.35)*ring*.9;
   c+=body*edge;
   a+=(.06+core*.14+hot*.6+fil*.7+rim*.55+rip*.4+ring*.6)*edge*calm;
  }
 }
 // The glow is worked out only while one shows (the marks' forms), so the orb's body stays cheap.
 if(uGlow.w>0.){
  float g=length(vStage-uGlow.xy)/max(uGlow.z,1e-3);
  c+=uGlowColor*uGlow.w*(exp(-g*g*4.)*.6+exp(-g*1.6)*.25)*(1.-smoothstep(2.2,3.,g));
 }
 // The core sets below the page's last edge with the dots.
 float above=smoothstep(uHorizon+.02,uHorizon+.24,vStage.y);
 c*=above;
 a=clamp(max(a,max(c.r,max(c.g,c.b))),0.,1.)*above;
 float nz=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 c=clamp(c+(nz-.5)/255.*step(.01,a),0.,1.);
 gl_FragColor=vec4(min(c,vec3(a)),a);
}`;

// The dot counts the orb can draw. It starts on a step chosen from the device
// (its canvas, cores and memory), steps down after a second of slow frames and
// up after two seconds of frames on time, never past the density its canvas
// suits. Each step rebuilds the lattice, so the tessellation stays even.
const LADDER = [8000, 12000, 16000, 24000, 32000, 48000];
// The page's glass frosts what is behind it once an orb has shown that the device keeps time
// (the first check of its frames on time, in draw), and stops for good when checks find them
// slow. Until then it waits, unfrosted (theme.css): a blur of the moving light behind every pane
// is the largest cost after the dots, and a slow device would pay it from its first frame.
let frost: 'unknown' | 'kept' | 'off' = 'unknown';
const showFrost = (value: 'wait' | 'off' | undefined) => {
  const page = document.documentElement;
  if (page.dataset.frost === value) return;
  if (value) page.dataset.frost = value;
  else delete page.dataset.frost;
};
// A seeded generator, so every load builds the same body.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Body = {
  dots: Float32Array;
  streaks: Float32Array;
  count: number;
  /** Streaks drawn by the orb at rest (its tracers); by the marks' forms (tracers, the aim, dust); with Weak spot's sparks; with a third of the rest. */
  tracers: number;
  always: number;
  sparks: number;
  third: number;
};
// The surface's lattice and the two faint shells under it: radius and share of the lattice's dots.
const SHELLS = [
  [1, 0.8],
  [0.95, 0.12],
  [0.9, 0.08],
] as const;
// The tracers, aim and dust first (their streaks always draw), then the shells,
// each an even golden-angle lattice, jittered a little across its rows against
// moiré. Neighbours on the sphere (about 400 of them) share a strand, so they
// fly together. Written straight into the arrays the GPU takes, so a new step
// of the ladder costs a few milliseconds and leaves nothing to collect.
function build(total: number): Body {
  const random = seeded(7);
  const tracers = Math.round(total * 0.045),
    dust = Math.round(total * 0.035),
    aim = Math.round(total * 0.05);
  const lattice = total - tracers - dust - aim,
    sizes = SHELLS.map(([, share]) => Math.round(lattice * share));
  const special = aim + dust + tracers,
    count = special + sizes[0] + sizes[1] + sizes[2];
  const dots = new Float32Array(count * 8);
  let at = 0;
  const push = (u: number, phi: number, rho: number, kind: number, strand: number) => {
    for (let k = 0; k < 4; k++) dots[at + k] = random();
    dots[at + 4] = u;
    dots[at + 5] = phi;
    dots[at + 6] = rho;
    dots[at + 7] = kind + strand * 0.98;
    at += 8;
  };
  for (let i = 0; i < tracers; i++) push(random(), random(), 0.9 + 0.12 * random(), 1, random());
  for (let i = 0; i < aim; i++) push(random(), random(), 0.78, 3, random());
  for (let i = 0; i < dust; i++) push(random(), random(), 1.2, 2, random());
  SHELLS.forEach(([rho], shell) => {
    const n = sizes[shell],
      cells = Math.max(1, Math.round(Math.sqrt(n / 400))),
      strands = new Float32Array(cells * cells);
    for (let c = 0; c < strands.length; c++) strands[c] = random();
    for (let j = 0; j < n; j++) {
      const u = (j + 0.5) / n;
      const phi = (((j * 0.6180339887 + ((random() - 0.5) * 0.2) / Math.sqrt(n)) % 1) + 1) % 1;
      const cell = Math.min(cells - 1, Math.floor(u * cells)) * cells + Math.floor(phi * cells);
      push(u, phi, rho, 0, (strands[cell] + shell * 0.37) % 1);
    }
  });
  // Streaks: two vertices a dot (head, tail). The special dots, then the
  // lattice dots that become Weak spot's sparks, then a third of the others,
  // then the rest, so each share is spread over the body.
  const order = new Int32Array(count);
  let k = 0;
  for (let i = 0; i < special; i++) order[k++] = i;
  const spark = (i: number) => dots[i * 8 + 2] >= 0.25 && dots[i * 8 + 1] < 0.26;
  for (let i = special; i < count; i++) if (spark(i)) order[k++] = i;
  const sparks = k;
  for (const first of [true, false])
    for (let i = special, n = 0; i < count; i++)
      if (!spark(i) && (n++ % 3 === 0) === first) order[k++] = i;
  const streaks = new Float32Array(count * 18);
  for (let j = 0; j < count; j++) {
    const from = order[j] * 8,
      to = j * 18;
    for (let c = 0; c < 8; c++) streaks[to + c] = streaks[to + 9 + c] = dots[from + c];
    streaks[to + 17] = 1;
  }
  return {
    dots,
    streaks,
    count,
    tracers,
    always: special,
    sparks,
    third: sparks + Math.ceil((count - sparks) / 3),
  };
}
// Each state leans the colour cooler (negative) or warmer (positive).
const moods: Record<OrbState, number> = {
  idle: 0,
  listening: -0.85,
  thinking: 0.15,
  speaking: 0.8,
  muted: 0,
};
// The voice's breath leans the colour further: warmer as Tsuko speaks, cooler
// as it listens. The waves of articulation travel outward or inward at a base
// rate plus a share of the mid band (radians of wave phase per second).
const VOICE_WARMTH = 0.3,
  WAVE_TRAVEL = 2.4,
  WAVE_TRAVEL_MID = 5;
// The held line: its light per dot (shared out over the dots it gathers) and
// its breath, four per cent once every ten seconds.
const LINE_GAIN = 0.03,
  LINE_BREATH = 0.04,
  LINE_BREATH_RATE = 0.1;
// A jump in the story of more than one form (a link, the page returning to its top) is flown
// straight there on the orb's own clock, in seconds.
const FLIGHT_S = 1.1;
// The form shown follows the scroll on a critically damped spring (radians per second): any flight
// lasts at least about half a second however fast the flick, and a slow scroll still scrubs it.
const FOLLOW = 7;
const smooth = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const Q = (2 * Math.PI) / 600;
// The body behind the dots: its radius in orb radii. Opaque out to 62 % of it, it fades to nothing at
// its edge, just inside the surface's deepest dip (about 0.9), so the blue fills the sphere almost to
// its silhouette (a marble, not a dark middle) and never shows past the dots; out there the rim's
// dots are dense enough to carry the body on their own.
const CORE = 0.88;
// How far the orb's net of dots steps back on the orb itself (not the marks' forms), so it reads
// as a ball of energy rather than a dotted shell; the body then grows out to the surface.
const NET_STEP_BACK = 0.9;
const NET_GROW = 0.1;
// How far past the body its corona's box reaches (the shader's corona ends at 1.6 / 0.92).
const CORONA_REACH = 1.75;
// The sides of the fan the body alone is drawn with.
const FAN = 16;
// The marks' frame: the target spreads to 93 % of the canvas's half width (past it on a phone,
// where the outer dust may run off the sides) and at most 1.62 half heights on a wide one.
const discFrame = (aspect: number, out: Float32Array) => {
  out[0] = 0;
  out[1] = 0.04;
  out[2] = aspect < 1.2 ? 0.93 : Math.min(0.93 * aspect, 1.62) / 1.24;
  out[3] = TILT;
  return out;
};
// A point of a mark's form on the stage, as the shader places it: [x, y] into `out`.
const onStage = (
  frame: Float32Array,
  x: number,
  y: number,
  z: number,
  tilt: number,
  out: number[],
) => {
  const c = Math.cos(tilt),
    s = Math.sin(tilt),
    k = 5 / (5 - (s * y + c * z));
  out[0] = frame[0] + x * k * frame[2];
  out[1] = frame[1] + (c * y - s * z) * k * frame[2];
  return out;
};
// The no-WebGL fallback: a still of the orb in the same geometry, painted once
// into an image when it is needed. The whole lattice as the shader turns it, its
// current running from a pole behind the top edge to one at the bottom edge: white
// dots, a little cooler toward the bottom and whiter at the rim, a flush of hot pink
// on the breath's bands, with the far side dimmer and bluer through the face, over
// the deep sky-blue body. It is a bitmap, so the voice can scale it every frame
// without repainting the dots. Until the renderer is known only the body shows.
const bodyArt =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><radialGradient id='b' cx='50' cy='44.2' r='26.4' gradientUnits='userSpaceOnUse'><stop offset='0' stop-color='#0670a0'/><stop offset='0.62' stop-color='#045a85'/><stop offset='1' stop-color='#045a85' stop-opacity='0'/></radialGradient></defs><circle cx='50' cy='44.2' r='26.4' fill='url(#b)'/></svg>",
  );
let fallbackStill = '';
const fallbackArt = () => {
  if (fallbackStill) return fallbackStill;
  const size = 1024,
    unit = size / 100,
    image = document.createElement('canvas');
  image.width = image.height = size;
  // Painted once and read back as an image, so the canvas stays with the CPU.
  const paint = image.getContext('2d', { willReadFrequently: true });
  if (!paint) return bodyArt;
  const dot = (x: number, y: number, r: number) => {
    paint.beginPath();
    paint.arc(x * unit, y * unit, r * unit, 0, 2 * Math.PI);
    paint.fill();
  };
  // The body: the shader's tone (a deep sky blue, brighter toward the top), opaque to 62 % of its
  // radius and fading to nothing at its edge.
  const reach = 30 * CORE;
  const tone = paint.createLinearGradient(0, (44.2 - reach) * unit, 0, (44.2 + reach) * unit);
  tone.addColorStop(0, 'rgb(8, 128, 179)');
  tone.addColorStop(1, 'rgb(3, 74, 112)');
  paint.fillStyle = tone;
  dot(50, 44.2, reach);
  // The shader's soft light, up and to the left.
  const [hx, hy] = [50 - 0.32 * reach, 44.2 - 0.4 * reach];
  const light = paint.createRadialGradient(
    hx * unit,
    hy * unit,
    0,
    hx * unit,
    hy * unit,
    0.6 * reach * unit,
  );
  light.addColorStop(0, 'rgba(128, 214, 247, 0.3)');
  light.addColorStop(1, 'rgba(128, 214, 247, 0)');
  paint.fillStyle = light;
  dot(50, 44.2, reach);
  const edge = paint.createRadialGradient(
    50 * unit,
    44.2 * unit,
    0,
    50 * unit,
    44.2 * unit,
    reach * unit,
  );
  edge.addColorStop(0.62, '#000');
  edge.addColorStop(1, 'rgba(0, 0, 0, 0)');
  paint.globalCompositeOperation = 'destination-in';
  paint.fillStyle = edge;
  dot(50, 44.2, reach);
  const mix = (a: number[], b: number[], k: number) => a.map((x, i) => x + (b[i] - x) * k);
  const [cx, sx, cy, sy] = [Math.cos(-0.14), Math.sin(-0.14), Math.cos(-0.22), Math.sin(-0.22)];
  // The shader's lumps, as [weight, wave vector].
  const waves = [
    [0.05 * 0.5, 3.1, 1.4, -2],
    [0.05 * 0.42, -1.9, 3.4, 1.2],
    [0.05 * 0.36, 1.1, -1.8, 3.6],
  ];
  // The shader's two storms, which swirl the mesh into eddies and break up its rows.
  const storms: [number[], number][] = [
    [[0.55, -0.8, 0.26], 0.45],
    [[-0.76, -0.6, 0.2], -0.38],
  ];
  const swirl = (d: number[], [c, amount]: [number[], number]) => {
    const l = Math.hypot(c[0], c[1], c[2]),
      [ux, uy, uz] = c.map(v => v / l),
      along = ux * d[0] + uy * d[1] + uz * d[2],
      w = amount * Math.exp((along - 1) * 14),
      cw = Math.cos(w),
      sw = Math.sin(w);
    return [
      d[0] * cw + (uy * d[2] - uz * d[1]) * sw + ux * along * (1 - cw),
      d[1] * cw + (uz * d[0] - ux * d[2]) * sw + uy * along * (1 - cw),
      d[2] * cw + (ux * d[1] - uy * d[0]) * sw + uz * along * (1 - cw),
    ];
  };
  const random = seeded(11);
  // The dots are laid over the body, as the shader's are. The far side first.
  paint.globalCompositeOperation = 'source-over';
  for (const front of [false, true])
    for (let i = 0, count = 11000; i < count; i++) {
      const u = (i + 0.5) / count,
        h = 1 - 2 * u,
        s = Math.sqrt(1 - h * h),
        phi =
          2 * Math.PI * ((i * 0.6180339887 + (random() - 0.5) * 0.002) % 1) +
          1.5 * (1 - h) +
          0.45 * Math.sin(2.6 * h);
      const [x, y, z] = storms.reduce(swirl, [s * Math.cos(phi), h, -s * Math.sin(phi)]);
      const n = [
        cy * x + sy * sx * y + sy * cx * z,
        cx * y - sx * z,
        -sy * x + cy * sx * y + cy * cx * z,
      ];
      if (n[2] >= 0 !== front) continue;
      // The lumps, and the lobes round the line of sight.
      const around = Math.atan2(n[1], n[0]),
        r = waves.reduce(
          (sum, [a, ...k]) => sum + a * Math.sin(k[0] * n[0] + k[1] * n[1] + k[2] * n[2]),
          1 +
            (0.018 * Math.sin(5 * around) +
              0.014 * Math.sin(7 * around) +
              0.008 * Math.sin(11 * around)) *
              (1 - n[2] * n[2]),
        );
      const k = 5 / (5 - n[2] * r);
      const rim = 1 - Math.abs(n[2]),
        far = 1 - smooth(-0.3, 0.25, n[2]),
        breath = Math.max(0, Math.sin(2 * Math.PI * 3 * u - 0.7));
      let colour = mix(
        mix([0.62, 0.86, 0.97], [0.86, 0.96, 1], smooth(-0.9, 0.2, n[1])),
        [0.99, 1, 1],
        smooth(0.3, 0.9, rim) * 0.7 + 0.3 * smooth(0.2, 0.9, n[1]),
      );
      colour = mix(colour, [0.2, 0.6, 0.82], 0.55 * far);
      colour = mix(colour, [0.85, 0.22, 0.58], 0.5 * breath ** 3 * (1 - far));
      paint.globalAlpha = Math.min(1, 0.7 * (0.85 + 1.1 * rim ** 3) * (1 - 0.62 * far));
      paint.fillStyle = `rgb(${colour.map(c => Math.round(255 * c)).join()})`;
      dot(50 + 30 * r * k * n[0], 44.2 - 30 * r * k * n[1], 0.17);
    }
  fallbackStill = image.toDataURL('image/png');
  return fallbackStill;
};

/** A first-party procedural orb, animated locally. No audio capture, no remote texture. */
export function Orb({
  state = 'idle',
  level,
  onActivate,
  accent = 0,
  accentTone = 'sharp',
  bands,
  ignite = 0,
  closing = false,
  story = false,
}: {
  state?: OrbState;
  /** The overall voice level, 0 to 1: the mean of the SDK's normalised frequency bytes over 100 Hz-8 kHz. */
  level?: () => number;
  onActivate?: () => void;
  accent?: number;
  accentTone?: 'sharp' | 'mark';
  /** The voice in three bands, [100-300 Hz, 300 Hz-2 kHz, 2-8 kHz], in the same unit as `level`. Derived from `level` when absent or undefined. */
  bands?: () => ArrayLike<number> | undefined;
  /** Each increase plays one ignition, the moment a call connects. */
  ignite?: number;
  /** Gathers the orb into one horizontal line of light over EXHALE_MS, and holds it there. */
  closing?: boolean;
  /** Takes the home page's scroll story (story.ts) as its forms, on a wider canvas, and lets the pointer stir it. */
  story?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ state, level, bands, ignite, closing, story });
  latest.current = { state, level, bands, ignite, closing, story };
  const pointer = useRef({ x: 0, y: 0 });
  const [rendered, setRendered] = useState(false);
  // Whether the fallback has to stand in (no WebGL, or the context was lost).
  const [standIn, setStandIn] = useState(false);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const gl = surface.getContext('webgl', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: 'low-power',
    });
    if (!gl) {
      setStandIn(true);
      return;
    }
    measureDisplay();
    // A program is built in two halves: the compile and link are handed to the
    // GPU at once, and the result is asked for only when the program is needed,
    // so a program made ahead of time never stalls a frame while it compiles.
    type Pending = { program: WebGLProgram; vertex: WebGLShader; pixel: WebGLShader; at: number };
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const begin = (vs: string, fs: string): Pending => {
      const vertex = gl.createShader(gl.VERTEX_SHADER)!,
        pixel = gl.createShader(gl.FRAGMENT_SHADER)!,
        program = gl.createProgram()!;
      gl.shaderSource(vertex, vs);
      gl.compileShader(vertex);
      gl.shaderSource(pixel, fs);
      gl.compileShader(pixel);
      gl.attachShader(program, vertex);
      gl.attachShader(program, pixel);
      gl.linkProgram(program);
      // Sent to the GPU at once, so it builds while the page carries on.
      gl.flush();
      return { program, vertex, pixel, at: performance.now() };
    };
    // Whether the GPU has finished a program. Without the extension there is no
    // asking: the GPU builds it on its own while the page carries on, and once
    // about three times as long has passed as this device took to build the
    // orb's own programs (measured below; a flight's pair holds two forms each),
    // asking for the result no longer waits for it.
    let buildTime = 100;
    const done = ({ program, at }: Pending) =>
      parallel
        ? gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) !== false
        : performance.now() - at > Math.max(250, 3 * buildTime);
    const finish = ({ program, vertex, pixel }: Pending) => {
      const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
      gl.deleteShader(vertex);
      gl.deleteShader(pixel);
      if (linked) return program;
      gl.deleteProgram(program);
      return null;
    };
    const link = (vs: string, fs: string) => finish(begin(vs, fs));
    // A dots program for one form or one flight, for the dots or their streaks.
    type Dots = {
      program: WebGLProgram;
      at: Map<string, WebGLUniformLocation | null>;
      aSeed: number;
      aLat: number;
      aEnd: number;
    };
    const makeDots = (from: number, to: number, line: boolean, pending?: Pending): Dots | null => {
      const program = pending ? finish(pending) : link(dotVertex(from, to, line), dotFragment);
      return (
        program && {
          program,
          at: new Map(),
          aSeed: gl.getAttribLocation(program, 'aSeed'),
          aLat: gl.getAttribLocation(program, 'aLat'),
          aEnd: gl.getAttribLocation(program, 'aEnd'),
        }
      );
    };
    // Everything the context owns, made again if the context is lost and
    // restored. The orb's own programs are made at once; the story's forms and
    // flights ahead of it (below), or when the story first reaches them.
    const create = () => {
      const core = link(coreVertex, coreFragment),
        orb = makeDots(0, 0, false),
        orbStreaks = makeDots(0, 0, true);
      if (!core || !orb || !orbStreaks) {
        for (const program of [core, orb?.program, orbStreaks?.program])
          if (program) gl.deleteProgram(program);
        return null;
      }
      const quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      // A square (for the body with a glow beside it) and, after it, a sixteen-sided fan round
      // the unit circle (for the body alone): the fan covers a fifth fewer pixels.
      const shape = [-1, -1, 1, -1, -1, 1, 1, 1, 0, 0];
      for (let i = 0, out = 1 / Math.cos(Math.PI / FAN); i <= FAN; i++)
        shape.push(
          out * Math.cos((2 * Math.PI * i) / FAN),
          out * Math.sin((2 * Math.PI * i) / FAN),
        );
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape), gl.STATIC_DRAW);
      return {
        core,
        coreU: {
          box: gl.getUniformLocation(core, 'uBox'),
          frame: gl.getUniformLocation(core, 'uFrame'),
          core: gl.getUniformLocation(core, 'uCore'),
          glow: gl.getUniformLocation(core, 'uGlow'),
          glowColor: gl.getUniformLocation(core, 'uGlowColor'),
          horizon: gl.getUniformLocation(core, 'uHorizon'),
          time: gl.getUniformLocation(core, 'uTime'),
          listen: gl.getUniformLocation(core, 'uListen'),
          think: gl.getUniformLocation(core, 'uThink'),
          speak: gl.getUniformLocation(core, 'uSpeak'),
          energy: gl.getUniformLocation(core, 'uEnergy'),
          low: gl.getUniformLocation(core, 'uLow'),
          muted: gl.getUniformLocation(core, 'uMuted'),
          turn: gl.getUniformLocation(core, 'uTurn'),
        },
        aCore: gl.getAttribLocation(core, 'aPosition'),
        programs: new Map<string, Dots | null>([
          ['000', orb],
          ['001', orbStreaks],
        ]),
        pending: new Map<string, Pending>(),
        quad,
        points: gl.createBuffer(),
        streaks: gl.createBuffer(),
        uploaded: 0,
      };
    };
    const building = performance.now();
    let res = create();
    buildTime = performance.now() - building;
    if (!res) {
      setStandIn(true);
      return;
    }
    // On the bright ground the dots are laid over what is behind them (premultiplied, source over):
    // added or screened light would wash out to white on the blue.
    const blend = () => {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    };
    // Points and streaks read the same seeds from their own buffers.
    const bind = (program: Dots, line: boolean) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, line ? res!.streaks : res!.points);
      const stride = line ? 36 : 32;
      gl.enableVertexAttribArray(program.aSeed);
      gl.enableVertexAttribArray(program.aLat);
      gl.vertexAttribPointer(program.aSeed, 4, gl.FLOAT, false, stride, 0);
      gl.vertexAttribPointer(program.aLat, 4, gl.FLOAT, false, stride, 16);
      if (line) {
        gl.enableVertexAttribArray(program.aEnd);
        gl.vertexAttribPointer(program.aEnd, 1, gl.FLOAT, false, stride, 32);
      }
    };
    const unbind = (program: Dots, line: boolean) => {
      gl.disableVertexAttribArray(program.aSeed);
      gl.disableVertexAttribArray(program.aLat);
      if (line) gl.disableVertexAttribArray(program.aEnd);
    };
    // A newly built program draws one empty point (or line) into one pixel, with
    // no light, so the GPU sets up its pipeline now rather than in the middle of
    // a flight. Only while the loop is drawing, so the next frame repaints the
    // canvas before it is shown.
    const warm = (program: Dots | null, line: boolean) => {
      if (!program || !res || !frame || lost || reduced.matches) return;
      gl.useProgram(program.program);
      gl.uniform1f(gl.getUniformLocation(program.program, 'uEmit'), 0);
      bind(program, line);
      blend();
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 1, 1);
      gl.drawArrays(line ? gl.LINES : gl.POINTS, 0, line ? 2 : 1);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      unbind(program, line);
    };
    // A program that fails to build falls back to the orb's, so the dots still draw.
    const dots = (from: number, to: number, line: boolean) => {
      if (!res) return null;
      const key = `${from}${to}${+line}`;
      if (!res.programs.has(key)) {
        res.programs.set(key, makeDots(from, to, line, res.pending.get(key)));
        res.pending.delete(key);
      }
      return res.programs.get(key) ?? res.programs.get(`00${+line}`)!;
    };
    // A program ready to draw now, or null while the GPU is still building it: it
    // is then asked for in the background, so a moving frame never waits on a build.
    const ready = (from: number, to: number, line: boolean) => {
      if (!res) return null;
      const key = `${from}${to}${+line}`;
      if (res.programs.has(key)) return dots(from, to, line);
      const pending = res.pending.get(key);
      if (!pending) res.pending.set(key, begin(dotVertex(from, to, line), dotFragment));
      else if (done(pending)) return dots(from, to, line);
      if (!idle) idle = later(prepare, 60);
      return null;
    };
    // The story's programs, made ahead of it a pair at a time, a quarter of a
    // second apart: the opening's flight and its field 1.2 s after the orb has
    // arrived, the rest from the visitor's first move (pointer, finger or scroll).
    // The pairs follow the story's sequence (story.forms), and are worked out
    // again if it changes.
    let ahead: number[][] = [],
      planned: number[] | null = null,
      arrived = 0;
    const OPENING_PAIRS = 2;
    const plan = () => {
      planned = scroll.forms;
      ahead = [];
      const seen = new Set(['00']);
      for (let i = 0; i + 1 < planned.length; i++)
        for (const [a, b] of [
          [planned[i], planned[i + 1]],
          [planned[i + 1], planned[i + 1]],
        ])
          if (!seen.has(`${a}${b}`)) {
            seen.add(`${a}${b}`);
            ahead.push([a, b]);
          }
      aheadAt = 0;
    };
    let aheadAt = 0,
      idle = 0,
      // Whether the visitor has moved the pointer, touched or scrolled yet.
      engaged = false;
    const later = (callback: () => void, ms: number) => window.setTimeout(callback, ms);
    const prepare = () => {
      idle = 0;
      if (!res) return;
      // Collecting a program can hold the page for a moment where the GPU builds it
      // only when asked, so nothing is built ahead while a dialog has the visitor's
      // attention (signing in, say); the story waits behind it anyway.
      if (document.querySelector('dialog[open]')) {
        idle = later(prepare, 1000);
        return;
      }
      for (const [key, pending] of res.pending)
        if (done(pending)) warm(dots(+key[0], +key[1], key[2] === '1'), key[2] === '1');
      const next =
        !res.pending.size && aheadAt < ahead.length && (engaged || aheadAt < OPENING_PAIRS)
          ? ahead[aheadAt++]
          : null;
      if (next)
        for (const line of [false, true]) {
          const key = `${next[0]}${next[1]}${+line}`;
          if (!res.programs.has(key) && !res.pending.has(key))
            res.pending.set(key, begin(dotVertex(next[0], next[1], line), dotFragment));
        }
      if (res.pending.size) idle = later(prepare, 250);
    };
    const root = surface.closest<HTMLElement>('.living-orb');
    // State blends ride critically damped springs: they start gently, never
    // overshoot, and settle in about two thirds of a second.
    type Spring = { x: number; v: number };
    const spring = (x: number): Spring => ({ x, v: 0 });
    const follow = (s: Spring, target: number, dt: number, omega: number) => {
      for (let i = 0, n = Math.max(1, Math.ceil(dt * 120)); i < n; i++) {
        const h = dt / n;
        s.v += (omega * omega * (target - s.x) - 2 * omega * s.v) * h;
        s.x += s.v * h;
      }
      return s.x;
    };
    const listen = spring(0),
      think = spring(0),
      speak = spring(0),
      muted = spring(0),
      warmth = spring(0),
      // The flow runs down its current (1) or, while Tsuko listens, back up it (-1).
      direction = spring(1);
    let shownEnergy = -1,
      shownIntro = -1,
      intro = 0;
    // Three clocks: plain time (wrapped at 600 s, the shader's period), the
    // flow's phase (the voice quickens it; wrapped at 1000, its period) and the
    // articulation waves' phase.
    let wall = 0,
      phase = 0,
      phaseRate = 0,
      base = 0.45,
      voiceSpeed = 0;
    let tiltX = 0,
      tiltY = 0,
      tiltVX = 0,
      tiltVY = 0;
    // The voice in three bands; the breath's swell follows the low band on a
    // slower spring, so it rises and settles instead of jumping with syllables.
    const band = [0, 0, 0],
      swell = spring(0);
    let wave = 0;
    // Ignition: how many have played, the time since the last one, and the kick.
    let ignited = 0,
      igniteAge: number = IGNITE.length;
    const kick = spring(0);
    // The exhale's progress, 0 to 1, and the rate it is moving at.
    const exhale = spring(0);
    // The form shown: a flight from one form to another, how far along it is,
    // and the two forms' places along the story's sequence. `along` is the place
    // along the sequence, following the scroll on a spring; a jump is flown on
    // the orb's own clock. `travel` follows the story's own place (story.at) the
    // same way, for how far each form is through its hold.
    const shown = { from: 0, to: 0, mix: 0, rate: 0, fromAt: 0, toAt: 0 };
    const along = spring(0),
      travel = spring(0);
    let jump: { from: number; to: number; age: number; back: boolean } | null = null;
    // The wake: the hand now and a moment behind it (place, velocity), in stage units.
    const wake = {
      a: new Float32Array(4),
      b: new Float32Array(4),
      has: false,
      fresh: false,
      x: 0,
      y: 0,
    };
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0,
      last = 0,
      amount = 0,
      visible = true,
      lost = false;
    // Lean flights draw only the resting streaks: the first thing given up when dots fly late.
    let lean = false,
      quality = 1,
      cadenceTotal = 0,
      cadenceFrames = 0,
      slowChecks = 0,
      settling = 0,
      cssWidth = 0,
      cssHeight = 0;
    // The latest frame intervals, for the resolution's check.
    const cadence = new Float32Array(20);
    // The count ladder: where it starts (from the device alone), how far its
    // canvas lets it climb, the step that proved too much (never tried again) and the
    // recent frame intervals it judges by.
    let tier = -1,
      ceiling = 1,
      fellFrom = LADDER.length,
      built = -1;
    const pace = { intervals: [] as number[], since: 0, check: 0, rose: false };
    let body: Body | null = null;
    const upload = () => {
      if (!res || !body) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, res.points);
      gl.bufferData(gl.ARRAY_BUFFER, body.dots, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, res.streaks);
      gl.bufferData(gl.ARRAY_BUFFER, body.streaks, gl.STATIC_DRAW);
      res.uploaded = body.count;
    };
    const settle = (next: number) => {
      tier = next;
      pace.since = 0;
      if (next !== built || !body) body = build(LADDER[(built = next)]);
      upload();
    };
    // Where the orb's square sits in the canvas, in CSS pixels: its centre and side, beside the
    // canvas's own size. The call room's canvas is the square; on the home page the canvas covers
    // the view and the page says where the square sits (story.focus), and until the page has
    // measured it the square is centred, as large as the view allows.
    const spot = { x: 0, y: 0, side: 1, width: 1, height: 1 };
    const place = (onStory: boolean) => {
      const width = cssWidth || surface.width,
        height = cssHeight || surface.height;
      const [x, y, side] = scroll.focus;
      spot.width = width;
      spot.height = height;
      spot.side = onStory ? (side > 0 ? side : Math.min(width, height * 0.82)) : height;
      spot.x = onStory && side > 0 ? x : width / 2;
      spot.y = onStory && side > 0 ? y : height / 2;
      return spot;
    };
    // The canvas's CSS size comes from the resize observer, so no frame reads layout.
    const fitSurface = () => {
      // Layout can report a zero-sized canvas for one frame while the fallback
      // swaps for the renderer. A zero buffer would leave the orb invisible.
      const width = cssWidth,
        height = cssHeight;
      if (!width || !height) return;
      // Up to three device pixels per CSS pixel, at most 2600 high and 4.2 million in all: the
      // dots cost their own area, not the canvas's, so a full-density canvas keeps them crisp, a
      // phone's whole view at three device pixels included.
      const density = Math.min(devicePixelRatio || 1, 3);
      const cap = Math.min(
        1,
        2600 / (height * density),
        Math.sqrt(4.2e6 / (width * height)) / density,
      );
      const nativeWidth = width * density * cap,
        nativeHeight = height * density * cap;
      // Slow frames lower it, last of all (see draw), never under 280 px on its shorter side.
      const k = Math.min(1, Math.max(quality, 280 / Math.min(nativeWidth, nativeHeight)));
      const w = Math.round(nativeWidth * k),
        h = Math.round(nativeHeight * k);
      if (surface.width !== w || surface.height !== h) {
        surface.width = w;
        surface.height = h;
      }
      // The first fit chooses the starting step: 16,000 dots on a square up to 480 CSS px,
      // 24,000 above. How large the square is on the screen sets how far the ladder may climb:
      // 48000 x (side / 640)^2 dots, or 48000 x (device pixels across / 1080)^2 on a sharp screen,
      // whichever is more (48,000 on a desktop or a phone at three device pixels, 24,000 on a phone
      // at two), so the mesh stays as fine on a phone as on a desktop. A device with four cores
      // or fewer, or 4 GB of memory or less, starts and stops a step lower.
      if (tier < 0) {
        const side = place(latest.current.story).side;
        const nav = navigator as Navigator & { deviceMemory?: number };
        const modest =
          (navigator.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory ?? 8) <= 4 ? 1 : 0;
        const most = 48000 * Math.max((side / 640) ** 2, ((side * density) / 1080) ** 2);
        ceiling = 1;
        while (ceiling + 1 < LADDER.length && LADDER[ceiling + 1] <= most) ceiling++;
        ceiling = Math.max(1, ceiling - modest);
        settle(Math.min(ceiling, Math.max(0, (side <= 480 ? 2 : 3) - modest)));
      }
    };
    const pass = (width: number, height: number) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
    };
    // The median frame interval of the last `seconds`.
    const recent = (seconds: number) => {
      const picked: number[] = [];
      for (let i = pace.intervals.length - 1, sum = 0; i >= 0 && sum < seconds * 1000; i--) {
        picked.push(pace.intervals[i]);
        sum += pace.intervals[i];
      }
      picked.sort((a, b) => a - b);
      return picked[picked.length >> 1] ?? 0;
    };
    // Steps the ladder by the frame intervals of the last second or two, against
    // the display's own interval: a display held to 30 Hz is not a slow device.
    const judge = (elapsed: number, real: number, flying: boolean, arriving: boolean) => {
      pace.intervals.push(elapsed);
      if (pace.intervals.length > 150) pace.intervals.shift();
      pace.since += real;
      pace.check += real;
      if (pace.check < 0.25 || pace.since < 0.75) return;
      pace.check = 0;
      // Until the display is measured, the quickest frames of late stand in for it (16.7 ms at 60
      // Hz, 8.3 at 120), where frames that are all slow are taken as slow, not a slow display.
      let quickest = Infinity;
      for (let i = Math.max(0, pace.intervals.length - 60); i < pace.intervals.length; i++)
        quickest = Math.min(quickest, pace.intervals[i]);
      const refresh = display.measured ? display.interval : Math.min(17.5, Math.max(4, quickest));
      const second = recent(1);
      if (
        tier > 0 &&
        pace.since >= 1 &&
        (second > refresh * 1.35 || (pace.rose && pace.since < 2.5 && second > refresh * 1.3))
      ) {
        // Late while the dots fly: the flights give up their extra streaks first,
        // for good, before the ladder gives up a step.
        if (flying && !lean && !(pace.rose && pace.since < 2.5)) {
          lean = true;
          pace.since = 0;
          return;
        }
        // A step that proved too much is never tried again; a passing stall
        // (a page loading, a tab coming back) does not rule a step out.
        if (pace.rose && pace.since < 2.5) fellFrom = tier;
        pace.rose = false;
        settle(tier - 1);
      } else if (
        tier < ceiling &&
        tier + 1 < fellFrom &&
        recent(Math.min(2, pace.since)) <= refresh * 1.15 &&
        // A new lattice is a new weave of dots: change it only while the dots
        // fly, or while they first arrive (when frames have kept time for a moment).
        ((flying && pace.since > 2) || arriving)
      ) {
        pace.rose = true;
        settle(tier + 1);
      }
    };
    // `?hud` shows how the orb keeps time on this device, in a corner: the dots it
    // draws and its step on the ladder, the last second's median frame against the
    // display's own interval, and whether flights draw every streak (full) or only
    // the resting ones (lean). Written twice a second.
    const hud = /[?&]hud(?=[=&]|$)/.test(location.search) ? document.createElement('output') : null;
    let hudAt = 0;
    if (hud) {
      hud.className = 'orb-hud';
      document.body.append(hud);
    }
    // Everything the dots' programs are given each frame, in one table filled in
    // place, so a frame allocates next to nothing.
    const frameDisc = new Float32Array(4),
      frameMap = new Float32Array([0, 0, 1, 1]),
      turn = new Float32Array(9),
      stormA = new Float32Array(3),
      stormB = new Float32Array(3),
      close = new Float32Array(4),
      tilt = new Float32Array(2),
      size = new Float32Array(2),
      hold = new Float32Array(2),
      marked = new Float32Array(4);
    const values: Record<string, number | Float32Array> = {
      uTime: 0,
      uPhase: 0,
      uPhaseRate: 0,
      uMix: 0,
      uMixRate: 0,
      uExposure: 0,
      uPx: 1,
      uAspect: 1,
      uFast: 0,
      uCap: 24,
      uHorizon: -9,
      uWave: 0,
      uLow: 0,
      uMid: 0,
      uHigh: 0,
      uEnergy: 0,
      uListen: 0,
      uSpeak: 0,
      uThink: 0,
      uMuted: 0,
      uWarmth: 0,
      uIntro: 0,
      uScale: 1,
      uBurst: 0,
      uLineGain: 0,
      uEmit: 1,
      uWakeOn: 0,
      uNet: 0,
      uClose: close,
      uDisc: frameDisc,
      uFrame: frameMap,
      uWakeA: wake.a,
      uWakeB: wake.b,
      uLit: marked,
      uTurn: turn,
      uStormA: stormA,
      uStormB: stormB,
      uTilt: tilt,
      uRes: size,
      uHold: hold,
    };
    const names = Object.keys(values);
    const use = (program: Dots) => {
      gl.useProgram(program.program);
      for (const name of names) {
        let at = program.at.get(name);
        if (at === undefined)
          program.at.set(name, (at = gl.getUniformLocation(program.program, name)));
        const value = values[name];
        if (typeof value === 'number') gl.uniform1f(at, value);
        else if (value.length === 9) gl.uniformMatrix3fv(at, false, value);
        else if (value.length === 4) gl.uniform4fv(at, value);
        else if (value.length === 3) gl.uniform3fv(at, value);
        else gl.uniform2fv(at, value);
      }
    };
    const glowAt = [0, 0],
      hotAt = [0, 0],
      endAt = [0, 0];
    // A unit vector, written into `v`.
    const vector = (v: Float32Array, x: number, y: number, z: number) => {
      const length = Math.hypot(x, y, z);
      v[0] = x / length;
      v[1] = y / length;
      v[2] = z / length;
    };
    // The form at a place along the story's sequence.
    const formOf = (at: number) => {
      const forms = scroll.forms;
      return forms[Math.max(0, Math.min(forms.length - 1, at))] ?? 0;
    };
    const draw = (now: number) => {
      if (document.hidden || !visible || lost || !res || !body) {
        frame = 0;
        return;
      }
      const elapsed = Math.max(0, now - last);
      const dt = Math.min(elapsed / 1000, 0.08);
      // Envelopes and state blends follow real elapsed time, so a slow frame
      // cadence never stretches the voice response. Only the clock is clamped.
      const real = Math.min(elapsed / 1000, 1);
      last = now;
      const current = latest.current,
        still = reduced.matches;
      // A still orb takes no measure of its frames, so the glass need not wait for one.
      if (still && frost === 'unknown') showFrost(undefined);
      // When rendering falls behind the display, the dots and the flights' streaks are given up
      // first (judge, below); the canvas's resolution is the last thing to go, so the orb stays
      // crisp. The page's glass frosts what is behind it from the first check that finds frames
      // on time (see frost). Once the dots are at their lowest step, or frames have run slow
      // through four checks in a row, it stops for good (it keeps its body, edge and shadow: a
      // blur of the moving light behind every pane is the next largest cost on a slow device),
      // and only after that does the canvas drop a fifth at a time; a sharp screen keeps at least
      // three quarters of its density. Each check takes the median of 20 frames, or of the
      // frames of a second on a device too slow for that, so a passing hitch is not taken for a
      // slow device and a very slow one still adapts.
      if (!still && elapsed > 0 && elapsed < 1000) {
        cadence[cadenceFrames++] = elapsed;
        cadenceTotal += elapsed;
        if (cadenceFrames >= 20 || (cadenceFrames >= 5 && cadenceTotal >= 1000)) {
          const sorted = cadence.subarray(0, cadenceFrames).sort();
          const slow = sorted[cadenceFrames >> 1] > Math.max(22, display.interval * 1.25),
            floor = (devicePixelRatio || 1) >= 2 ? 0.75 : 0.5;
          slowChecks = slow ? slowChecks + 1 : 0;
          // Frames on time: the glass may frost.
          if (!slow && frost === 'unknown') {
            frost = 'kept';
            showFrost(undefined);
          }
          // After each change the next check only watches, so a change has a moment to tell.
          if (settling > 0) settling--;
          else if (slow && (tier <= 0 || slowChecks >= 4)) {
            if (frost !== 'off') {
              frost = 'off';
              showFrost('off');
            } else if (quality > floor) {
              quality = Math.max(floor, quality * 0.8);
              fitSurface();
            }
            slowChecks = 0;
            settling = 1;
          }
          cadenceTotal = 0;
          cadenceFrames = 0;
        }
      }
      let value = 0,
        split: ArrayLike<number> | undefined;
      try {
        value = Math.max(0, Math.min(1, current.level?.() ?? 0));
        split = current.bands?.();
      } catch {
        /* Audio can close between frames. */
      }
      amount = audioEnvelope(amount, value, real);
      for (let i = 0; i < 3; i++) {
        const sample = split && split.length >= 3 ? Number(split[i]) : value * BANDS[i].share;
        band[i] = bandEnvelope(band[i], Math.max(0, Math.min(1, sample)), real, BANDS[i]);
      }
      const state = current.state,
        step = Math.min(real, 0.25);
      follow(swell, band[0], step, 6);
      // Ignition: a new count starts one; its surge, kick and burst play out on their own.
      igniteAge = Math.min(IGNITE.length, igniteAge + real);
      if (current.ignite !== ignited) {
        if (current.ignite > ignited && !still) {
          igniteAge = 0;
          kick.v += IGNITE.kickVelocity;
        }
        ignited = current.ignite;
      }
      const surgeAt = igniteAge / IGNITE.surgePeak,
        flare = igniteAge < IGNITE.length ? IGNITE.surge * surgeAt * Math.exp(1 - surgeAt) : 0;
      const tail = Math.exp(-IGNITE.length / IGNITE.burstDecay),
        burst = Math.max(0, Math.exp(-igniteAge / IGNITE.burstDecay) - tail) / (1 - tail);
      for (let i = 0, n = Math.max(1, Math.ceil(step * 240)); i < n && !still; i++) {
        const h = step / n;
        kick.v +=
          (-IGNITE.kickOmega * IGNITE.kickOmega * kick.x -
            2 * IGNITE.kickDamping * IGNITE.kickOmega * kick.v) *
          h;
        kick.x += kick.v * h;
      }
      // The exhale runs at a fixed rate, so the line lands exactly EXHALE_MS
      // after closing begins. A reversal part way eases round instead of
      // snapping back. Reduced motion jumps straight to either end.
      const closing = current.closing ? 1 : 0,
        rate = (closing ? 1 : -1) / (EXHALE_MS / 1000);
      if (still) {
        exhale.x = closing;
        exhale.v = 0;
      } else if (exhale.x === closing) exhale.v = 0;
      else if (exhale.x <= 0 || exhale.x >= 1 || exhale.v === 0) exhale.v = rate;
      else exhale.v += (rate - exhale.v) * (1 - Math.exp(-real / 0.12));
      exhale.x = Math.max(0, Math.min(1, exhale.x + exhale.v * (still ? 0 : real)));
      const gone = smooth(0, 0.4, exhale.x),
        flat = smooth(0, 1, exhale.x),
        wide = smooth(0.1, 0.9, exhale.x),
        gather = smooth(0.4, 1, exhale.x);
      // Everything slows as the orb exhales; the line holds nearly still.
      const calm = 1 - 0.85 * flat;
      const tempo =
        state === 'speaking'
          ? 0.6
          : state === 'thinking'
            ? 1.1
            : state === 'listening'
              ? 0.55
              : state === 'muted'
                ? 0.1
                : 0.45;
      base += (tempo - base) * (1 - Math.exp(-real / 0.45));
      const surge = (1 - Math.pow(1 - band[1], 2)) * 1.4;
      voiceSpeed +=
        (surge - voiceSpeed) * (1 - Math.exp(-real / (surge > voiceSpeed ? 0.05 : 0.7)));
      follow(listen, state === 'listening' ? 1 : 0, step, 7);
      follow(think, state === 'thinking' ? 1 : 0, step, 7);
      follow(speak, state === 'speaking' ? 1 : 0, step, 7);
      follow(muted, state === 'muted' ? 1 : 0, step, 7);
      follow(direction, state === 'listening' ? -1 : 1, step, 3);
      follow(warmth, (moods[state] ?? 0) + VOICE_WARMTH * swell.x * (speak.x - listen.x), step, 7);
      // A scroll quickens the flow a little, as if the page stirred it.
      const stirred = current.story ? Math.min(1, Math.abs(scroll.velocity) / 2) : 0;
      if (!still) {
        wall = (wall + dt) % 600;
        phaseRate = (base + voiceSpeed + 0.8 * stirred) * 2.2 * direction.x * calm;
        phase = (((phase + dt * phaseRate) % 1000) + 1000) % 1000;
        intro = Math.min(1, intro + real / 1.7);
        // Waves of articulation run outward, or inward while listening.
        wave =
          (wave + dt * (WAVE_TRAVEL + WAVE_TRAVEL_MID * band[1]) * (1 - 2 * listen.x) * calm) %
          (2 * Math.PI);
      } else {
        // One still frame: a moment chosen once, the same every time.
        wall = 7.3;
        phase = 7.3;
        phaseRate = 0;
        intro = 1;
      }
      // The form: the story's place along its sequence, followed on a spring
      // while it scrolls and settled on the nearest whole form once the page
      // rests, so a light swipe never leaves the dots half way. A jump of more
      // than a form is flown on the orb's own clock. Reduced motion shows each
      // form still.
      const last_ = scroll.forms.length - 1;
      const target = current.story ? Math.max(0, Math.min(last_, scroll.morph || 0)) : 0;
      const wasFrom = shown.from,
        wasTo = shown.to,
        wasMix = shown.mix;
      if (still) {
        jump = null;
        along.x = Math.round(target);
        along.v = 0;
      } else if (Math.abs(target - along.x) > 1.5) {
        const goal = formOf(Math.round(target)),
          at = shown.mix < 0.5 ? shown.from : shown.to;
        // A jump back to where a flight began turns that flight round.
        if (jump && (goal === jump.from || goal === jump.to)) jump.back = goal === jump.from;
        else jump = at === goal ? null : { from: at, to: goal, age: 0, back: false };
        along.x = Math.round(target);
        along.v = 0;
      } else follow(along, scroll.velocity === 0 ? Math.round(target) : target, step, FOLLOW);
      if (jump) jump.age += jump.back ? -dt : dt;
      if (jump && jump.age > 0 && jump.age < FLIGHT_S) {
        shown.from = jump.from;
        shown.to = jump.to;
        shown.mix = smooth(0, 1, jump.age / FLIGHT_S);
        shown.toAt = Math.round(target);
      } else {
        jump = null;
        const at = Math.max(0, Math.min(last_, along.x)),
          i = Math.min(Math.max(0, last_ - 1), Math.floor(at));
        shown.from = formOf(i);
        shown.to = formOf(i + 1);
        shown.fromAt = i;
        shown.toAt = i + 1;
        shown.mix = Math.max(0, Math.min(1, at - i));
        if (shown.mix > 0.9999) {
          shown.from = shown.to;
          shown.fromAt = i + 1;
          shown.mix = 0;
        } else if (shown.mix < 0.0001) {
          shown.to = shown.from;
          shown.toAt = i;
          shown.mix = 0;
        }
      }
      // How far each form drawn is through its hold, so its camera keeps moving with
      // the scroll while it holds (half way, still, with reduced motion); a jump keeps
      // the form it leaves where it was. The close draws a ring round the orb for each
      // mark in turn as the page scrolls through it, all at once with reduced motion.
      if (still || !current.story) {
        travel.x = current.story ? scroll.at : 0;
        travel.v = 0;
      } else follow(travel, scroll.at, step, FOLLOW);
      if (!jump) hold[0] = still ? 0.5 : holdAt(shown.fromAt, travel.x);
      hold[1] = still ? 0.5 : holdAt(shown.toAt, travel.x);
      const rings = current.story ? Math.min(4, scroll.rings) : 0,
        lighting = still ? +(scroll.at >= last_ - 1) : holdAt(last_, travel.x);
      for (let i = 0; i < 4; i++)
        marked[i] = i < rings ? smooth(i / rings, (i + 1) / rings, lighting) : 0;
      const moving =
        wasFrom === shown.from && wasTo === shown.to && dt > 0 ? (shown.mix - wasMix) / dt : 0;
      shown.rate += (moving - shown.rate) * (1 - Math.exp(-real / 0.08));
      const flying = !still && (jump !== null || Math.abs(shown.rate) > 0.02 || stirred > 0.12);
      // Frames up to a second long count (a slow device must still step down); a longer gap is
      // the tab coming back, not the device.
      if (!still && elapsed > 0 && elapsed < 1000) judge(elapsed, real, flying, intro < 1);
      if (hud && now - hudAt > 500) {
        hudAt = now;
        hud.textContent = `${body.count} dots · step ${tier + 1} of ${ceiling + 1} · ${recent(1).toFixed(1)} ms a frame (display ${display.interval.toFixed(1)}) · flights ${lean ? 'lean' : 'full'} · ${surface.width}×${surface.height}`;
      }
      // The lean follows the pointer on a critically damped spring (not on the
      // home page, where the pointer stirs the dots instead).
      const k = 38,
        c = 2 * Math.sqrt(k);
      for (let s = 0, n = Math.max(1, Math.ceil(real * 60)); s < n && !still; s++) {
        const h = Math.min(real, 0.25) / n;
        tiltVX += (k * (pointer.current.x - tiltX) - c * tiltVX) * h;
        tiltVY += (k * (pointer.current.y - tiltY) - c * tiltVY) * h;
        tiltX += tiltVX * h;
        tiltY += tiltVY * h;
      }
      // The wake: the hand is followed quickly, the place behind it slowly, and
      // both let go over about a second once the hand rests, so the curl trails it.
      if (wake.fresh && !still) {
        wake.fresh = false;
        const { a, b } = wake;
        if (!wake.has || real <= 0 || real > 0.2) {
          a.set([wake.x, wake.y, 0, 0]);
          b.set([wake.x, wake.y, 0, 0]);
          wake.has = true;
        } else {
          const near = 1 - Math.exp(-real * 10),
            behind = 1 - Math.exp(-real * 1.8);
          a[2] += ((wake.x - a[0]) / real - a[2]) * near;
          a[3] += ((wake.y - a[1]) / real - a[3]) * near;
          // However fast the flick, the hand carries the dots only so far.
          const fast = Math.max(1, Math.hypot(a[2], a[3]) / 3);
          a[2] /= fast;
          a[3] /= fast;
          a[0] = wake.x;
          a[1] = wake.y;
          const bx = b[0] + (wake.x - b[0]) * behind,
            by = b[1] + (wake.y - b[1]) * behind;
          b[2] += ((bx - b[0]) / real - b[2]) * near;
          b[3] += ((by - b[1]) / real - b[3]) * near;
          const slow = Math.max(1, Math.hypot(b[2], b[3]) / 3);
          b[2] /= slow;
          b[3] /= slow;
          b[0] = bx;
          b[1] = by;
        }
      } else {
        const fade = Math.exp(-real * 1.2);
        for (const i of [2, 3]) {
          wake.a[i] *= fade;
          wake.b[i] *= fade;
        }
      }
      const stirring =
        !still && Math.hypot(wake.a[2], wake.a[3]) + Math.hypot(wake.b[2], wake.b[3]) > 0.02;
      const shownAmount = still ? 0 : amount;
      const width = surface.width,
        height = surface.height;
      // The scene's frame (uFrame): where the orb's square sits in the canvas, in CSS pixels.
      // The call room's canvas is the square; the home page's covers the view, and the page says
      // where the square is (story.focus) as it drops, settles and leaves.
      const view = place(current.story);
      frameMap[0] = (view.x / view.width) * 2 - 1;
      frameMap[1] = 1 - (view.y / view.height) * 2;
      frameMap[2] = view.side / view.width;
      frameMap[3] = view.side / view.height;
      // How far the scene reaches either side of the square's centre, in half sides: the forms
      // spread as wide as the canvas allows.
      const aspect = view.width / view.side;
      // Each dot is a little over a CSS pixel across (1.1 to 1.7, at the canvas's full density),
      // finer on a finer weave, and the body keeps the same light whatever its weave.
      const scale = height / (cssHeight || height),
        reach = BODY.r * 0.5 * view.side * scale;
      const radius =
        scale *
        Math.min(0.85, Math.max(0.55, (0.9 * BODY.r * 0.5 * view.side) / Math.sqrt(body.count)));
      const gain = Math.min(
        2,
        Math.max(0.8, (1.7 * reach * reach) / (body.count * (radius + 0.5) ** 2)),
      );
      const t = wall;
      tilt[0] = still || current.story ? 0 : tiltX;
      tilt[1] = still || current.story ? 0 : tiltY;
      // The orb's turn (the shader's uTurn, column by column): its current's top pole leans just
      // behind the silhouette and sways a little, so the poles stay on the edge, never on the face.
      const ax = -0.14 + 0.05 * Math.sin(t * Q * 12) + tilt[1] * 0.22,
        ay = -0.22 + 0.12 * Math.sin(t * Q * 7) + tilt[0] * 0.35;
      const cx = Math.cos(ax),
        sx = Math.sin(ax),
        cy = Math.cos(ay),
        sy = Math.sin(ay);
      turn[0] = cy;
      turn[1] = 0;
      turn[2] = -sy;
      turn[3] = sy * sx;
      turn[4] = cx;
      turn[5] = cy * sx;
      turn[6] = sy * cx;
      turn[7] = -sx;
      turn[8] = cy * cx;
      vector(stormA, 0.55 + 0.08 * Math.sin(t * Q * 5), -0.8, 0.26);
      vector(stormB, -0.76, -0.6 + 0.08 * Math.cos(t * Q * 6), 0.2);
      const weight = (i: number) =>
        (shown.from === i ? 1 - shown.mix : 0) + (shown.to === i ? shown.mix : 0);
      const orbish = 1 - smooth(0, 0.6, 1 - weight(0)),
        grow = 1 + kick.x;
      discFrame(aspect, frameDisc);
      // The glow: a hot-pink haze round the aim in Goal, the hot point's light in
      // Weak spot, the merge in Better plan.
      const goal = weight(1),
        weak = weight(2),
        plan_ = weight(3),
        nearer = 1 + 0.15 * (shown.from === 1 ? hold[0] : shown.to === 1 ? hold[1] : 0);
      const flicker = 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 5.3);
      onStage(frameDisc, 0, 0, 0, TILT, glowAt);
      onStage(frameDisc, 0.64 * Math.cos(FAULT), 0.012, 0.64 * Math.sin(FAULT), TILT, hotAt);
      onStage(frameDisc, 0.95, 0.36, 0.4, 0.12, endAt);
      const glowWeights = goal + weak + plan_;
      const glowShare = Math.max(glowWeights, 0.001);
      const glowX = (glowAt[0] * goal + hotAt[0] * weak + endAt[0] * plan_) / glowShare,
        glowY = (glowAt[1] * goal + hotAt[1] * weak + endAt[1] * plan_) / glowShare,
        glowR =
          glowWeights > 0.001
            ? ((0.125 * goal * nearer + 0.08 * weak + 0.05 * plan_) / glowShare) * frameDisc[2]
            : 0.1,
        glowW =
          glowWeights > 0.001
            ? (0.5 * goal * goal + 1.1 * weak * weak * flicker + 0.35 * plan_ * plan_) *
              smooth(0, 1, intro)
            : 0;
      // The body behind the dots, centred and inside the surface's lowest dip, fades with the
      // exhale and leaves for the marks' forms.
      const coreRadius =
        CORE *
        BODY.r *
        grow *
        orbish *
        (1 + NET_GROW * NET_STEP_BACK * orbish) *
        (1 - smooth(0.45, 0.9, flat)) *
        smooth(0, 0.3, intro);
      const coreX = BODY.x,
        coreY = BODY.y;
      // 1. The body and the glow, onto the cleared canvas.
      pass(width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.useProgram(res.core);
      const lit = glowW > 0.001,
        // The corona flickers just past the body, so its box reaches further.
        halo = coreRadius * CORONA_REACH,
        left = lit ? Math.min(coreX - halo, glowX - glowR * 3) : coreX - halo,
        bottom = lit ? Math.min(coreY - halo, glowY - glowR * 3) : coreY - halo,
        right = lit ? Math.max(coreX + halo, glowX + glowR * 3) : coreX + halo,
        top = lit ? Math.max(coreY + halo, glowY + glowR * 3) : coreY + halo;
      if (lit)
        gl.uniform4f(
          res.coreU.box,
          (left + right) / 2,
          (bottom + top) / 2,
          (right - left) / 2 + 0.02,
          (top - bottom) / 2 + 0.02,
        );
      else gl.uniform4f(res.coreU.box, coreX, coreY, halo, halo);
      gl.uniform4fv(res.coreU.frame, frameMap);
      gl.uniform3f(res.coreU.core, coreX, coreY, coreRadius);
      gl.uniform4f(res.coreU.glow, glowX, glowY, glowR, glowW);
      // The page's last hairline, in the stage's units, which the orb rises from at the end.
      const [, focusY, focusSide] = scroll.focus;
      values.uHorizon =
        current.story && focusSide > 0
          ? Math.max(-9, (focusY - scroll.horizon) / (focusSide / 2))
          : -9;
      gl.uniform1f(res.coreU.horizon, values.uHorizon);
      // The energy streams follow the same clock, turn and moods as the dots.
      gl.uniform1f(res.coreU.time, wall);
      gl.uniform1f(res.coreU.listen, listen.x);
      gl.uniform1f(res.coreU.think, think.x);
      gl.uniform1f(res.coreU.speak, speak.x);
      gl.uniform1f(res.coreU.energy, shownAmount);
      gl.uniform1f(res.coreU.low, still ? 0 : swell.x);
      gl.uniform1f(res.coreU.muted, muted.x);
      gl.uniformMatrix3fv(res.coreU.turn, false, turn);
      // Goal's haze is hot pink, the hot point a hotter pink, the merge blush.
      gl.uniform3f(
        res.coreU.glowColor,
        (0.85 * goal + 0.95 * weak + 0.97 * plan_) / glowShare,
        (0.22 * goal + 0.3 * weak + 0.55 * plan_) / glowShare,
        (0.58 * goal + 0.66 * weak + 0.8 * plan_) / glowShare,
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, res.quad);
      gl.enableVertexAttribArray(res.aCore);
      gl.vertexAttribPointer(res.aCore, 2, gl.FLOAT, false, 0, 0);
      if (lit) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      else if (coreRadius > 0) gl.drawArrays(gl.TRIANGLE_FAN, 4, FAN + 2);
      gl.disableVertexAttribArray(res.aCore);
      // 2. The dots and their streaks, laid over the body and the ground.
      blend();
      // The line's light is shared out over however many dots it gathers, so it
      // is equally bright on any orb, and it breathes very faintly.
      const lineGain =
        ((LINE_GAIN * 15000) / body.count) *
        (1 + LINE_BREATH * Math.sin(2 * Math.PI * LINE_BREATH_RATE * wall));
      const velocity = current.story && !still ? scroll.velocity : 0;
      const fast = Math.min(1, Math.abs(velocity) / 2);
      close[0] = gone;
      close[1] = flat;
      close[2] = wide;
      close[3] = gather;
      size[0] = width;
      size[1] = height;
      values.uTime = wall;
      values.uPhase = phase;
      values.uPhaseRate = phaseRate;
      values.uMix = shown.mix;
      values.uMixRate = still ? 0 : shown.rate;
      // Streaks lengthen in a flight (not a lean one), a fast scroll and as the voice articulates;
      // a fast scroll stretches them further along each dot's own motion (uFast).
      values.uExposure = 0.05 + 0.03 * +(flying && !lean) + 0.06 * fast + 0.04 * band[1];
      values.uPx = radius;
      values.uAspect = aspect;
      values.uFast = fast;
      // The longest streak: 40 CSS px on a wide canvas, 28 on a phone's.
      values.uCap = (aspect > 1.2 ? 40 : 28) * scale;
      values.uWave = wave;
      values.uLow = still ? 0 : swell.x;
      values.uMid = still ? 0 : band[1];
      values.uHigh = still ? 0 : band[2];
      values.uEnergy = shownAmount;
      values.uListen = listen.x;
      values.uSpeak = speak.x;
      values.uThink = think.x;
      values.uMuted = muted.x;
      values.uWarmth = warmth.x;
      values.uIntro = intro;
      values.uScale = grow;
      values.uBurst = burst;
      values.uLineGain = lineGain;
      values.uEmit = (1 + flare) * gain;
      values.uWakeOn = stirring ? 1 : 0;
      // The net fades with the orb: gone on the orb itself, back in full for every mark's form.
      values.uNet = NET_STEP_BACK * orbish;
      // Streaks, never in a still frame or the exhale: at rest the orb's and the
      // field's tracers, a mark's form its tracers, aim and dust too (and Weak
      // spot's sparks while it shows), and on a device above the lowest step a
      // third of its dots, so its orbits read as motion. In a flight or a fast scroll, every dot on a
      // device at its ceiling, a third of them on one below it, and still only
      // the resting ones on the lowest step or once flights have run late (lean).
      const resting =
        weak > 0.01
          ? body.sparks
          : orbish >= 0.5 || weight(5) >= 0.5
            ? body.tracers
            : tier > 0
              ? body.third
              : body.always;
      const streaks =
        still || flat > 0
          ? 0
          : !flying || lean
            ? resting
            : tier >= ceiling
              ? body.count
              : tier > 0
                ? body.third
                : resting;
      // A form at rest draws with its own programs, a flight with its pair's. While
      // the GPU is still building them (the first flight, a slow device), the
      // nearer of the flight's two forms stands in, or else the orb; a still frame
      // (reduced motion) waits for its own.
      const from = shown.from,
        to = shown.mix > 0 ? shown.to : from,
        near = shown.mix < 0.5 ? from : to;
      let points = still ? dots(from, to, false) : ready(from, to, false),
        lines = still ? dots(from, to, true) : ready(from, to, true);
      if ((!points || !lines) && from !== to) {
        points = ready(near, near, false);
        lines = ready(near, near, true);
      }
      if (!points || !lines) {
        points = dots(0, 0, false)!;
        lines = dots(0, 0, true)!;
      }
      if (streaks > 0) {
        use(lines);
        bind(lines, true);
        gl.drawArrays(gl.LINES, 0, streaks * 2);
        unbind(lines, true);
      }
      // Every dot, last: one gl.POINTS draw each frame.
      use(points);
      bind(points, false);
      gl.drawArrays(gl.POINTS, 0, res.uploaded);
      unbind(points, false);
      gl.disable(gl.BLEND);
      // The story's programs are made ahead: the opening's 1.2 s after the orb
      // has arrived, the rest once the visitor has moved, touched or scrolled.
      if (current.story && !still) {
        if (planned !== scroll.forms) plan();
        if (intro >= 1 && !arrived) arrived = now;
        if (scroll.velocity || target > 0) engaged = true;
        if (
          !idle &&
          aheadAt < ahead.length &&
          arrived &&
          now - arrived > 1200 &&
          (aheadAt < OPENING_PAIRS || engaged)
        )
          idle = later(prepare, 0);
      }
      // The CSS halo breathes with the same envelope. Only write when it moved.
      const energy = still ? 0 : Math.round(amount * 50) / 50;
      if (root && energy !== shownEnergy) {
        shownEnergy = energy;
        root.style.setProperty('--voice-energy', String(energy));
      }
      const arrivedShown = Math.round(intro * 20) / 20;
      if (root && arrivedShown !== shownIntro) {
        shownIntro = arrivedShown;
        root.style.setProperty('--orb-intro', String(arrivedShown));
      }
      frame = still ? 0 : requestAnimationFrame(draw);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      last = performance.now() - 1000 / 60;
      cadenceTotal = 0;
      cadenceFrames = 0;
      slowChecks = 0;
      frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(entries => {
      const box = entries[entries.length - 1].contentRect;
      cssWidth = box.width;
      cssHeight = box.height;
      fitSurface();
      restart();
    });
    observer.observe(surface);
    const intersection = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      restart();
    });
    intersection.observe(surface);
    // On the home page a pointer or a finger anywhere over the canvas stirs
    // the dots. The canvas is measured when the hand moves, never in a frame.
    const stir = (x: number, y: number) => {
      const box = surface.getBoundingClientRect();
      if (!box.width || !box.height) return;
      // In the scene's units, from where the last frame placed the orb's square.
      wake.x = (x - box.left - spot.x) / (spot.side / 2);
      wake.y = (spot.y - (y - box.top)) / (spot.side / 2);
      wake.fresh = true;
      engaged = true;
    };
    const onPointer = (event: globalThis.PointerEvent) => stir(event.clientX, event.clientY);
    const onTouch = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (touch) stir(touch.clientX, touch.clientY);
    };
    // With reduced motion there is no loop: a scroll that reaches a new form draws it once.
    let checks = 0;
    const recheck = () => {
      frame = 0;
      if (Math.round(Math.max(0, scroll.morph || 0)) !== Math.round(along.x)) restart();
      else if (++checks < 3) frame = requestAnimationFrame(recheck);
    };
    const onScroll = () => {
      if (!reduced.matches || frame) return;
      checks = 0;
      frame = requestAnimationFrame(recheck);
    };
    if (latest.current.story) {
      addEventListener('pointermove', onPointer, { passive: true });
      addEventListener('touchmove', onTouch, { passive: true });
      addEventListener('scroll', onScroll, { passive: true });
    }
    const contextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      if (frost === 'unknown') showFrost(undefined);
      cancelAnimationFrame(frame);
      res = null;
      setRendered(false);
      setStandIn(true);
    };
    // A restored context has lost every program and buffer: make them again.
    const contextRestored = () => {
      res = create();
      if (!res) return;
      lost = false;
      upload();
      setRendered(true);
      restart();
    };
    surface.addEventListener('webglcontextlost', contextLost);
    surface.addEventListener('webglcontextrestored', contextRestored);
    surface.addEventListener('orb-state', restart);
    document.addEventListener('visibilitychange', restart);
    reduced.addEventListener('change', restart);
    // The first measure: the observer reports the canvas's size on its own, but
    // the first frame should not wait for it.
    cssWidth = surface.clientWidth;
    cssHeight = surface.clientHeight;
    fitSurface();
    // A canvas with no size yet still gets a body, at the second step, until it has one.
    if (!body) {
      body = build(LADDER[(built = 1)]);
      upload();
    }
    restart();
    // Nothing is loaded asynchronously: the renderer is ready as soon as the programs link.
    setRendered(true);
    // Until the first check of its frames, the glass waits to frost (see frost).
    if (frost === 'unknown' && !reduced.matches) showFrost('wait');
    return () => {
      if (frost === 'unknown') showFrost(undefined);
      root?.style.removeProperty('--voice-energy');
      root?.style.removeProperty('--orb-intro');
      hud?.remove();
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      observer.disconnect();
      intersection.disconnect();
      removeEventListener('pointermove', onPointer);
      removeEventListener('touchmove', onTouch);
      removeEventListener('scroll', onScroll);
      surface.removeEventListener('webglcontextlost', contextLost);
      surface.removeEventListener('webglcontextrestored', contextRestored);
      surface.removeEventListener('orb-state', restart);
      document.removeEventListener('visibilitychange', restart);
      reduced.removeEventListener('change', restart);
      if (res) {
        for (const buffer of [res.quad, res.points, res.streaks]) gl.deleteBuffer(buffer);
        for (const program of res.programs.values()) if (program) gl.deleteProgram(program.program);
        for (const pending of res.pending.values()) {
          gl.deleteProgram(pending.program);
          gl.deleteShader(pending.vertex);
          gl.deleteShader(pending.pixel);
        }
        gl.deleteProgram(res.core);
      }
    };
  }, []);
  // The same audio envelope drives the CSS renderer on devices without WebGL.
  useEffect(() => {
    const root = canvas.current?.closest<HTMLElement>('.living-orb');
    if (rendered || !root || !latest.current.level) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0,
      last = performance.now(),
      amount = 0,
      visible = true;
    const draw = (now: number) => {
      if (document.hidden || !visible) {
        frame = 0;
        return;
      }
      const dt = Math.max(0, Math.min((now - last) / 1000, 1));
      last = now;
      let sample = 0;
      try {
        sample = latest.current.level?.() ?? 0;
      } catch {
        /* The call may have ended. */
      }
      amount = reduced.matches ? 0 : audioEnvelope(amount, sample, dt);
      root.style.setProperty('--voice-scale', String(1 + amount * 0.038));
      root.style.setProperty('--voice-light', String(1 + amount * 0.24));
      root.style.setProperty('--voice-energy', String(Math.round(amount * 50) / 50));
      frame = reduced.matches ? 0 : requestAnimationFrame(draw);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      last = performance.now() - 1000 / 60;
      frame = requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      restart();
    });
    observer.observe(root);
    document.addEventListener('visibilitychange', restart);
    reduced.addEventListener('change', restart);
    restart();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', restart);
      reduced.removeEventListener('change', restart);
      root.style.removeProperty('--voice-scale');
      root.style.removeProperty('--voice-light');
      root.style.removeProperty('--voice-energy');
    };
  }, [rendered, level]);
  // A still (reduced motion) orb redraws only when something changes.
  useEffect(() => {
    canvas.current?.dispatchEvent(new Event('orb-state'));
  }, [state, closing]);
  const art = (
    <>
      <span className="orb-halo" aria-hidden="true" />
      <span className="orb-surface">
        <img
          className="orb-fallback"
          src={standIn ? fallbackArt() : bodyArt}
          alt=""
          aria-hidden="true"
          decoding="async"
          style={{ display: rendered ? 'none' : undefined }}
        />
        <canvas ref={canvas} className={rendered ? 'is-rendered' : ''} />
      </span>
      <span className="orb-ring" aria-hidden="true" />
      <span className="orb-pulse" aria-hidden="true" />
      {accent > 0 && (
        <span
          className={`sharp-edge${accentTone === 'mark' ? ' is-mark' : ''}`}
          key={accent}
          aria-hidden="true"
        />
      )}
      {ignite > 0 && <span className="orb-ignite" key={`ignite-${ignite}`} aria-hidden="true" />}
    </>
  );
  // In the call room the orb leans toward the pointer; on the home page the
  // pointer stirs its dots instead (handled with the renderer).
  const events = story
    ? {}
    : {
        onPointerMove: (event: PointerEvent<HTMLElement>) => {
          const box = event.currentTarget.getBoundingClientRect();
          pointer.current = {
            x: (event.clientX - box.left) / box.width - 0.5,
            y: 0.5 - (event.clientY - box.top) / box.height,
          };
        },
        onPointerLeave: () => {
          pointer.current = { x: 0, y: 0 };
        },
      };
  // On the home page the canvas covers the whole view, under the page, so the forms
  // never stop at the edge of a box; the way in is the orb's square alone (.orb-frame,
  // which the page moves with the orb), a round key holding the no-WebGL still.
  if (story)
    return (
      <div
        className="living-orb is-story"
        data-state={state}
        data-renderer={rendered ? 'webgl' : 'css'}
      >
        <span className="orb-surface">
          <canvas ref={canvas} className={rendered ? 'is-rendered' : ''} />
        </span>
        <span className="orb-frame">
          <button
            type="button"
            className="orb-key"
            aria-label={onActivate ? 'Talk to Tsuko' : undefined}
            aria-hidden={onActivate ? undefined : 'true'}
            tabIndex={onActivate ? undefined : -1}
            disabled={!onActivate}
            onClick={onActivate}
          >
            <img
              className="orb-fallback"
              src={standIn ? fallbackArt() : bodyArt}
              alt=""
              aria-hidden="true"
              decoding="async"
              style={{ display: rendered ? 'none' : undefined }}
            />
          </button>
        </span>
      </div>
    );
  // One stable element: swapping between <button> and <div> when activation
  // becomes available remounted the canvas and detached the renderer from it,
  // leaving a blank sphere once /api/status answered.
  return (
    <button
      type="button"
      className={['living-orb', closing && 'is-closing', story && 'is-story']
        .filter(Boolean)
        .join(' ')}
      data-state={state}
      data-renderer={rendered ? 'webgl' : 'css'}
      aria-label={onActivate ? 'Talk to Tsuko' : undefined}
      aria-hidden={onActivate ? undefined : 'true'}
      tabIndex={onActivate ? undefined : -1}
      disabled={!onActivate}
      onClick={onActivate}
      {...events}
    >
      {art}
    </button>
  );
}
