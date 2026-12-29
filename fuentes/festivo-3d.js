// Escenas 3D de las fechas especiales (Navidad, Reyes, San Valentín, Pascua, Día del Niño, Madres,
// Padre, Halloween y Día de Muertos). Todo se modela aquí con geometría de Three.js (sin imágenes ni
// emojis): luces, reflejos del entorno, sombras y partículas.
//
// Es la fuente de ../festivo-3d.js. Para regenerarlo: fuentes/construir-festivo-3d.sh
// (esbuild junta solo lo que se usa de Three.js r188, licencia MIT, en un archivo minificado).
//
// Uso (desde festivo.js, que lo carga con import() solo cuando toca una fecha):
//   const m=await import("./festivo-3d.js");
//   const s=m.escena3D("valentin", contenedor, {reducido:false, corto:false});
//   s.parar(); // al cerrar: libera la GPU y quita el lienzo.
import {
 WebGLRenderer, Scene, PerspectiveCamera, PMREMGenerator, Color, Vector2, Vector3, Object3D, Group, Mesh, InstancedMesh,
 Points, Line, Sprite, BufferGeometry, BufferAttribute, SphereGeometry, BoxGeometry, CylinderGeometry, ConeGeometry,
 TorusGeometry, LatheGeometry, PlaneGeometry, CircleGeometry, ExtrudeGeometry, ShapeGeometry, TubeGeometry,
 OctahedronGeometry, CapsuleGeometry, Shape, CatmullRomCurve3, MeshStandardMaterial, MeshPhysicalMaterial,
 MeshBasicMaterial, PointsMaterial, SpriteMaterial, LineBasicMaterial, ShadowMaterial, HemisphereLight,
 DirectionalLight, PointLight, SpotLight, CanvasTexture, SRGBColorSpace, ACESFilmicToneMapping, PCFShadowMap,
 AdditiveBlending, CustomBlending, AddEquation, SrcAlphaFactor, OneFactor, ZeroFactor, DoubleSide, Fog, DynamicDrawUsage, Euler
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Font } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
// Solo las cifras 0-9 de Optimer Bold (MgOpen, (c) Magenta Ltd. 2004; ver vendor/three-fuentes-LICENSE.md).
import CIFRAS from "./optimer-bold-cifras.json";

const TAU = Math.PI * 2;
const c01 = x => Math.min(1, Math.max(0, x));
const fase = (t, a, b) => c01((t - a) / (b - a));
const E = {
 out: x => 1 - Math.pow(1 - c01(x), 3),
 inOut: x => { x = c01(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; },
 back: x => { x = c01(x); const a = 1.70158, b = a + 1; return 1 + b * Math.pow(x - 1, 3) + a * Math.pow(x - 1, 2); },
 rebote: x => { x = c01(x); const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + .75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + .9375; return n * (x -= 2.625 / d) * x + .984375; }
};
function azar(semilla) { let s = semilla >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const ARRIBA = new Vector3(0, 1, 0);

// ---------------------------------------------------------------- utilidades
function textura(w, h, dibujar, srgb = true) {
 const c = document.createElement("canvas"); c.width = w; c.height = h;
 dibujar(c.getContext("2d"), w, h);
 const t = new CanvasTexture(c); if (srgb) t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}
const texBrillo = () => textura(128, 128, (g, w) => {
 const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
 r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(.22, "rgba(255,255,255,.6)"); r.addColorStop(.55, "rgba(255,255,255,.14)"); r.addColorStop(1, "rgba(255,255,255,0)");
 g.fillStyle = r; g.fillRect(0, 0, w, w);
});
function brillo(ctx, color, escala, opacidad = 1) {
 const s = new Sprite(new SpriteMaterial({ map: ctx.brillo, color, transparent: true, opacity: opacidad, blending: AdditiveBlending, depthWrite: false }));
 s.scale.setScalar(escala); return s;
}
const fisico = (color, o = {}) => new MeshPhysicalMaterial({ color, roughness: .35, metalness: 0, clearcoat: .4, clearcoatRoughness: .2, ...o });
const estandar = (color, o = {}) => new MeshStandardMaterial({ color, roughness: .6, metalness: 0, ...o });
const oro = (o = {}) => new MeshPhysicalMaterial({ color: 0xf2c14e, metalness: 1, roughness: .2, clearcoat: .6, clearcoatRoughness: .1, ...o });
function sombras(obj) { obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return obj; }

// Partículas brillantes (polvo dorado, nieve, almas…): posiciones calculadas a partir del tiempo.
function particulas(ctx, { n, color, tam, caja, centro = [0, 0, 0], vel = [0, 0, 0], vaiven = .15, opacidad = .9, colores = null }) {
 const r = ctx.azar, pos = new Float32Array(n * 3), base = new Float32Array(n * 3), fz = new Float32Array(n);
 for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) base[i * 3 + k] = centro[k] + (r() - .5) * caja[k]; fz[i] = r() * TAU; }
 const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage));
 if (colores) { const col = new Float32Array(n * 3), c = new Color(); for (let i = 0; i < n; i++) { c.set(colores[i % colores.length]); col.set([c.r, c.g, c.b], i * 3); } g.setAttribute("color", new BufferAttribute(col, 3)); }
 const p = new Points(g, new PointsMaterial({ size: tam, map: ctx.brillo, color: colores ? 0xffffff : color, vertexColors: !!colores, transparent: true, opacity: opacidad, depthWrite: false, blending: AdditiveBlending }));
 const vuelta = (v, c, l) => ((v - c + l / 2) % l + l) % l - l / 2 + c;
 p.userData.paso = t => {
  for (let i = 0; i < n; i++) {
   const f = fz[i];
   pos[i * 3] = vuelta(base[i * 3] + vel[0] * t + Math.sin(t * .7 + f) * vaiven, centro[0], caja[0]);
   pos[i * 3 + 1] = vuelta(base[i * 3 + 1] + vel[1] * t, centro[1], caja[1]);
   pos[i * 3 + 2] = vuelta(base[i * 3 + 2] + vel[2] * t + Math.cos(t * .6 + f) * vaiven, centro[2], caja[2]);
  }
  g.attributes.position.needsUpdate = true;
 };
 p.frustumCulled = false; return p;
}
// Objetos que caen girando (pétalos, confeti…), con un InstancedMesh.
function lluvia(ctx, geo, mat, { n, caja, centro = [0, 0, 0], vel = -.5, giro = 2, escala = [.7, 1.3], colores = null, desde = 0 }) {
 const r = ctx.azar, im = new InstancedMesh(geo, mat, n), d = new Object3D(), datos = [];
 im.userData.iniciar = t => { desde = t; };
 for (let i = 0; i < n; i++) {
  datos.push({ x: (r() - .5) * caja[0], y: r() * caja[1], z: (r() - .5) * caja[2], e: escala[0] + r() * (escala[1] - escala[0]), a: r() * TAU, b: r() * TAU, w: .5 + r(), f: r() * TAU });
  if (colores) im.setColorAt(i, new Color(colores[i % colores.length]));
 }
 im.userData.paso = t => {
  const tt = Math.max(0, t - desde);
  for (let i = 0; i < n; i++) {
   const q = datos[i];
   const y = ((q.y + vel * tt * q.w) % caja[1] + caja[1]) % caja[1];
   d.position.set(centro[0] + q.x + Math.sin(tt * 1.3 + q.f) * .25, centro[1] - caja[1] / 2 + y, centro[2] + q.z + Math.cos(tt + q.f) * .2);
   d.rotation.set(q.a + tt * giro * q.w, q.b + tt * giro * .7, tt * giro * .5);
   d.scale.setScalar(t < desde ? 0 : q.e);
   d.updateMatrix(); im.setMatrixAt(i, d.matrix);
  }
  im.instanceMatrix.needsUpdate = true;
 };
 im.frustumCulled = false; return im;
}
function luces(ctx, { clave = 0xfff1dc, fuerza = 2.4, pos = [3, 7, 5], cielo = 0xcfdcff, suelo = 0x2a1f3d, hemi = .55, sombra = true, borde = null }) {
 const h = new HemisphereLight(cielo, suelo, hemi); ctx.escena.add(h);
 const d = new DirectionalLight(clave, fuerza); d.position.set(...pos); ctx.escena.add(d);
 if (sombra) {
  d.castShadow = true; d.shadow.mapSize.set(1024, 1024); d.shadow.bias = -.0004; d.shadow.normalBias = .02;
  const c = d.shadow.camera; c.left = c.bottom = -5; c.right = c.top = 5; c.near = .5; c.far = 25;
 }
 if (borde) { const b = new DirectionalLight(borde, 1.4); b.position.set(-pos[0], pos[1] * .6, -pos[2]); ctx.escena.add(b); }
 return d;
}
function sueloSombra(ctx, y = 0, opacidad = .32, radio = 7) {
 const m = new Mesh(new PlaneGeometry(radio * 2, radio * 2), new ShadowMaterial({ opacity: opacidad }));
 m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true; ctx.escena.add(m); return m;
}
// Disco de luz bajo los objetos (como un escenario).
function escenario(ctx, color, radio = 2.6, y = .002, opacidad = .55) {
 const t = textura(256, 256, (g, w) => { const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, "rgba(255,255,255,.9)"); r.addColorStop(.5, "rgba(255,255,255,.25)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, w, w); });
 const m = new Mesh(new CircleGeometry(radio, 64), new MeshBasicMaterial({ map: t, color, transparent: true, opacity: opacidad, blending: AdditiveBlending, depthWrite: false }));
 m.rotation.x = -Math.PI / 2; m.position.y = y; ctx.escena.add(m); return m;
}
// Cilindro (tallo, cuerda) de a hasta b.
function barra(a, b, radio, mat, seg = 8) {
 const dir = new Vector3().subVectors(b, a), largo = dir.length();
 const g = new CylinderGeometry(radio, radio, 1, seg); g.translate(0, .5, 0);
 const m = new Mesh(g, mat); m.position.copy(a); m.scale.set(1, largo, 1);
 m.quaternion.setFromUnitVectors(ARRIBA, dir.normalize()); return m;
}
function geoCorazon(prof = 1) {
 const s = new Shape();
 s.moveTo(25, 25); s.bezierCurveTo(25, 25, 20, 0, 0, 0); s.bezierCurveTo(-30, 0, -30, 35, -30, 35);
 s.bezierCurveTo(-30, 55, -10, 77, 25, 95); s.bezierCurveTo(60, 77, 80, 55, 80, 35);
 s.bezierCurveTo(80, 35, 80, 0, 50, 0); s.bezierCurveTo(35, 0, 25, 25, 25, 25);
 const g = new ExtrudeGeometry(s, { depth: 14 * prof, bevelEnabled: true, bevelSegments: 10, steps: 1, bevelSize: 9, bevelThickness: 12 * prof, curveSegments: 36 });
 g.center(); g.rotateZ(Math.PI); g.scale(.02, .02, .02); g.computeVertexNormals(); return g;
}
function geoEstrella(puntas = 5, ext = 1, int = .45, prof = .18) {
 const s = new Shape();
 for (let i = 0; i <= puntas * 2; i++) { const r = i % 2 ? int : ext, a = Math.PI / 2 + i * Math.PI / puntas; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
 const g = new ExtrudeGeometry(s, { depth: prof, bevelEnabled: true, bevelSegments: 3, bevelSize: .06, bevelThickness: .06 }); g.center(); return g;
}
// Huevo / globo / gota por perfil de revolución.
function perfil(n, f) { const p = []; for (let i = 0; i <= n; i++) { const t = i / n; const [r, y] = f(t); p.push(new Vector2(Math.max(r, .0001), y)); } return p; }
const geoHuevo = (desde = 0, hasta = 1, seg = 48) => new LatheGeometry(perfil(40, t => { const u = desde + (hasta - desde) * t, a = u * 2 - 1; return [.5 * Math.sqrt(Math.max(0, 1 - a * a)) * (1 - .14 * a), a * .72]; }), seg);
// Regalo con listón y moño.
function regalo(ctx, color, liston, tam = .6) {
 const g = new Group();
 const caja = new Mesh(new BoxGeometry(tam, tam * .8, tam), fisico(color, { roughness: .45, clearcoat: .5 })); caja.position.y = tam * .4; g.add(caja);
 const tapa = new Mesh(new BoxGeometry(tam * 1.06, tam * .16, tam * 1.06), fisico(color, { roughness: .4, clearcoat: .6 })); tapa.position.y = tam * .84; g.add(tapa);
 const lm = fisico(liston, { roughness: .25, metalness: .5, clearcoat: 1, sheen: 1, sheenColor: new Color(liston) });
 const a = new Mesh(new BoxGeometry(tam * 1.08, tam * .93, tam * .14), lm); a.position.y = tam * .46; g.add(a);
 const b = a.clone(); b.rotation.y = Math.PI / 2; g.add(b);
 for (const s of [-1, 1]) { const m = new Mesh(new TorusGeometry(tam * .16, tam * .05, 12, 32), lm); m.position.set(s * tam * .14, tam * 1.02, 0); m.rotation.set(0, 0, s * .7); m.scale.set(1, .8, 1.4); g.add(m); }
 const nudo = new Mesh(new SphereGeometry(tam * .07, 16, 12), lm); nudo.position.y = tam * .95; g.add(nudo);
 return sombras(g);
}

// ---------------------------------------------------------------- escenas
// Cada escena agrega sus objetos a ctx.escena y regresa:
//   radio (lo que debe caber en pantalla), objetivo (a dónde mira la cámara),
//   toma(t) → {az, el, dist} (órbita de la cámara) y paso(t) (animación en función del tiempo).
const ESCENAS = {};

// Navidad: pino de cristal con esferas, foquitos, estrella, regalos y nieve.
ESCENAS.navidad = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xfff3e0, fuerza: 2.2, pos: [3, 8, 5], cielo: 0xd9e6ff, suelo: 0x0c2a1c, borde: 0x8fc8ff });
 sueloSombra(ctx); escenario(ctx, 0xbfe3ff, 3, .002, .3);
 const nieve = new Mesh(new CircleGeometry(2.4, 64), estandar(0x8fa3c2, { roughness: 1 })); nieve.rotation.x = -Math.PI / 2; nieve.receiveShadow = true; S.add(nieve);
 const arbol = new Group(); S.add(arbol);
 const tronco = new Mesh(new CylinderGeometry(.16, .22, .55, 16), estandar(0x6b4226, { roughness: .9 })); tronco.position.y = .27; arbol.add(tronco);
 const pisos = [[1.25, 1.2, .45], [1.02, 1.05, 1.05], [.8, .95, 1.6], [.56, .8, 2.1], [.34, .62, 2.55]];
 const verde = fisico(0x0a4a28, { roughness: .7, flatShading: true, clearcoat: .1 });
 const capas = pisos.map(([rad, alto, y], i) => {
  const g = new ConeGeometry(rad, alto, 14, 3); const p = g.attributes.position;
  // Ondulación que depende de la posición (no al azar) para que no se abran grietas en la costura.
  for (let k = 0; k < p.count; k++) { const yy = p.getY(k); if (yy < alto / 2 - .01) { const a = Math.atan2(p.getZ(k), p.getX(k)), f = 1 + .07 * Math.sin(a * 7 + i * 1.3) + (yy < -alto / 2 + .01 ? .06 * Math.sin(a * 14 + i) : 0); p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); p.setY(k, yy + .03 * Math.cos(a * 7 + i)); } }
  g.computeVertexNormals();
  const m = new Mesh(g, verde.clone()); m.material.color.offsetHSL(0, 0, i * .02); m.position.y = y + alto / 2; m.castShadow = true; m.receiveShadow = true; arbol.add(m); return m;
 });
 const radioEn = y => { for (const [rad, alto, y0] of pisos) if (y >= y0 && y <= y0 + alto) return rad * (1 - (y - y0) / alto); return .2; };
 const COL = [0xd62839, 0xf2c14e, 0x3a86ff, 0xe0e0e0, 0xff7aa2, 0x9b5de5];
 const esferas = [];
 for (let i = 0; i < 30; i++) {
  const y = .6 + (i / 30) * 2.15 + (r() - .5) * .1, a = i * 2.39996 + r() * .3, rr = radioEn(y) * .9 + .07;
  const m = new Mesh(new SphereGeometry(.1 + r() * .045, 28, 18), fisico(COL[i % COL.length], { metalness: .7, roughness: .16, clearcoat: 1 }));
  m.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr); m.castShadow = true; arbol.add(m); esferas.push({ m, d: .9 + r() * 1.3 });
 }
 // Foquitos en espiral.
 const nf = 90, foco = new InstancedMesh(new SphereGeometry(.028, 8, 6), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), nf), d = new Object3D();
 const tonos = [0xffd166, 0xff6b6b, 0x7bdff2, 0xb5ff8a, 0xffffff];
 for (let i = 0; i < nf; i++) { const u = i / nf, y = .5 + u * 2.4, a = u * TAU * 5.5, rr = radioEn(y) + .03; d.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr); d.updateMatrix(); foco.setMatrixAt(i, d.matrix); foco.setColorAt(i, new Color(tonos[i % tonos.length])); }
 arbol.add(foco);
 // Destello de cada foquito (sustituye al "bloom").
 const pf = new Float32Array(nf * 3), cf = new Float32Array(nf * 3); const mm = new Vector3();
 for (let i = 0; i < nf; i++) { foco.getMatrixAt(i, d.matrix); mm.setFromMatrixPosition(d.matrix); pf.set([mm.x, mm.y, mm.z], i * 3); }
 const gfx = new BufferGeometry(); gfx.setAttribute("position", new BufferAttribute(pf, 3)); gfx.setAttribute("color", new BufferAttribute(cf, 3).setUsage(DynamicDrawUsage));
 const halos = new Points(gfx, new PointsMaterial({ size: .22, map: ctx.brillo, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending })); arbol.add(halos);
 const estrella = new Mesh(geoEstrella(5, .26, .11, .06), oro({ emissive: 0xffb300, emissiveIntensity: .9 })); estrella.position.y = 3.32; arbol.add(estrella);
 const halo = brillo(ctx, 0xffd27a, 1.6, .9); halo.position.y = 3.32; arbol.add(halo);
 const luzEstrella = new PointLight(0xffc760, 6, 4, 2); luzEstrella.position.y = 3.2; arbol.add(luzEstrella);
 const regalos = [[0xc1121f, 0xf2c14e, .55, [.95, .55]], [0x1d4ed8, 0xe5e7eb, .45, [-.9, .7]], [0x7c3aed, 0xf2c14e, .38, [.2, 1.25]], [0x0f766e, 0xff7aa2, .32, [-.35, -1.1]]].map(([c, l, t, [x, z]], i) => { const g = regalo(ctx, c, l, t); g.position.set(x, 0, z); g.rotation.y = r() * TAU; S.add(g); return g; });
 const copos = particulas(ctx, { n: 320, color: 0xffffff, tam: .07, caja: [9, 7, 7], centro: [0, 2.5, 0], vel: [0, -.35, 0], vaiven: .25, opacidad: .95 }); S.add(copos);
 const ini = ctx.corto ? .45 : 1;
 return {
  radio: 1.75, objetivo: new Vector3(0, 1.6, 0),
  toma: t => ({ az: -.5 + t * .16, el: .14 + .24 * (1 - E.out(fase(t, 0, 2.6 * ini))), dist: 1.4 - .4 * E.inOut(fase(t, 0, 3 * ini)) }),
  paso: t => {
   capas.forEach((m, i) => { const k = E.back(fase(t, .1 * ini + i * .18 * ini, .65 * ini + i * .18 * ini)); m.scale.set(k, k, k); });
   esferas.forEach(({ m, d: dd }) => { m.scale.setScalar(E.back(fase(t, dd * ini, dd * ini + .4))); });
   const enc = fase(t, 1.6 * ini, 2.2 * ini), cc = new Color();
   for (let i = 0; i < nf; i++) { const v = .55 + .45 * Math.sin(t * 4 + i * 1.7); cc.set(tonos[i % tonos.length]).multiplyScalar(enc * (.4 + v)); foco.setColorAt(i, cc); cf.set([cc.r, cc.g, cc.b], i * 3); }
   foco.instanceColor.needsUpdate = true; gfx.attributes.color.needsUpdate = true;
   const ke = E.back(fase(t, 2.1 * ini, 2.7 * ini)); estrella.scale.setScalar(ke); estrella.rotation.y = t * 1.2; halo.material.opacity = ke * (.75 + .25 * Math.sin(t * 3)); luzEstrella.intensity = 6 * ke;
   regalos.forEach((g, i) => { const k = E.rebote(fase(t, (1.2 + i * .25) * ini, (1.9 + i * .25) * ini)); g.position.y = (1 - k) * 2.5; g.visible = t > (1.2 + i * .25) * ini; });
   copos.userData.paso(t);
  }
 };
};
ESCENAS.pino = ESCENAS.navidad;

// Día de Reyes: rosca horneada con ate, cerezas y azúcar, corona de oro con gemas, regalos y la estrella de Belén.
ESCENAS.reyes = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xffe8c4, fuerza: 2.6, pos: [4, 7, 4], cielo: 0xd8ccff, suelo: 0x2a1640, borde: 0xb48cff });
 sueloSombra(ctx); escenario(ctx, 0xffd27a, 3.2, .002, .45);
 const R = 1.25, tubo = .4, aplana = .55;
 const g = new TorusGeometry(R, tubo, 48, 160); const p = g.attributes.position;
 for (let i = 0; i < p.count; i++) { const v = new Vector3().fromBufferAttribute(p, i); const n = 1 + .035 * Math.sin(v.x * 9) * Math.cos(v.y * 11) * Math.sin(v.z * 7); p.setXYZ(i, v.x * n, v.y * n, v.z * n); }
 g.computeVertexNormals(); g.rotateX(-Math.PI / 2); g.scale(1, aplana, 1);
 const pan = textura(512, 128, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "#f0b765"); gr.addColorStop(.5, "#c97a2e"); gr.addColorStop(1, "#a85a1c"); c.fillStyle = gr; c.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${90 + r() * 60},${40 + r() * 30},10,${r() * .18})`; c.beginPath(); c.arc(r() * w, r() * h, r() * 3, 0, TAU); c.fill(); } });
 const rosca = new Mesh(g, estandar(0xffffff, { map: pan, roughness: .62 })); rosca.position.y = tubo * aplana; rosca.castShadow = true; rosca.receiveShadow = true;
 const conjunto = new Group(); conjunto.add(rosca); S.add(conjunto);
 const arriba = (u, v, extra = 0) => new Vector3(Math.cos(u) * (R + Math.cos(v) * tubo), tubo * aplana + Math.sin(v) * tubo * aplana + extra, Math.sin(u) * (R + Math.cos(v) * tubo));
 // Azúcar
 const az = new InstancedMesh(new BoxGeometry(.05, .03, .05), estandar(0xfffaf0, { roughness: .9 }), 380), dd = new Object3D();
 for (let i = 0; i < 380; i++) { dd.position.copy(arriba(r() * TAU, .35 + r() * 2.2, .01)); dd.rotation.set(r() * 3, r() * 3, r() * 3); dd.scale.setScalar(.6 + r()); dd.updateMatrix(); az.setMatrixAt(i, dd.matrix); }
 az.castShadow = true; conjunto.add(az);
 // Ate y cerezas
 const ATE = [0xc62f2f, 0x2e8b3e, 0xef8f1b, 0xc62f2f, 0x2e8b3e, 0xef8f1b, 0xc62f2f, 0x2e8b3e];
 ATE.forEach((c, i) => {
  const a0 = i / ATE.length * TAU;
  const t = new Mesh(new TorusGeometry(R, .07, 10, 30, .42), fisico(c, { roughness: .15, clearcoat: 1, transmission: 0 }));
  t.rotation.x = -Math.PI / 2; t.rotation.z = -a0; t.position.y = tubo * aplana * 2 - .005; t.scale.set(1, 1, .55); t.castShadow = true; conjunto.add(t);
  const ce = new Mesh(new SphereGeometry(.08, 20, 14), fisico(0xb3001b, { roughness: .08, clearcoat: 1 })); ce.position.copy(arriba(a0 + .62, Math.PI / 2, .07)); ce.castShadow = true; conjunto.add(ce);
 });
 // Corona
 const corona = new Group(); corona.position.y = 1.65; S.add(corona);
 const oroM = oro();
 const banda = new Mesh(new CylinderGeometry(.52, .47, .36, 64, 1, true), oroM); banda.material.side = DoubleSide; corona.add(banda);
 const aro = new Mesh(new TorusGeometry(.5, .03, 12, 64), oroM); aro.rotation.x = Math.PI / 2; aro.position.y = -.18; corona.add(aro);
 const aro2 = aro.clone(); aro2.position.y = .18; aro2.scale.setScalar(1.04); corona.add(aro2);
 const GEMAS = [0xe11d48, 0x10b981, 0x3b82f6, 0xa855f7];
 for (let i = 0; i < 8; i++) {
  const a = i / 8 * TAU;
  const pico = new Mesh(new ConeGeometry(.085, .34, 4), oroM); pico.position.set(Math.cos(a) * .52, .35, Math.sin(a) * .52); corona.add(pico);
  const perla = new Mesh(new SphereGeometry(.045, 16, 12), fisico(0xfff8e7, { roughness: .2, clearcoat: 1, sheen: 1 })); perla.position.set(Math.cos(a) * .52, .54, Math.sin(a) * .52); corona.add(perla);
  const gema = new Mesh(new OctahedronGeometry(.07), fisico(GEMAS[i % 4], { roughness: .02, clearcoat: 1, metalness: .1, emissive: GEMAS[i % 4], emissiveIntensity: .25 }));
  gema.position.set(Math.cos(a + TAU / 16) * .51, 0, Math.sin(a + TAU / 16) * .51); gema.scale.set(1, 1.3, .6); gema.lookAt(0, 0, 0); corona.add(gema);
 }
 sombras(corona);
 const luzCorona = new PointLight(0xffe2a0, 5, 4, 2); luzCorona.position.set(0, 2.4, 1); S.add(luzCorona);
 // Regalos de los Reyes
 const regalos = [[0x6d28d9, 0xf2c14e, .5, -1.85, .75], [0x1e40af, 0xf2c14e, .45, 1.85, .6], [0xb91c1c, 0xf2c14e, .42, .2, -1.9]].map(([c, l, t, x, z]) => { const gg = regalo(ctx, c, l, t); gg.position.set(x, 0, z); gg.rotation.y = r() * TAU; S.add(gg); return gg; });
 // Estrella de Belén con estela
 const estrella = new Mesh(geoEstrella(8, .45, .16, .1), oro({ emissive: 0xffb000, emissiveIntensity: .35, roughness: .15 })); S.add(estrella);
 const halo = brillo(ctx, 0xfff0c0, 2.4, .55); S.add(halo);
 const polvo = particulas(ctx, { n: 220, color: 0xffd27a, tam: .06, caja: [8, 5, 6], centro: [0, 2, 0], vel: [0, .12, 0], vaiven: .3, opacidad: .8 }); S.add(polvo);
 const rastro = []; for (let i = 0; i < 24; i++) { const s = brillo(ctx, 0xffe7a8, .5 * (1 - i / 24), .7 * (1 - i / 24)); S.add(s); rastro.push(s); }
 const ruta = t => { const k = E.inOut(fase(t, 0, 3)); return new Vector3(-3.2 + 3.2 * k, 3.3 - .4 * k + Math.sin(k * Math.PI) * .5, -1.5 + .8 * k); };
 return {
  radio: 2.05, objetivo: new Vector3(0, 1.25, 0),
  toma: t => ({ az: .55 - t * .12, el: .5 - .2 * E.out(fase(t, 0, 3)), dist: 1.3 - .3 * E.inOut(fase(t, 0, 3.2)) }),
  paso: t => {
   const kr = E.back(fase(t, .1, .9)); conjunto.scale.setScalar(kr); conjunto.rotation.y = t * .15;
   const kc = E.back(fase(t, 1.4, 2.1)); corona.scale.setScalar(kc); corona.rotation.y = -t * .6; corona.position.y = 1.65 + Math.sin(t * 1.6) * .07 + (1 - kc) * 1.5;
   regalos.forEach((gg, i) => { const k = E.rebote(fase(t, .9 + i * .3, 1.6 + i * .3)); gg.position.y = (1 - k) * 3; gg.visible = t > .9 + i * .3; });
   const pe = ruta(t); estrella.position.copy(pe).add(new Vector3(0, .35, 0)); estrella.lookAt(ctx.camara.position); estrella.rotateZ(t * .6); estrella.rotateY(Math.sin(t * 1.3) * .25);
   halo.position.copy(estrella.position).addScaledVector(ctx.camara.position.clone().sub(estrella.position).normalize(), -.3); halo.material.opacity = .45 + .15 * Math.sin(t * 4);
   rastro.forEach((s, i) => { s.position.copy(ruta(t - i * .045)).add(new Vector3(0, .35, 0)); s.visible = t < 3.6; });
   polvo.userData.paso(t);
  }
 };
};

// San Valentín: corazón de cristal rojo que late, anillo de luz, corazones en órbita y pétalos de rosa.
ESCENAS.valentin = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xffe3ea, fuerza: 2.3, pos: [3, 6, 6], cielo: 0xffd0dc, suelo: 0x3a0a1c, borde: 0xff4f8b });
 sueloSombra(ctx, -1.6, .25); escenario(ctx, 0xff5c8a, 3, -1.598, .5);
 const gc = geoCorazon(1.1);
 const corazon = new Mesh(gc, fisico(0xa8001f, { roughness: .18, metalness: .1, clearcoat: 1, clearcoatRoughness: .03, sheen: .35, sheenColor: new Color(0xff5c8a) }));
 corazon.castShadow = true; S.add(corazon);
 const luzIn = new PointLight(0xff3366, 8, 6, 2); luzIn.position.set(.9, 1.6, -1.2); S.add(luzIn);
 const halo = brillo(ctx, 0xff5c8a, 4.2, .55); halo.position.z = -.6; S.add(halo);
 const anillo = new Mesh(new TorusGeometry(2.3, .018, 12, 160), new MeshBasicMaterial({ color: 0xffb3c8, toneMapped: false })); S.add(anillo);
 const anillo2 = new Mesh(new TorusGeometry(2.6, .01, 8, 160), new MeshBasicMaterial({ color: 0xff7aa2, toneMapped: false, transparent: true, opacity: .7 })); S.add(anillo2);
 const chicos = new InstancedMesh(gc, fisico(0xf4a3b5, { metalness: .85, roughness: .18, clearcoat: 1 }), 22), d = new Object3D();
 const COL = [0xf4a3b5, 0xff4d6d, 0xffd6e0, 0xc9184a]; for (let i = 0; i < 22; i++) chicos.setColorAt(i, new Color(COL[i % 4]));
 chicos.castShadow = true; S.add(chicos);
 // Pétalos curvos
 const gp = new PlaneGeometry(.16, .2, 4, 4); const pp = gp.attributes.position; for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), y = pp.getY(i); pp.setZ(i, -(x * x) * 6 - y * y * 2); } gp.computeVertexNormals();
 const petalos = lluvia(ctx, gp, estandar(0xffffff, { side: DoubleSide, roughness: .5 }), { n: 90, caja: [7, 7, 5], centro: [0, .5, 0], vel: -.45, giro: 1.6, colores: [0xb3001b, 0xd00030, 0xff4d6d, 0x8b0020] }); S.add(petalos);
 const chispas = particulas(ctx, { n: 160, color: 0xffb3c8, tam: .07, caja: [8, 6, 6], centro: [0, .4, 0], vel: [0, .2, 0], vaiven: .3 }); S.add(chispas);
 const latido = t => { const x = (t % 1.1) / 1.1; return Math.exp(-Math.pow((x - .08) / .05, 2)) + .6 * Math.exp(-Math.pow((x - .26) / .06, 2)); };
 return {
  radio: 1.85, objetivo: new Vector3(0, .05, 0),
  toma: t => ({ az: Math.sin(t * .35) * .45, el: .1 + .06 * Math.sin(t * .5), dist: 1.5 - .5 * E.inOut(fase(t, 0, 2.6)) }),
  paso: t => {
   const k = E.back(fase(t, .15, 1.1)), l = t > 1.1 ? latido(t - 1.1) : 0;
   corazon.scale.setScalar(k * (1 + .07 * l)); corazon.rotation.y = Math.sin(t * .8) * .35 + (1 - k) * 3; corazon.position.y = Math.sin(t * 1.2) * .06;
   luzIn.intensity = 5 + 9 * l; halo.material.opacity = (.45 + .35 * l) * k; halo.scale.setScalar(4 + l * .6);
   anillo.rotation.set(1.2 + Math.sin(t * .5) * .15, t * .3, .3); anillo.scale.setScalar(E.out(fase(t, .6, 1.6)));
   anillo2.rotation.set(1.35, -t * .2, -.4); anillo2.scale.setScalar(E.out(fase(t, .8, 1.9)));
   for (let i = 0; i < 22; i++) {
    const a = i / 22 * TAU + t * .55, rr = 2.35 + Math.sin(i * 3.1) * .12, aparece = E.back(fase(t, .8 + i * .05, 1.3 + i * .05));
    d.position.set(Math.cos(a) * rr, Math.sin(a) * rr * .32 + Math.sin(t * 2 + i) * .06, Math.sin(a) * rr * .9);
    d.position.applyEuler(new Euler(.32, 0, .3)); d.rotation.set(0, -a + Math.PI / 2, Math.sin(t + i) * .3); d.scale.setScalar(.15 * aparece * (.8 + .3 * Math.sin(i)));
    d.updateMatrix(); chicos.setMatrixAt(i, d.matrix);
   }
   chicos.instanceMatrix.needsUpdate = true;
   petalos.userData.paso(t); chispas.userData.paso(t);
  }
 };
};

// Pascua: nido con huevos pintados; el del centro se abre y sale un pollito. Mariposas y pasto.
ESCENAS.pascua = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xfff6e5, fuerza: 2.5, pos: [3, 7, 5], cielo: 0xf3e8ff, suelo: 0x3a5a2a, borde: 0xffc6f0 });
 sueloSombra(ctx); escenario(ctx, 0xfff1a8, 3, .002, .4);
 const pasto = new InstancedMesh(new ConeGeometry(.025, .32, 4, 1), estandar(0x5fae4b, { roughness: .8 }), 420), d = new Object3D(), hojas = [];
 for (let i = 0; i < 420; i++) { const a = r() * TAU, rr = 1.25 + r() * 1.6; hojas.push([Math.cos(a) * rr, Math.sin(a) * rr, .6 + r() * .8, r() * TAU, r() * .3]); pasto.setColorAt(i, new Color().setHSL(.27 + r() * .06, .5, .38 + r() * .15)); }
 S.add(pasto);
 // Nido
 const nido = new Group(); S.add(nido);
 const base = new Mesh(new TorusGeometry(1.0, .3, 16, 64), estandar(0x8a5a2b, { roughness: .95 })); base.rotation.x = -Math.PI / 2; base.position.y = .22; base.scale.set(1, 1, .75); nido.add(base);
 const fondo = new Mesh(new CircleGeometry(1.05, 40), estandar(0x7a4c22, { roughness: 1 })); fondo.rotation.x = -Math.PI / 2; fondo.position.y = .06; nido.add(fondo);
 const ramitas = new InstancedMesh(new CylinderGeometry(.012, .012, .5, 5), estandar(0xa47143, { roughness: .9 }), 260);
 for (let i = 0; i < 260; i++) { const u = r() * TAU, v = r() * TAU; d.position.set(Math.cos(u) * (1 + Math.cos(v) * .3), .22 + Math.sin(v) * .22, Math.sin(u) * (1 + Math.cos(v) * .3)); d.rotation.set(r() * 3, r() * 3, r() * 3); d.scale.setScalar(.6 + r() * .8); d.updateMatrix(); ramitas.setMatrixAt(i, d.matrix); ramitas.setColorAt(i, new Color().setHSL(.08 + r() * .03, .5, .3 + r() * .2)); }
 nido.add(ramitas); sombras(nido);
 // Huevos pintados
 const pintura = (fondo, a, b, estilo) => textura(512, 256, (c, w, h) => {
  c.fillStyle = fondo; c.fillRect(0, 0, w, h);
  c.lineWidth = 10; c.strokeStyle = a; c.fillStyle = b;
  if (estilo === 0) { for (let y = 40; y < h; y += 60) { c.beginPath(); for (let x = 0; x <= w; x += 32) c.lineTo(x, y + (x / 32 % 2 ? 16 : -16)); c.stroke(); } for (let i = 0; i < 40; i++) { c.beginPath(); c.arc(r() * w, r() * h, 6, 0, TAU); c.fill(); } }
  if (estilo === 1) { for (let y = 20; y < h; y += 46) { c.fillStyle = y / 46 % 2 ? a : b; c.fillRect(0, y, w, 18); } for (let x = 16; x < w; x += 40) for (let y = 48; y < h; y += 92) { c.fillStyle = "#ffffff"; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.fill(); } }
  if (estilo === 2) { for (let x = 0; x < w; x += 64) for (let y = 0; y < h; y += 64) { c.fillStyle = (x + y) / 64 % 2 ? a : b; c.save(); c.translate(x + 32, y + 32); c.rotate(Math.PI / 4); c.fillRect(-14, -14, 28, 28); c.restore(); } c.strokeStyle = "#ffffff"; c.lineWidth = 6; for (let y = 64; y < h; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } }
 });
 const matHuevo = tex => fisico(0xffffff, { map: tex, roughness: .32, clearcoat: .8 });
 const huevos = [[pintura("#b8e0ff", "#ff8fb1", "#fff3a3", 0), -.62, .1, -.5], [pintura("#ffd6a5", "#9bf6ff", "#caffbf", 1), .65, .05, -.35], [pintura("#e4c1f9", "#a0c4ff", "#ffadad", 2), .1, -.55, .45]].map(([tx, x, z, inc]) => {
  const m = new Mesh(geoHuevo(), matHuevo(tx)); m.position.set(x, .45, z); m.rotation.z = inc; m.castShadow = true; nido.add(m); return m;
 });
 // Huevo del centro (se abre)
 const tc = pintura("#fff3a3", "#ff70a6", "#70d6ff", 1);
 const abajo = new Mesh(geoHuevo(0, .55), matHuevo(tc)); abajo.material.side = DoubleSide;
 const tapa = new Mesh(geoHuevo(.55, 1), matHuevo(tc)); tapa.material.side = DoubleSide;
 const central = new Group(); central.add(abajo, tapa); central.position.y = .55; central.scale.setScalar(1.15); nido.add(central); sombras(central);
 // Pollito
 const pollo = new Group(); central.add(pollo);
 const plumas = estandar(0xffd23f, { roughness: .9 });
 const cuerpo = new Mesh(new SphereGeometry(.26, 32, 24), plumas); cuerpo.scale.set(1, .95, 1); pollo.add(cuerpo);
 const cabeza = new Group(); cabeza.position.y = .3; pollo.add(cabeza);
 cabeza.add(new Mesh(new SphereGeometry(.19, 32, 24), plumas));
 const pico = new Mesh(new ConeGeometry(.05, .12, 16), estandar(0xff8c1a, { roughness: .5 })); pico.rotation.x = Math.PI / 2; pico.position.set(0, -.02, .2); cabeza.add(pico);
 for (const s of [-1, 1]) {
  const ojo = new Mesh(new SphereGeometry(.035, 16, 12), fisico(0x111111, { roughness: .05, clearcoat: 1 })); ojo.position.set(s * .075, .05, .165); cabeza.add(ojo);
  const bri = new Mesh(new SphereGeometry(.01, 8, 6), new MeshBasicMaterial({ color: 0xffffff })); bri.position.set(s * .075 + .012, .065, .195); cabeza.add(bri);
  const meji = new Mesh(new SphereGeometry(.03, 12, 8), estandar(0xff9eb5, { roughness: 1 })); meji.position.set(s * .12, -.03, .13); meji.scale.set(1, .6, .4); cabeza.add(meji);
 }
 for (let i = 0; i < 3; i++) { const cp = new Mesh(new ConeGeometry(.025, .1, 8), plumas); cp.position.set((i - 1) * .04, .2, 0); cp.rotation.z = (i - 1) * -.4; cabeza.add(cp); }
 const alas = [-1, 1].map(s => { const a = new Mesh(new SphereGeometry(.12, 20, 14), plumas); a.scale.set(.45, .9, .8); a.position.set(s * .25, .02, 0); pollo.add(a); return a; });
 sombras(pollo); pollo.scale.setScalar(0);
 const destello = brillo(ctx, 0xfff3a3, 3, 0); destello.position.set(0, 1, 0); S.add(destello);
 const confeti = particulas(ctx, { n: 90, color: 0xffffff, tam: .09, caja: [3, 2.5, 3], centro: [0, 1.4, 0], vel: [0, .5, 0], colores: [0xffadad, 0xfdffb6, 0xcaffbf, 0x9bf6ff, 0xbdb2ff], opacidad: 0 }); S.add(confeti);
 // Mariposas
 const alaMariposa = (c1, c2) => textura(128, 128, (c, w) => { const g = c.createRadialGradient(20, 64, 4, 40, 64, 70); g.addColorStop(0, c2); g.addColorStop(1, c1); c.fillStyle = g; c.beginPath(); c.moveTo(4, 64); c.bezierCurveTo(30, -10, 130, 0, 120, 50); c.bezierCurveTo(115, 70, 70, 66, 60, 66); c.bezierCurveTo(100, 80, 110, 125, 70, 120); c.bezierCurveTo(40, 118, 20, 90, 4, 64); c.fill(); c.fillStyle = "rgba(255,255,255,.85)"; for (const [x, y, rr] of [[95, 32, 7], [80, 100, 6], [104, 52, 4]]) { c.beginPath(); c.arc(x, y, rr, 0, TAU); c.fill(); } });
 const mariposas = [[0xff70a6, "#ff70a6", "#ffd670"], [0x70d6ff, "#4cc9f0", "#caffbf"], [0xbdb2ff, "#9b5de5", "#fee440"]].map(([_, a, b], i) => {
  const g = new Group(), tex = alaMariposa(a, b), mat = new MeshStandardMaterial({ map: tex, transparent: true, alphaTest: .4, side: DoubleSide, roughness: .5 });
  const geo = new PlaneGeometry(.32, .32); geo.translate(.16, 0, 0);
  const der = new Mesh(geo, mat), izq = new Mesh(geo, mat); izq.scale.x = -1;
  const cpo = new Mesh(new CapsuleGeometry(.015, .14, 4, 8), estandar(0x222222)); cpo.rotation.x = Math.PI / 2;
  g.add(der, izq, cpo); g.userData = { der, izq, f: i * 2.1 }; S.add(g); return g;
 });
 return {
  radio: 1.6, objetivo: new Vector3(0, .8, 0),
  toma: t => ({ az: .35 - t * .1, el: .4 - .12 * E.out(fase(t, 0, 3)), dist: 1.4 - .4 * E.inOut(fase(t, 0, 3)) }),
  paso: t => {
   for (let i = 0; i < hojas.length; i++) { const [x, z, h, f, inc] = hojas[i], k = E.out(fase(t, 0, .8)); d.position.set(x, .16 * h * k, z); d.rotation.set(inc + Math.sin(t * 1.5 + f) * .12, f, Math.cos(t * 1.3 + f) * .1); d.scale.set(1, h * k, 1); d.updateMatrix(); pasto.setMatrixAt(i, d.matrix); }
   pasto.instanceMatrix.needsUpdate = true;
   nido.scale.setScalar(E.back(fase(t, .2, 1)));
   huevos.forEach((m, i) => { m.position.y = .45 + (1 - E.rebote(fase(t, .6 + i * .2, 1.3 + i * .2))) * 2.5; });
   const tiembla = fase(t, 1.9, 2.8) * (t < 2.9 ? 1 : 0);
   central.rotation.z = Math.sin(t * 38) * .08 * tiembla; central.position.y = .55 + (1 - E.rebote(fase(t, .9, 1.7))) * 3;
   const ab = E.out(fase(t, 2.9, 3.8));
   tapa.position.set(ab * .9, ab * 1.6 - ab * ab * .9, ab * .3); tapa.rotation.set(ab * 2.2, 0, -ab * 2.8); tapa.scale.setScalar(1 - fase(t, 3.6, 4.2));
   const kp = E.back(fase(t, 3.0, 3.7)); pollo.scale.setScalar(kp); pollo.position.y = .05 + kp * .18 + Math.abs(Math.sin(t * 3)) * .04 * kp;
   cabeza.rotation.y = Math.sin(t * 1.4) * .5; cabeza.rotation.z = Math.sin(t * 2.1) * .12;
   alas.forEach((a, i) => { a.rotation.z = (i ? -1 : 1) * (.25 + Math.max(0, Math.sin(t * 14)) * .5 * fase(t, 3.6, 4)); });
   destello.material.opacity = Math.max(0, 1 - Math.abs(t - 3.05) * 2.2) * .9; destello.scale.setScalar(2 + fase(t, 2.9, 3.5) * 3);
   confeti.material.opacity = fase(t, 2.95, 3.1) * (1 - fase(t, 6, 7.5)) * .95; confeti.userData.paso(t);
   mariposas.forEach((g, i) => { const { der, izq, f } = g.userData, a = t * .5 + f, rr = 1.9 + Math.sin(t * .7 + f) * .3; g.position.set(Math.cos(a) * rr, 1.3 + Math.sin(t * 1.3 + f) * .4 + i * .2, Math.sin(a) * rr); g.rotation.y = -a; const al = Math.sin(t * 16 + f) * 1.1; der.rotation.y = al; izq.rotation.y = -al; g.visible = t > .8 + i * .4; });
  }
 };
};

// Día del Niño: globos brillantes que suben, cubos de juguete que forman NIÑO, rehilete y avión de papel.
ESCENAS.nino = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xfff6e0, fuerza: 2.6, pos: [3, 7, 5], cielo: 0xd6ecff, suelo: 0x1b3358, borde: 0x9fd3ff });
 sueloSombra(ctx); escenario(ctx, 0x8fd3ff, 3.2, .002, .35);
 const gGlobo = new LatheGeometry(perfil(36, t => { const y = t; const rr = .4 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.02)), .75) * (1 - .25 * (1 - t)); return [rr, y * .95]; }), 40);
 const COL = [0xef233c, 0xffd60a, 0x3a86ff, 0x2ec4b6, 0xff7b00, 0x9d4edd, 0xff5d8f, 0x06d6a0, 0xffffff];
 const globos = COL.map((c, i) => {
  const g = new Group();
  const m = new Mesh(gGlobo, fisico(c, { roughness: .18, clearcoat: 1, clearcoatRoughness: .05, sheen: .4, sheenColor: new Color(0xffffff) })); m.castShadow = true; g.add(m);
  const nudo = new Mesh(new ConeGeometry(.05, .07, 12), fisico(c)); nudo.rotation.x = Math.PI; nudo.position.y = -.02; g.add(nudo);
  const pts = []; for (let k = 0; k <= 14; k++) pts.push(new Vector3(0, -k * .12, 0));
  const hilo = new Line(new BufferGeometry().setFromPoints(pts), new LineBasicMaterial({ color: 0xe5e7eb, transparent: true, opacity: .8 })); g.add(hilo);
  const a = i / COL.length * TAU, rr = .45 + (i % 3) * .3;
  g.userData = { hilo, x: Math.cos(a) * rr, z: Math.sin(a) * rr * .7 - .4, y: 2.1 + (i % 4) * .35 + r() * .3, f: r() * TAU, d: i * .12 };
  S.add(g); return g;
 });
 // Cubos con letras
 const cara = (letra, fondo) => textura(256, 256, (c, w) => { c.fillStyle = fondo; c.fillRect(0, 0, w, w); c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 14; c.strokeRect(16, 16, w - 32, w - 32); c.fillStyle = "#ffffff"; c.font = "900 170px 'Arial Rounded MT Bold','Trebuchet MS',system-ui,sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(letra, w / 2, w / 2 + 10); });
 const cubos = [["N", "#ef233c"], ["I", "#3a86ff"], ["Ñ", "#ffbe0b"], ["O", "#2ec4b6"]].map(([l, c], i) => {
  const lisa = cara("", c), conLetra = cara(l, c);
  const mats = [0, 1, 2, 3, 4, 5].map(k => fisico(0xffffff, { map: k === 4 ? conLetra : lisa, roughness: .35, clearcoat: .6 }));
  const m = new Mesh(new BoxGeometry(.5, .5, .5), mats); m.castShadow = true; m.receiveShadow = true;
  m.userData = { x: -.85 + i * .57, z: 1.05, d: .5 + i * .28, rz: (r() - .5) * .25 }; S.add(m); return m;
 });
 // Rehilete
 const rehilete = new Group(); rehilete.position.set(-1.6, 0, .2); S.add(rehilete);
 rehilete.add(barra(new Vector3(0, 0, 0), new Vector3(0, 1.6, 0), .025, estandar(0xd4a373)));
 const aspas = new Group(); aspas.position.set(0, 1.6, .05); rehilete.add(aspas);
 [0xef233c, 0xffd60a, 0x3a86ff, 0x06d6a0].forEach((c, i) => { const s = new Shape(); s.moveTo(0, 0); s.lineTo(.42, .05); s.quadraticCurveTo(.3, .3, 0, .42); s.lineTo(0, 0); const m = new Mesh(new ShapeGeometry(s, 12), fisico(c, { side: DoubleSide, roughness: .3 })); m.rotation.z = i * Math.PI / 2; m.rotation.y = .35; aspas.add(m); });
 aspas.add(new Mesh(new SphereGeometry(.05, 16, 12), fisico(0xffffff)));
 sombras(rehilete);
 // Avión de papel
 const ga = new BufferGeometry(); ga.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, .5, -.35, .02, -.25, 0, -.05, -.2, 0, 0, .5, 0, -.05, -.2, .35, .02, -.25, 0, 0, .5, 0, -.05, -.2, 0, -.16, -.22]), 3)); ga.computeVertexNormals();
 const avion = new Mesh(ga, estandar(0xffffff, { side: DoubleSide, roughness: .7 })); avion.castShadow = true; S.add(avion);
 const conf = new PlaneGeometry(.06, .1);
 const confeti = lluvia(ctx, conf, estandar(0xffffff, { side: DoubleSide, roughness: .5, metalness: .2 }), { n: 140, caja: [7, 6, 5], centro: [0, 2, 0], vel: -.8, giro: 4, colores: COL, desde: 2.1 }); S.add(confeti);
 return {
  radio: 2.25, objetivo: new Vector3(0, 1.35, 0),
  toma: t => ({ az: -.25 + Math.sin(t * .3) * .3, el: .2 + .05 * Math.sin(t * .4), dist: 1.4 - .42 * E.inOut(fase(t, 0, 2.8)) }),
  paso: t => {
   globos.forEach(g => { const { x, z, y, f, d, hilo } = g.userData, k = E.out(fase(t, d, d + 2)); g.position.set(x + Math.sin(t * .9 + f) * .08, -3 + (y + 3) * k + Math.sin(t * 1.4 + f) * .06, z); g.rotation.z = Math.sin(t * 1.1 + f) * .08; const p = hilo.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, Math.sin(t * 2 + f + i * .4) * .025 * i); p.needsUpdate = true; });
   cubos.forEach(m => { const { x, z, d, rz } = m.userData, k = E.rebote(fase(t, d, d + .9)); m.position.set(x, .25 + (1 - k) * 4, z); m.rotation.set(0, (1 - k) * 2, rz * k); m.visible = t > d; });
   aspas.rotation.z = -t * 6; rehilete.scale.setScalar(E.back(fase(t, .3, 1)));
   const a = t * .9; avion.position.set(Math.cos(a) * 2.4, 2.1 + Math.sin(a * 2) * .4, Math.sin(a) * 1.4); avion.lookAt(Math.cos(a + .1) * 2.4, 2.1 + Math.sin((a + .1) * 2) * .4, Math.sin(a + .1) * 1.4); avion.rotateZ(-.5);
   confeti.userData.paso(t);
  }
 };
};

// Día de las Madres: ramo de rosas que florecen, margaritas, nube, papel y moño de satín.
ESCENAS.madres = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xfff0f3, fuerza: 2.4, pos: [3, 7, 6], cielo: 0xffe0ec, suelo: 0x3a1024, borde: 0xff9ec4 });
 sueloSombra(ctx, -.02, .25); escenario(ctx, 0xffa3c6, 2.8, .002, .4);
 const ramo = new Group(); S.add(ramo);
 const gp = new PlaneGeometry(.44, .48, 8, 8); const pp = gp.attributes.position;
 for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), y = pp.getY(i) + .24, v = y / .48, u = x / .22; const ancho = .45 + .55 * Math.sin(Math.PI * Math.min(1, .25 + v * .8)); pp.setXYZ(i, x * ancho, y, -(u * u) * .07 + Math.pow(v, 3) * .06); }
 gp.computeVertexNormals();
 const rosas = [];
 const rosa = (color, pos, tam) => {
  const g = new Group(); g.position.copy(pos); g.scale.setScalar(tam); ramo.add(g);
  const mat = fisico(color, { side: DoubleSide, roughness: .5, clearcoat: .2, sheen: 1, sheenRoughness: .4, sheenColor: new Color(color).offsetHSL(0, 0, .25) });
  const p = []; for (let i = 0; i < 18; i++) { const m = new Mesh(gp, mat); const piv = new Object3D(); piv.rotation.y = i * 2.4; piv.add(m); g.add(piv); m.castShadow = true; p.push({ m, i }); }
  g.lookAt(pos.clone().multiplyScalar(2).add(new Vector3(0, 3, 2))); g.rotateX(Math.PI / 2);
  rosas.push({ g, p, d: r() * .6 });
  ramo.add(barra(new Vector3(0, -1.2, 0), pos, .02, estandar(0x2d6a4f)));
  const hoja = new Mesh(new SphereGeometry(.12, 12, 8), estandar(0x40916c, { roughness: .5 })); hoja.scale.set(.5, .08, 1.3); hoja.position.copy(pos).multiplyScalar(.6).add(new Vector3(0, -.4, 0)); hoja.rotation.set(r(), r() * 3, r()); ramo.add(hoja);
 };
 const ROSAS = [[0xb0103a, [0, 1.12, .1], 1.2], [0xe5384f, [-.5, .9, .22], 1], [0xf25c78, [.5, .93, .18], 1], [0x9d0b30, [-.22, .78, .6], .9], [0xff8fa3, [.26, .76, .6], .9], [0xd81e4a, [-.62, .66, -.25], .85], [0xb0103a, [.62, .68, -.25], .85], [0xe5384f, [0, .98, -.4], .95]];
 ROSAS.forEach(([c, p, tm]) => rosa(c, new Vector3(...p), tm));
 // Margaritas y nube
 const nPet = 4 * 16, mar = new InstancedMesh(new SphereGeometry(1, 10, 6), estandar(0xffffff, { roughness: .6 }), nPet), d = new Object3D();
 const MARG = [[-.75, .95, .35], [.78, .98, .3], [.1, .55, .8], [-.05, 1.3, -.1]];
 MARG.forEach(([x, y, z], f) => { for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; d.position.set(x + Math.cos(a) * .1, y + .02, z + Math.sin(a) * .1); d.rotation.set(0, -a, 0); d.scale.set(.1, .012, .03); d.updateMatrix(); mar.setMatrixAt(f * 16 + k, d.matrix); } const c = new Mesh(new SphereGeometry(.05, 16, 10), estandar(0xffc300, { roughness: .8 })); c.position.set(x, y + .03, z); c.scale.y = .6; ramo.add(c); ramo.add(barra(new Vector3(0, -1.2, 0), new Vector3(x, y, z), .012, estandar(0x2d6a4f))); });
 mar.castShadow = true; ramo.add(mar);
 const nube = new InstancedMesh(new SphereGeometry(.03, 8, 6), estandar(0xffffff, { roughness: .7, emissive: 0xffffff, emissiveIntensity: .15 }), 120);
 for (let i = 0; i < 120; i++) { const a = r() * TAU, rr = .55 + r() * .4, y = .45 + r() * .75; d.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr * .8); d.rotation.set(0, 0, 0); d.scale.setScalar(.6 + r() * .8); d.updateMatrix(); nube.setMatrixAt(i, d.matrix); }
 ramo.add(nube);
 // Papel y moño
 const papelT = textura(256, 256, (c, w) => { c.fillStyle = "#ffe5ec"; c.fillRect(0, 0, w, w); c.fillStyle = "#f2c14e"; for (let x = 8; x < w; x += 32) for (let y = 8; y < w; y += 32) { c.beginPath(); c.arc(x + (y / 32 % 2) * 16, y, 3, 0, TAU); c.fill(); } });
 papelT.wrapS = papelT.wrapT = 1000; papelT.repeat.set(3, 2);
 const papel = new Mesh(new ConeGeometry(.9, 1.9, 48, 1, true), fisico(0xffc9d8, { map: papelT, side: DoubleSide, roughness: .65, clearcoat: .2 })); papel.rotation.x = Math.PI; papel.position.y = -.2; papel.castShadow = true; ramo.add(papel);
 const satin = fisico(0xff4d8d, { roughness: .25, sheen: 1, sheenColor: new Color(0xffc2d9), clearcoat: .8 });
 for (const s of [-1, 1]) { const m = new Mesh(new TorusGeometry(.17, .05, 12, 32), satin); m.position.set(s * .17, -.62, .52); m.rotation.set(0, 0, s * .6); m.scale.set(1, .7, 1.5); ramo.add(m); const cola = new Mesh(new BoxGeometry(.06, .45, .02), satin); cola.position.set(s * .1, -.85, .55); cola.rotation.z = s * .3; ramo.add(cola); }
 const nudo = new Mesh(new SphereGeometry(.07, 16, 12), satin); nudo.position.set(0, -.62, .55); ramo.add(nudo);
 sombras(ramo); ramo.position.y = 1.2;
 const gc = geoCorazon(.8);
 const corazones = lluvia(ctx, gc, fisico(0xf4a3b5, { metalness: .8, roughness: .2, clearcoat: 1 }), { n: 16, caja: [5.5, 6, 3], centro: [0, 1.8, -.8], vel: .35, giro: .8, escala: [.13, .2], colores: [0xf4a3b5, 0xff4d6d, 0xf2c14e] }); S.add(corazones);
 const gpl = new PlaneGeometry(.12, .14, 3, 3); const q = gpl.attributes.position; for (let i = 0; i < q.count; i++) { const x = q.getX(i); q.setZ(i, -x * x * 6); } gpl.computeVertexNormals();
 const petalos = lluvia(ctx, gpl, estandar(0xffffff, { side: DoubleSide }), { n: 60, caja: [7, 6, 5], centro: [0, 1.8, 0], vel: -.35, giro: 1.4, colores: [0xff758f, 0xffb3c1, 0xc9184a] }); S.add(petalos);
 const chispas = particulas(ctx, { n: 140, color: 0xffd6e0, tam: .06, caja: [7, 5, 5], centro: [0, 2, 0], vel: [0, .15, 0], vaiven: .25 }); S.add(chispas);
 return {
  radio: 1.45, objetivo: new Vector3(0, 1.75, 0),
  toma: t => ({ az: -.45 + t * .13, el: .26 + .12 * (1 - E.out(fase(t, 0, 3))), dist: 1.4 - .42 * E.inOut(fase(t, 0, 3)) }),
  paso: t => {
   ramo.scale.setScalar(E.back(fase(t, .1, .9))); ramo.rotation.y = Math.sin(t * .4) * .15;
   rosas.forEach(({ p, d: dd }) => { const flor = E.out(fase(t, .8 + dd, 3.2 + dd)); p.forEach(({ m, i }) => { const abre = .12 + (i / 18) * 1.05 * flor + .05 * Math.sin(t * 1.5 + i) * flor; m.parent.rotation.x = 0; m.rotation.x = -abre; m.scale.setScalar(.35 + .75 * (i / 18) * (.5 + .5 * flor)); }); });
   corazones.userData.paso(t); petalos.userData.paso(t); chispas.userData.paso(t);
  }
 };
};

// Día del Padre: trofeo de oro sobre pedestal de mármol, placa "PAPÁ N.º 1", corbata y reflectores.
ESCENAS.padre = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xfff4e0, fuerza: 1.6, pos: [3, 8, 6], cielo: 0xcfe3ff, suelo: 0x0b1a33, borde: 0x7fb5ff });
 sueloSombra(ctx, 0, .4); escenario(ctx, 0x9fd3ff, 3, .002, .4);
 const foco = new SpotLight(0xfff1d6, 60, 14, .42, .55, 1.6); foco.position.set(0, 6.5, 2.2); foco.target.position.set(0, 1.4, 0); foco.castShadow = true; foco.shadow.mapSize.set(1024, 1024); S.add(foco, foco.target);
 const conoT = textura(64, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "rgba(255,240,200,.55)"); g.addColorStop(1, "rgba(255,240,200,0)"); c.fillStyle = g; c.fillRect(0, 0, w, h); });
 const haces = [[-1.8, -.35], [1.8, .35], [0, 0]].map(([x, inc]) => { const m = new Mesh(new ConeGeometry(1.1, 6, 32, 1, true), new MeshBasicMaterial({ map: conoT, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, opacity: .5 })); m.position.set(x, 3.6, -1.2); m.rotation.z = inc; S.add(m); return m; });
 const trofeo = new Group(); S.add(trofeo);
 const marmol = textura(256, 256, (c, w) => { c.fillStyle = "#15151c"; c.fillRect(0, 0, w, w); c.strokeStyle = "rgba(255,255,255,.12)"; for (let i = 0; i < 14; i++) { c.lineWidth = r() * 2 + .5; c.beginPath(); let x = r() * w, y = 0; c.moveTo(x, y); while (y < w) { x += (r() - .5) * 30; y += 12; c.lineTo(x, y); } c.stroke(); } });
 const pedestal = new Mesh(new BoxGeometry(1.5, .62, 1.5), fisico(0xffffff, { map: marmol, roughness: .18, clearcoat: 1 })); pedestal.position.y = .31; trofeo.add(pedestal);
 const filo = new Mesh(new BoxGeometry(1.56, .05, 1.56), oro()); filo.position.y = .63; trofeo.add(filo);
 const placaT = textura(512, 160, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#f7d774"); g.addColorStop(.5, "#c99a2e"); g.addColorStop(1, "#f7d774"); c.fillStyle = g; c.fillRect(0, 0, w, h); c.strokeStyle = "#7a5a12"; c.lineWidth = 6; c.strokeRect(10, 10, w - 20, h - 20); c.fillStyle = "#4a3608"; c.font = "700 76px Georgia,'Times New Roman',serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("PAPÁ N.º 1", w / 2, h / 2 + 4); });
 const placa = new Mesh(new BoxGeometry(1.05, .32, .02), [0, 0, 0, 0, 0, 0].map((_, k) => k === 4 ? fisico(0xffffff, { map: placaT, metalness: .9, roughness: .3 }) : oro())); placa.position.set(0, .31, .76); trofeo.add(placa);
 const copa = new Mesh(new LatheGeometry([[0, .66], [.48, .66], [.48, .74], [.3, .8], [.12, .95], [.09, 1.25], [.12, 1.42], [.2, 1.5], [.42, 1.66], [.56, 1.95], [.62, 2.32], [.58, 2.34], [.52, 2.0], [.38, 1.72], [0, 1.6]].map(([x, y]) => new Vector2(x, y)), 72), oro({ side: DoubleSide })); trofeo.add(copa);
 for (const s of [-1, 1]) { const asa = new Mesh(new TorusGeometry(.3, .045, 16, 48, Math.PI * 1.1), oro()); asa.position.set(s * .62, 1.98, 0); asa.rotation.z = s > 0 ? -Math.PI * .55 : Math.PI * .45; trofeo.add(asa); }
 const estrella = new Mesh(geoEstrella(5, .2, .085, .05), oro({ emissive: 0xffc94a, emissiveIntensity: .5 })); estrella.position.set(0, 1.95, .58); trofeo.add(estrella);
 sombras(trofeo);
 const halo = brillo(ctx, 0xffe1a0, 3, .45); halo.position.set(0, 2.2, -.4); S.add(halo);
 // Corbata
 const sc = new Shape(); sc.moveTo(-.09, 0); sc.lineTo(.09, 0); sc.lineTo(.06, -.14); sc.lineTo(.17, -.95); sc.lineTo(0, -1.12); sc.lineTo(-.17, -.95); sc.lineTo(-.06, -.14); sc.lineTo(-.09, 0);
 const rayas = textura(256, 256, (c, w) => { c.fillStyle = "#1d3557"; c.fillRect(0, 0, w, w); c.strokeStyle = "#f2c14e"; c.lineWidth = 12; for (let i = -w; i < w * 2; i += 52) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + w, w); c.stroke(); } });
 rayas.wrapS = rayas.wrapT = 1000; rayas.repeat.set(3, 3);
 rayas.repeat.set(4, 4);
 const corbata = new Mesh(new ExtrudeGeometry(sc, { depth: .03, bevelEnabled: true, bevelSize: .015, bevelThickness: .015, bevelSegments: 3 }), fisico(0xffffff, { map: rayas, roughness: .4, clearcoat: .5 }));
 corbata.position.set(1.35, 2.45, .3); corbata.castShadow = true; S.add(corbata);
 const confeti = lluvia(ctx, new PlaneGeometry(.06, .1), oro({ side: DoubleSide, roughness: .25 }), { n: 120, caja: [6, 6, 4], centro: [0, 2.5, 0], vel: -.7, giro: 4, colores: [0xf2c14e, 0xffffff, 0x9fd3ff], desde: 2 }); S.add(confeti);
 const chispas = particulas(ctx, { n: 150, color: 0xffe1a0, tam: .06, caja: [7, 5, 5], centro: [0, 2.2, 0], vel: [0, .15, 0] }); S.add(chispas);
 return {
  radio: 1.65, objetivo: new Vector3(0, 1.4, 0),
  toma: t => ({ az: .5 - t * .14, el: -.02 + .22 * E.out(fase(t, 0, 3)), dist: 1.55 - .45 * E.inOut(fase(t, 0, 3)) }),
  paso: t => {
   const k = E.out(fase(t, 0, 1.3)); trofeo.position.y = -2.5 * (1 - k); trofeo.rotation.y = (1 - k) * 2 + Math.sin(t * .5) * .2;
   foco.intensity = 60 * fase(t, .4, 1.4); haces.forEach((m, i) => { m.material.opacity = .45 * fase(t, .5 + i * .2, 1.3 + i * .2); m.rotation.x = Math.sin(t * .6 + i) * .08; });
   halo.material.opacity = .5 * fase(t, 1, 2);
   estrella.rotation.y = t * 1.5;
   const kc = E.back(fase(t, 1.5, 2.3)); corbata.scale.setScalar(kc * 1.3); corbata.rotation.set(Math.sin(t * 1.2) * .15, -.35 + Math.sin(t * .9) * .55, Math.sin(t * 1.7) * .2);
   confeti.userData.paso(t); chispas.userData.paso(t);
  }
 };
};

// Halloween: calabaza tallada que brilla por dentro, fantasmas, murciélagos, araña, luna y niebla.
ESCENAS.halloween = ctx => {
 const { escena: S, azar: r } = ctx;
 S.fog = new Fog(0x1a0b2e, 6, 16);
 luces(ctx, { clave: 0xc9b8ff, fuerza: 1.5, pos: [-3, 7, 5], cielo: 0x8a6ad0, suelo: 0x1a0a2c, hemi: .7, borde: 0xff8c2a });
 sueloSombra(ctx, 0, .45); escenario(ctx, 0xff7b1a, 2.6, .002, .35);
 // Calabaza: esfera con gajos y la cara tallada en una textura que brilla.
 const gc = new SphereGeometry(1, 96, 64); const p = gc.attributes.position;
 for (let i = 0; i < p.count; i++) { const v = new Vector3().fromBufferAttribute(p, i); const a = Math.atan2(v.z, v.x); const gajo = 1 - .075 * Math.pow(Math.abs(Math.cos(a * 4)), .6); let y = v.y * .78; if (v.y > .75) y -= (v.y - .75) * .55; if (v.y < -.85) y += (-.85 - v.y) * .4; p.setXYZ(i, v.x * gajo, y, v.z * gajo); }
 gc.computeVertexNormals();
 const caraDibujo = (c, w, h, luz) => {
  const x0 = w * .25, ojo = (cx, cy, s) => { c.beginPath(); c.moveTo(cx - s, cy + s * .7); c.lineTo(cx, cy - s * .9); c.lineTo(cx + s, cy + s * .7); c.closePath(); c.fill(); };
  c.fillStyle = luz; ojo(x0 - 62, h * .4, 34); ojo(x0 + 62, h * .4, 34);
  c.beginPath(); c.moveTo(x0, h * .47); c.lineTo(x0 - 16, h * .54); c.lineTo(x0 + 16, h * .54); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(x0 - 105, h * .6); c.quadraticCurveTo(x0, h * .76, x0 + 105, h * .6); c.lineTo(x0 + 78, h * .66); c.lineTo(x0 + 60, h * .62); c.lineTo(x0 + 40, h * .7); c.lineTo(x0 + 18, h * .64); c.lineTo(x0, h * .72); c.lineTo(x0 - 18, h * .64); c.lineTo(x0 - 40, h * .7); c.lineTo(x0 - 60, h * .62); c.lineTo(x0 - 78, h * .66); c.closePath(); c.fill();
 };
 const piel = textura(1024, 512, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, 0); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 ? "#ff8a1f" : "#e8650c"); c.fillStyle = g; c.fillRect(0, 0, w, h); caraDibujo(c, w, h, "#2b0f00"); });
 const fuego = textura(1024, 512, (c, w, h) => { c.fillStyle = "#000"; c.fillRect(0, 0, w, h); c.shadowColor = "#ff8a00"; c.shadowBlur = 6; caraDibujo(c, w, h, "#ffd75e"); });
 const calabaza = new Mesh(gc, estandar(0xffffff, { map: piel, emissiveMap: fuego, emissive: 0xffb347, emissiveIntensity: 1.6, roughness: .55 }));
 calabaza.rotation.y = 0; calabaza.position.y = .78; calabaza.castShadow = true; S.add(calabaza);
 const tallo = new Mesh(new TubeGeometry(new CatmullRomCurve3([new Vector3(0, .5, 0), new Vector3(.03, .68, 0), new Vector3(.14, .82, .02)]), 12, .07, 10), estandar(0x4b5d23, { roughness: .9 })); calabaza.add(tallo);
 const enreda = new Mesh(new TubeGeometry(new CatmullRomCurve3([new Vector3(.1, .62, 0), new Vector3(.4, .62, .2), new Vector3(.55, .52, -.1), new Vector3(.7, .58, .15), new Vector3(.82, .45, .05)]), 40, .015, 6), estandar(0x5c7a2a)); calabaza.add(enreda);
 const luzCara = new PointLight(0xff9a2a, 10, 6, 2); luzCara.position.set(0, .9, 1.6); S.add(luzCara);
 const brilloCara = brillo(ctx, 0xff9a2a, 2.4, .5); brilloCara.position.set(0, .85, 1.05); S.add(brilloCara);
 [[-1.7, .38, .5], [1.75, .3, .8]].forEach(([x, e, z]) => { const m = new Mesh(gc, estandar(0xffffff, { map: piel, roughness: .6 })); m.scale.setScalar(e); m.position.set(x, e * .78, z); m.rotation.y = x > 0 ? -1 : 1; m.castShadow = true; S.add(m); });
 // Fantasmas
 const gf = new LatheGeometry(perfil(30, t => { const y = 1 - t; const rr = t < .35 ? .4 * Math.sin((t / .35) * Math.PI / 2) : .4 + (t - .35) * .18; return [rr, y]; }), 48);
 const pf = gf.attributes.position; for (let i = 0; i < pf.count; i++) { const v = new Vector3().fromBufferAttribute(pf, i); if (v.y < .12) pf.setY(i, v.y + Math.sin(Math.atan2(v.z, v.x) * 7) * .06); } gf.computeVertexNormals();
 const fantasmas = [[-1.4, 1.9, -.6, 0], [1.5, 2.3, -.9, 2.4]].map(([x, y, z, f]) => {
  const g = new Group(); const m = new Mesh(gf, fisico(0xf4f6ff, { roughness: .35, transparent: true, opacity: .9, emissive: 0x8ea8ff, emissiveIntensity: .22, side: DoubleSide })); g.add(m);
  for (const s of [-1, 1]) { const o = new Mesh(new SphereGeometry(.06, 16, 12), new MeshBasicMaterial({ color: 0x111111 })); o.position.set(s * .13, .72, .33); o.scale.set(1, 1.4, .5); g.add(o); }
  const boca = new Mesh(new SphereGeometry(.06, 16, 12), new MeshBasicMaterial({ color: 0x1a1a1a })); boca.position.set(0, .52, .36); boca.scale.set(.8, 1.2, .4); g.add(boca);
  g.position.set(x, y, z); g.scale.setScalar(.75); g.userData = { x, y, z, f }; S.add(g); return g;
 });
 // Murciélagos
 const sa = new Shape(); sa.moveTo(0, 0); sa.quadraticCurveTo(.25, .18, .55, .12); sa.lineTo(.5, .02); sa.quadraticCurveTo(.42, -.02, .4, -.08); sa.quadraticCurveTo(.3, -.03, .25, -.1); sa.quadraticCurveTo(.15, -.04, .1, -.1); sa.quadraticCurveTo(.05, -.02, 0, -.05); sa.lineTo(0, 0);
 const ga = new ShapeGeometry(sa, 10); ga.rotateX(-Math.PI / 2);
 const negro = estandar(0x0d0710, { roughness: .6, side: DoubleSide });
 const murcielagos = [];
 for (let i = 0; i < 9; i++) {
  const g = new Group(); const cuerpo = new Mesh(new SphereGeometry(.06, 12, 8), negro); cuerpo.scale.set(1, .9, 1.5); g.add(cuerpo);
  const alas = [-1, 1].map(s => { const piv = new Object3D(); const m = new Mesh(ga, negro); m.scale.x = s; piv.add(m); g.add(piv); return piv; });
  g.scale.setScalar(.7 + r() * .6); g.userData = { alas, a: r() * TAU, rr: 1.8 + r() * 1.4, y: 2 + r() * 1.6, v: .5 + r() * .5, f: r() * TAU }; S.add(g); murcielagos.push(g);
 }
 // Araña
 const arana = new Group(); S.add(arana);
 const brilloso = fisico(0x111111, { roughness: .2, clearcoat: 1 });
 arana.add(new Mesh(new SphereGeometry(.12, 20, 14), brilloso)); const cab = new Mesh(new SphereGeometry(.07, 16, 12), brilloso); cab.position.set(0, -.12, .05); arana.add(cab);
 for (let i = 0; i < 8; i++) { const s = i < 4 ? -1 : 1, k = i % 4; const curva = new CatmullRomCurve3([new Vector3(0, -.04, 0), new Vector3(s * .2, .06, (k - 1.5) * .07), new Vector3(s * .32, -.12, (k - 1.5) * .12)]); arana.add(new Mesh(new TubeGeometry(curva, 8, .012, 5), brilloso)); }
 const hiloA = new Line(new BufferGeometry().setFromPoints([new Vector3(0, 0, 0), new Vector3(0, 5, 0)]), new LineBasicMaterial({ color: 0xcfd2ff, transparent: true, opacity: .6 })); arana.add(hiloA);
 // Luna
 const lunaT = textura(512, 256, (c, w, h) => { c.fillStyle = "#fff2c4"; c.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(190,170,120,${.15 + r() * .25})`; c.beginPath(); c.arc(r() * w, r() * h, 6 + r() * 22, 0, TAU); c.fill(); } });
 const luna = new Mesh(new SphereGeometry(1.1, 48, 32), new MeshStandardMaterial({ map: lunaT, emissive: 0xfff0c0, emissiveMap: lunaT, emissiveIntensity: .9, fog: false })); luna.position.set(-1.6, 3.7, -7); S.add(luna);
 const lunaHalo = brillo(ctx, 0xfff0c0, 7, .5); lunaHalo.material.fog = false; lunaHalo.position.copy(luna.position); S.add(lunaHalo);
 const niebla = []; for (let i = 0; i < 10; i++) { const s = brillo(ctx, 0x9b7bd6, 3 + r() * 2, .12); s.material.blending = 1; s.position.set((r() - .5) * 7, .2 + r() * .3, (r() - .5) * 4); S.add(s); niebla.push(s); }
 const brasas = particulas(ctx, { n: 120, color: 0xff9a2a, tam: .06, caja: [7, 4, 5], centro: [0, 1.6, 0], vel: [0, .25, 0], vaiven: .35 }); S.add(brasas);
 return {
  radio: 1.85, objetivo: new Vector3(0, 1.35, 0),
  toma: t => ({ az: Math.sin(t * .25) * .3, el: .12 + .1 * (1 - E.out(fase(t, 0, 3))), dist: 1.5 - .5 * E.inOut(fase(t, 0, 3.2)) }),
  paso: t => {
   const k = E.back(fase(t, .1, 1)); calabaza.scale.setScalar(k);
   const parp = .75 + .25 * Math.sin(t * 13) * Math.sin(t * 7.3) + .1 * Math.sin(t * 29), enc = fase(t, .9, 1.6);
   calabaza.material.emissiveIntensity = 1.25 * enc * parp; luzCara.intensity = 12 * enc * parp; brilloCara.material.opacity = .55 * enc * parp;
   fantasmas.forEach(g => { const { x, y, z, f } = g.userData, a = fase(t, 1 + f * .2, 2 + f * .2); g.position.set(x + Math.sin(t * .8 + f) * .3, y + Math.sin(t * 1.6 + f) * .15 - (1 - a) * 1.5, z); g.rotation.y = Math.sin(t * .7 + f) * .5 + (x > 0 ? -.4 : .4); g.children[0].material.opacity = .88 * a; g.visible = a > 0; });
   murcielagos.forEach(g => { const { alas, a, rr, y, v, f } = g.userData, ang = a + t * v; g.position.set(Math.cos(ang) * rr, y + Math.sin(t * 2 + f) * .2, Math.sin(ang) * rr * .6 - .5); g.rotation.y = -ang; const al = Math.sin(t * 18 + f) * .9; alas[0].rotation.z = al; alas[1].rotation.z = -al; g.visible = t > .6; });
   const ba = E.out(fase(t, 1.8, 3.4)); arana.position.set(1.05, 4.8 - ba * 2.2 + Math.sin(t * 2) * .05, .6); arana.rotation.y = Math.sin(t) * .4;
   niebla.forEach((s, i) => { s.position.x += Math.sin(t * .2 + i) * .002; });
   brasas.userData.paso(t);
  }
 };
};

// Día de Muertos: altar de tres niveles con calavera de azúcar, velas encendidas, cempasúchil,
// pan de muerto, papel picado que ondea y luces que suben.
ESCENAS.muertos = ctx => {
 const { escena: S, azar: r } = ctx;
 luces(ctx, { clave: 0xffd9b0, fuerza: 1.4, pos: [3, 7, 6], cielo: 0xd3a6ff, suelo: 0x1a0626, borde: 0xff6fb5 });
 sueloSombra(ctx, 0, .4); escenario(ctx, 0xff9f1c, 3, .002, .4);
 const altar = new Group(); S.add(altar);
 const TELA = [0x5b1a86, 0x7b2cbf, 0x9d4edd], ADORNO = [0xff3d9a, 0xff9f1c, 0x2ec4b6];
 const niveles = [[3.2, 1.6, 0], [2.4, 1.2, .45], [1.6, .9, .9]];
 niveles.forEach(([w, dd, y], i) => {
  const b = new Mesh(new BoxGeometry(w, .45, dd), fisico(TELA[i], { roughness: .7, sheen: 1, sheenColor: new Color(0xff9ee0) })); b.position.set(0, y + .225, -i * .2); altar.add(b);
  const orla = new Mesh(new BoxGeometry(w + .02, .06, .02), fisico(ADORNO[i], { roughness: .4, emissive: ADORNO[i], emissiveIntensity: .25 })); orla.position.set(0, y + .42, -i * .2 + dd / 2 + .01); altar.add(orla);
  const orla2 = orla.clone(); orla2.material = fisico(ADORNO[(i + 1) % 3], { emissive: ADORNO[(i + 1) % 3], emissiveIntensity: .25 }); orla2.position.y = y + .05; altar.add(orla2);
 });
 sombras(altar);
 // Calavera de azúcar con decoración pintada
 const decorar = (c, w, h) => {
  c.fillStyle = "#fbf7f0"; c.fillRect(0, 0, w, h);
  const x0 = w * .25, ex = 74, ey = h * .47, R = 50;
  for (const s of [-1, 1]) {
   const cx = x0 + s * ex;
   for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; c.fillStyle = k % 2 ? "#ff3d9a" : "#2ec4b6"; c.beginPath(); c.arc(cx + Math.cos(a) * (R + 10), ey + Math.sin(a) * (R + 10), 12, 0, TAU); c.fill(); }
   const g = c.createRadialGradient(cx, ey, 4, cx, ey, R); g.addColorStop(0, "#3a0d5c"); g.addColorStop(1, "#120018"); c.fillStyle = g; c.beginPath(); c.arc(cx, ey, R, 0, TAU); c.fill();
   c.fillStyle = "#ffd166"; c.beginPath(); c.arc(cx, ey, 12, 0, TAU); c.fill();
   c.strokeStyle = "#ff9f1c"; c.lineWidth = 5; c.beginPath(); c.arc(x0 + s * 120, h * .62, 18, 0, TAU * .8); c.stroke();
  }
  c.fillStyle = "#ff3d9a"; c.beginPath(); const nx = x0, ny = h * .6; c.moveTo(nx, ny + 22); c.bezierCurveTo(nx - 30, ny, nx - 18, ny - 22, nx, ny - 8); c.bezierCurveTo(nx + 18, ny - 22, nx + 30, ny, nx, ny + 22); c.fill();
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; c.fillStyle = ["#ff9f1c", "#9d4edd", "#2ec4b6", "#ff3d9a"][k % 4]; c.beginPath(); c.ellipse(x0 + Math.cos(a) * 26, h * .25 + Math.sin(a) * 26, 18, 9, a, 0, TAU); c.fill(); }
  c.fillStyle = "#ffd166"; c.beginPath(); c.arc(x0, h * .25, 12, 0, TAU); c.fill();
  c.strokeStyle = "#7b2cbf"; c.lineWidth = 4; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x0, h * .25, 48 + i * 10, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); }
 };
 const craneoT = textura(1024, 512, decorar);
 const dientesT = textura(1024, 512, (c, w, h) => { c.fillStyle = "#fbf7f0"; c.fillRect(0, 0, w, h); const x0 = w * .25; c.strokeStyle = "#3a0d5c"; c.lineWidth = 6; c.beginPath(); c.moveTo(x0 - 95, h * .5); c.quadraticCurveTo(x0, h * .58, x0 + 95, h * .5); c.stroke(); c.lineWidth = 4; for (let i = -4; i <= 4; i++) { c.beginPath(); c.moveTo(x0 + i * 20, h * .44); c.lineTo(x0 + i * 20, h * .6); c.stroke(); } });
 const azucar = o => fisico(0xffffff, { roughness: .45, clearcoat: .7, ...o });
 const calavera = new Group(); calavera.position.set(0, 1.35 + .52, -.35); altar.add(calavera);
 const craneo = new Mesh(new SphereGeometry(.5, 64, 48), azucar({ map: craneoT })); craneo.scale.set(1, 1.03, .92); craneo.rotation.y = 0; calavera.add(craneo);
 const mandibula = new Mesh(new SphereGeometry(.34, 48, 32), azucar({ map: dientesT })); mandibula.scale.set(1, .62, .9); mandibula.position.set(0, -.36, .1); calavera.add(mandibula);
 sombras(calavera);
 // Velas
 const llamaG = new LatheGeometry(perfil(16, t => [Math.sin(Math.PI * t) * .05 * (1 - t * .5), t * .24]), 16);
 const velas = [[-1.3, .45, .55], [1.3, .45, .55], [-.95, .9, .35], [.95, .9, .35], [-.6, 1.35, .05], [.6, 1.35, .05], [-.4, .45, .7], [.4, .45, .7]].map(([x, y, z], i) => {
  const g = new Group(); g.position.set(x, y, z);
  const alto = .3 + (i % 3) * .1; const cera = new Mesh(new CylinderGeometry(.06, .065, alto, 20), fisico(0xfff4e0, { roughness: .5, emissive: 0xff9f40, emissiveIntensity: .08 })); cera.position.y = alto / 2; cera.castShadow = true; g.add(cera);
  const llama = new Mesh(llamaG, new MeshBasicMaterial({ color: 0xffc14d, transparent: true, opacity: .95, blending: AdditiveBlending, depthWrite: false, toneMapped: false })); llama.position.y = alto + .01; g.add(llama);
  const nucleo = new Mesh(llamaG, new MeshBasicMaterial({ color: 0xfff6d6, toneMapped: false })); nucleo.scale.setScalar(.45); nucleo.position.y = alto + .01; g.add(nucleo);
  const h = brillo(ctx, 0xff9f40, .7, .8); h.position.y = alto + .12; g.add(h);
  g.userData = { llama, nucleo, h, f: r() * TAU }; altar.add(g); return g;
 });
 const luzVelas = [new PointLight(0xffa040, 4, 4, 2), new PointLight(0xffa040, 4, 4, 2), new PointLight(0xff8a30, 3, 4, 2)];
 luzVelas[0].position.set(-1, 1.2, .8); luzVelas[1].position.set(1, 1.2, .8); luzVelas[2].position.set(0, 2.2, .6); luzVelas.forEach(l => S.add(l));
 // Cempasúchil
 const flores = [[-1.45, .5, .6], [1.45, .5, .6], [-1.05, .95, .45], [1.05, .95, .45], [-.7, 1.4, .2], [.7, 1.4, .2], [0, .5, .72], [-.15, .95, .5], [.15, .95, .5]];
 const NP = 80, petalo = new InstancedMesh(new SphereGeometry(1, 8, 6), estandar(0xffffff, { roughness: .7 }), flores.length * NP), d = new Object3D(), base = [];
 flores.forEach(([x, y, z], f) => { for (let k = 0; k < NP; k++) { const yy = 1 - (k / (NP - 1)) * 1.3, rr = Math.sqrt(Math.max(0, 1 - yy * yy)), a = k * 2.399; const dir = new Vector3(Math.cos(a) * rr, Math.max(-.3, yy), Math.sin(a) * rr).normalize(); base.push({ c: new Vector3(x, y + .12, z), dir, e: .9 + r() * .3 }); petalo.setColorAt(f * NP + k, new Color().setHSL(.07 + r() * .04, 1, .48 + r() * .08)); } });
 altar.add(petalo); petalo.castShadow = true;
 // Pan de muerto
 const pan = new Group(); pan.position.set(.55, .9 + .45, .15); altar.add(pan);
 const masa = estandar(0xd08a3c, { roughness: .7 }); const bollo = new Mesh(new SphereGeometry(.22, 32, 20), masa); bollo.scale.set(1, .55, 1); pan.add(bollo);
 for (let i = 0; i < 3; i++) { const h = new Mesh(new CapsuleGeometry(.035, .32, 4, 8), masa); h.rotation.set(0, i * Math.PI / 3, Math.PI / 2); h.position.y = .1; pan.add(h); }
 const bolita = new Mesh(new SphereGeometry(.05, 16, 10), masa); bolita.position.y = .15; pan.add(bolita);
 const azT = new InstancedMesh(new BoxGeometry(.012, .012, .012), estandar(0xfff7e6), 120); for (let i = 0; i < 120; i++) { const a = r() * TAU, rr = r() * .2; d.position.set(Math.cos(a) * rr, .12 - rr * rr * 1.5, Math.sin(a) * rr); d.rotation.set(r() * 3, r() * 3, 0); d.scale.setScalar(1); d.updateMatrix(); azT.setMatrixAt(i, d.matrix); } pan.add(azT); sombras(pan);
 // Papel picado
 const PAPEL = ["#ff3d9a", "#ff9f1c", "#7b2cbf", "#2ec4b6", "#ffd166", "#ef233c"];
 const picado = color => { const t = textura(256, 300, (c, w, h) => { c.fillStyle = color; c.fillRect(0, 0, w, h); c.globalCompositeOperation = "destination-out"; for (let x = 0; x < w; x += 32) { c.beginPath(); c.arc(x + 16, h, 16, 0, TAU); c.fill(); } for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; c.beginPath(); c.ellipse(w / 2 + Math.cos(a) * 46, 140 + Math.sin(a) * 46, 22, 10, a, 0, TAU); c.fill(); } c.beginPath(); c.arc(w / 2, 140, 18, 0, TAU); c.fill(); for (let x = 30; x < w; x += 49) { for (const y of [40, 250]) { c.save(); c.translate(x, y); c.rotate(Math.PI / 4); c.fillRect(-9, -9, 18, 18); c.restore(); } } for (let y = 70; y < 230; y += 40) { for (const x of [26, w - 26]) { c.beginPath(); c.arc(x, y, 9, 0, TAU); c.fill(); } } }); return new MeshStandardMaterial({ map: t, transparent: true, alphaTest: .5, side: DoubleSide, roughness: .6, emissive: new Color(color), emissiveIntensity: .25 }); };
 const banderas = [];
 [[3.4, -1.2, 1.2], [3.6, -.4, 1.7]].forEach(([y, z, ancho], fila) => {
  const n = 9, w = .48, sep = (n - 1) * .56;
  const cuerda = new Line(new BufferGeometry().setFromPoints([new Vector3(-sep / 2 - .3, y + .02, z), new Vector3(sep / 2 + .3, y + .02, z)]), new LineBasicMaterial({ color: 0xf4f4f4, transparent: true, opacity: .7 })); S.add(cuerda);
  for (let i = 0; i < n; i++) { const geo = new PlaneGeometry(w, w * 1.17); geo.translate(0, -w * .585, 0); const m = new Mesh(geo, picado(PAPEL[(i + fila * 2) % PAPEL.length])); m.position.set(-sep / 2 + i * .56, y, z); m.userData.f = i * .7 + fila; S.add(m); banderas.push(m); }
 });
 const caminoG = new PlaneGeometry(.12, .16, 2, 2); const caminoP = caminoG.attributes.position; for (let i = 0; i < caminoP.count; i++) { const x = caminoP.getX(i); caminoP.setZ(i, -x * x * 5); } caminoG.computeVertexNormals();
 const camino = new InstancedMesh(caminoG, estandar(0xffffff, { side: DoubleSide, roughness: .7 }), 160);
 for (let i = 0; i < 160; i++) { const u = r(); d.position.set((r() - .5) * .7 + Math.sin(u * 5) * .3, .01, .85 + u * 2.4); d.rotation.set(-Math.PI / 2 + (r() - .5) * .4, 0, r() * TAU); d.scale.setScalar(.8 + r() * .5); d.updateMatrix(); camino.setMatrixAt(i, d.matrix); camino.setColorAt(i, new Color().setHSL(.07 + r() * .04, 1, .5)); }
 S.add(camino);
 const caen = lluvia(ctx, caminoG, estandar(0xffffff, { side: DoubleSide }), { n: 70, caja: [7, 6, 5], centro: [0, 2.2, 0], vel: -.4, giro: 1.5, colores: [0xff8c00, 0xffb300, 0xff6f00] }); S.add(caen);
 const almas = particulas(ctx, { n: 140, color: 0xffd8a8, tam: .07, caja: [7, 5, 5], centro: [0, 2.2, 0], vel: [0, .22, 0], vaiven: .35, colores: [0xffd8a8, 0xff9ee0, 0xfff1c4] }); S.add(almas);
 return {
  radio: 1.95, objetivo: new Vector3(0, 1.6, 0),
  toma: t => ({ az: -.35 + Math.sin(t * .22) * .35, el: .16 + .12 * (1 - E.out(fase(t, 0, 3))), dist: 1.55 - .45 * E.inOut(fase(t, 0, 3.2)) }),
  paso: t => {
   altar.scale.setScalar(E.back(fase(t, .1, .9)));
   calavera.scale.setScalar(E.back(fase(t, 1, 1.7))); calavera.rotation.y = Math.sin(t * .6) * .25;
   velas.forEach((g, i) => { const { llama, nucleo, h, f } = g.userData, enc = fase(t, 1.3 + i * .12, 1.6 + i * .12), fl = 1 + Math.sin(t * 17 + f) * .08 + Math.sin(t * 9 + f * 2) * .06; llama.scale.set(enc * (1 - (fl - 1)), enc * fl, enc); nucleo.scale.setScalar(.45 * enc * fl); h.material.opacity = .8 * enc * fl; llama.rotation.z = Math.sin(t * 6 + f) * .08; });
   luzVelas.forEach((l, i) => { l.intensity = (i < 2 ? 4 : 3) * fase(t, 1.3, 2.2) * (.85 + .15 * Math.sin(t * 13 + i * 2)); });
   const kf = t => E.back(t);
   for (let i = 0; i < base.length; i++) { const f = Math.floor(i / NP), k = kf(fase(t, .8 + f * .1, 1.5 + f * .1)), { c, dir, e } = base[i]; d.position.copy(c).addScaledVector(dir, .14 * k); d.lookAt(c.x + dir.x * 2, c.y + dir.y * 2, c.z + dir.z * 2); d.scale.set(.05 * e * k, .025 * e * k, .085 * e * k); d.updateMatrix(); petalo.setMatrixAt(i, d.matrix); }
   petalo.instanceMatrix.needsUpdate = true;
   pan.scale.setScalar(E.back(fase(t, 1.6, 2.2)));
   banderas.forEach(m => { const f = m.userData.f; m.rotation.x = Math.sin(t * 2.2 + f) * .28 - .1; m.rotation.y = Math.sin(t * 1.3 + f) * .12; m.scale.setScalar(E.back(fase(t, .3 + f * .08, .8 + f * .08))); });
   caen.userData.paso(t); almas.userData.paso(t);
  }
 };
};

// Fuegos artificiales en 3D: cohetes que suben y estallan en esferas de chispas con estela.
function fuegos3D(ctx, { max = 12, n = 150, rastro = 4, colores, zona = { x: [-3.4, 3.4], y: [2.6, 4.6], z: [-3.2, -.6] } }) {
 const r = ctx.azar, N = max * n * rastro, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
 const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage)); g.setAttribute("color", new BufferAttribute(col, 3).setUsage(DynamicDrawUsage));
 const p = new Points(g, new PointsMaterial({ size: .2, map: ctx.brillo, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending })); p.frustumCulled = false;
 const NR = max * 8, rpos = new Float32Array(NR * 3), rcol = new Float32Array(NR * 3);
 const gr = new BufferGeometry(); gr.setAttribute("position", new BufferAttribute(rpos, 3).setUsage(DynamicDrawUsage)); gr.setAttribute("color", new BufferAttribute(rcol, 3).setUsage(DynamicDrawUsage));
 const cohetes = new Points(gr, new PointsMaterial({ size: .14, map: ctx.brillo, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending })); cohetes.frustumCulled = false;
 const grupo = new Group(); grupo.add(p, cohetes);
 const SUBE = .75, VIDA = 2.3, K = 2.3;
 const estallidos = []; for (let i = 0; i < max; i++) { const dirs = new Float32Array(n * 3); for (let k = 0; k < n; k++) { const u = r() * 2 - 1, a = r() * TAU, s = Math.sqrt(1 - u * u), v = .75 + r() * .25; dirs.set([Math.cos(a) * s * v, u * v, Math.sin(a) * s * v], k * 3); } estallidos.push({ t0: -99, o: new Vector3(), c1: new Color(), c2: new Color(), v: 1, dirs }); }
 let siguiente = 0, cada = 1.4, ultimo = -99;
 const lanzar = (t, o = null, retraso = 0) => {
  const e = estallidos[siguiente]; siguiente = (siguiente + 1) % max;
  e.t0 = t + retraso; e.o.copy(o || new Vector3(zona.x[0] + r() * (zona.x[1] - zona.x[0]), zona.y[0] + r() * (zona.y[1] - zona.y[0]), zona.z[0] + r() * (zona.z[1] - zona.z[0])));
  e.c1.set(colores[Math.floor(r() * colores.length)]); e.c2.set(r() < .5 ? colores[Math.floor(r() * colores.length)] : e.c1); e.v = 2.6 + r() * 1.4;
 };
 const c = new Color();
 grupo.userData = {
  lanzar, cada: s => { cada = s; },
  ramo: (t, cuantos = 6) => { for (let i = 0; i < cuantos; i++) lanzar(t, null, i * .12 - SUBE); },
  paso: t => {
   if (cada > 0 && t - ultimo > cada) { ultimo = t; lanzar(t); if (cada < .9 && r() < .5) lanzar(t, null, .2); }
   for (let i = 0; i < max; i++) {
    const e = estallidos[i], a = t - e.t0 - SUBE;
    // cohete subiendo
    for (let k = 0; k < 8; k++) {
     const j = (i * 8 + k) * 3, s = (t - e.t0 - k * .03) / SUBE;
     if (s > 0 && s < 1) { const y = e.o.y - 4.5 * (1 - E.out(s)); rpos.set([e.o.x + Math.sin(s * 9 + i) * .03, y, e.o.z], j); const b = (1 - k / 8) * .9; rcol.set([b, b * .85, b * .6], j); } else rcol.set([0, 0, 0], j);
    }
    for (let k = 0; k < n; k++) {
     const dx = e.dirs[k * 3], dy = e.dirs[k * 3 + 1], dz = e.dirs[k * 3 + 2], cc = k % 2 ? e.c1 : e.c2;
     for (let m = 0; m < rastro; m++) {
      const j = ((i * n + k) * rastro + m) * 3, aa = a - m * .045;
      if (aa <= 0 || aa > VIDA) { col.set([0, 0, 0], j); continue; }
      const d = e.v * (1 - Math.exp(-K * aa)) / K;
      pos.set([e.o.x + dx * d, e.o.y + dy * d - .42 * aa * aa, e.o.z + dz * d], j);
      const f = 1.5 * Math.pow(1 - aa / VIDA, 1.4) * (1 - m / rastro) * (aa < .1 ? 2 : 1) * (.7 + .3 * Math.sin(aa * 40 + k));
      c.copy(cc).multiplyScalar(f); col.set([c.r, c.g, c.b], j);
     }
    }
   }
   g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = gr.attributes.position.needsUpdate = gr.attributes.color.needsUpdate = true;
  }
 };
 return grupo;
}

// Año nuevo: el año en cifras de oro macizo. Modo "cuenta": el año que se va flota mientras corre el
// tiempo; en los últimos 10 segundos salen números gigantes y, al llegar a cero, la última cifra
// gira y cae para dejar entrar la nueva, con destello, onda expansiva y fuegos artificiales.
// Modo "feliz": las cifras del año nuevo llegan volando desde todas partes y se arman.
ESCENAS.anio = (ctx, opc) => {
 const { escena: S, azar: r } = ctx;
 const fuente = new Font(CIFRAS), res = CIFRAS.resolution;
 const nuevo = String(opc.anio || new Date().getFullYear()), viejo = String(+nuevo - 1);
 let modo = opc.modo === "cuenta" ? "cuenta" : "feliz";
 luces(ctx, { clave: 0xfff1d6, fuerza: 1.6, pos: [2, 6, 7], cielo: 0x9fb2ff, suelo: 0x0a0c26, hemi: .35, borde: 0xb48cff });
 const oroM = oro({ roughness: .14, clearcoat: .9, clearcoatRoughness: .06 });
 const TAM = 1.2;
 const geoTexto = (txt, tam = TAM) => { const g = new TextGeometry(txt, { font: fuente, size: tam, depth: .3 * tam, curveSegments: 10, bevelEnabled: true, bevelThickness: .055 * tam, bevelSize: .03 * tam, bevelSegments: 5 }); g.computeBoundingBox(); const b = g.boundingBox; g.translate(-(b.max.x + b.min.x) / 2, -(b.max.y + b.min.y) / 2, -(b.max.z + b.min.z) / 2); return g; };
 const paso_ = Math.max(...[..."0123456789"].map(k => CIFRAS.glyphs[k].ha)) / res * TAM * 1.02;
 const anioG = new Group(); anioG.position.set(0, 1.7, 0); S.add(anioG);
 const xDe = i => (i - 1.5) * paso_;
 const hacer = ch => { const m = new Mesh(geoTexto(ch), oroM); m.castShadow = true; return m; };
 const base = modo === "cuenta" ? viejo : nuevo;
 const cifras = [...base].map((ch, i) => { const m = hacer(ch); m.position.x = xDe(i); anioG.add(m); return { m, i, ch, vuelo: new Vector3((r() - .5) * 14, (r() - .3) * 9, 4 + r() * 6), giro: new Vector3((r() - .5) * 9, (r() - .5) * 9, (r() - .5) * 6) }; });
 // Cifras que cambian al llegar el año (normalmente solo la última).
 const cambian = modo === "cuenta" ? cifras.filter(c => c.ch !== nuevo[c.i]).map(c => { const m = hacer(nuevo[c.i]); m.position.x = xDe(c.i); m.visible = false; anioG.add(m); return { vieja: c, nueva: m }; }) : [];
 // Luz que recorre el oro (brillo que pasa por las cifras).
 const barrido = new PointLight(0xfff4dc, 30, 7, 2); S.add(barrido);
 const flash = new PointLight(0xffe6a8, 0, 14, 1.5); flash.position.set(0, 1.8, 2.5); S.add(flash);
 const destello = brillo(ctx, 0xffe3a0, 9, 0); destello.position.set(0, 1.7, .5); S.add(destello);
 const aura = brillo(ctx, 0xffc861, 6.5, .22); aura.position.set(0, 1.7, -1); S.add(aura);
 const disco = escenario(ctx, 0xffc861, 2.8, .3, .35);
 // Ondas expansivas.
 const ondas = [0, 1, 2].map(i => { const m = new Mesh(new TorusGeometry(1, .02, 8, 128), new MeshBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false })); m.position.set(0, 1.7, 0); S.add(m); return m; });
 let tOnda = -99, fuerzaOnda = 1;
 const fuegos = fuegos3D(ctx, { colores: [0xffd166, 0xffe9a8, 0xff7eb6, 0x8ecbff, 0xc3a6ff, 0xffffff, 0xffb347] }); S.add(fuegos);
 const polvo = particulas(ctx, { n: 260, color: 0xffd98a, tam: .05, caja: [10, 6, 7], centro: [0, 2, -1], vel: [0, .1, 0], vaiven: .35, opacidad: .85 }); S.add(polvo);
 const confeti = lluvia(ctx, new PlaneGeometry(.07, .12), oro({ side: DoubleSide, roughness: .25 }), { n: 160, caja: [8, 7, 5], centro: [0, 2.2, 0], vel: -.75, giro: 4.5, colores: [0xf2c14e, 0xffffff, 0xf7b2c4, 0xc9d6ff], desde: modo === "feliz" ? 1.7 : 1e9 }); S.add(confeti);
 // Números gigantes de los últimos 10 segundos.
 let grande = null, tGrande = -99;
 const matGrande = oro({ roughness: .12, clearcoat: 1, transparent: true, emissive: 0xffa400, emissiveIntensity: .25 });
 let tLlega = modo === "feliz" ? 0 : null, finales = false, tFin = -99;
 const acciones = {
  fuegos: (t, ms) => fuegos.userData.cada(ms / 1000),
  segundo: (t, n) => {
   if (tLlega != null) return; if (!finales) tFin = t; finales = true;
   if (grande) { S.remove(grande); grande.geometry.dispose(); }
   grande = new Mesh(geoTexto(String(n), 1.55), matGrande); grande.position.set(0, 1.85, 1.6); S.add(grande); tGrande = t;
   tOnda = t; fuerzaOnda = .4; fuegos.userData.lanzar(t, null, -.75);
  },
  llegar: t => {
   if (tLlega != null) return; tLlega = t; finales = false;
   if (grande) { S.remove(grande); grande.geometry.dispose(); grande = null; }
   tOnda = t + .35; fuerzaOnda = 1; fuegos.userData.ramo(t + .2, 7); fuegos.userData.cada(.38); confeti.userData.iniciar(t + .3);
  }
 };
 return {
  radio: 2.15, objetivo: new Vector3(0, 1.72, 0), entorno: 1.1, acciones,
  // En los últimos segundos y al llegar el año la cámara se centra; luego vuelve a mecerse.
  toma: t => ({ az: Math.sin(t * .22) * .28 * (1 - (tLlega != null && tLlega > 0 ? 1 - fase(t, tLlega + 2.5, tLlega + 5) : finales ? E.inOut(fase(t, tFin, tFin + .7)) : 0)), el: .08 + Math.sin(t * .3) * .04, dist: (modo === "feliz" && tLlega === 0 ? 1.35 - .3 * E.inOut(fase(t, 0, 2.4)) : 1.08) - (finales ? .06 : 0) }),
  paso: t => {
   const vive = tLlega === 0 ? t : tLlega != null ? t - tLlega : -1;
   // Entrada de las cifras.
   cifras.forEach((c, i) => {
    const { m, vuelo, giro } = c;
    if (modo === "feliz") {
     const k = E.out(fase(t, .15 + i * .22, 1.35 + i * .22));
     m.position.set(xDe(i) + vuelo.x * (1 - k), vuelo.y * (1 - k), vuelo.z * (1 - k));
     m.rotation.set(giro.x * (1 - k), giro.y * (1 - k) + Math.sin(t * 1.1 + i) * .06 * k, giro.z * (1 - k));
    } else {
     const k = E.back(fase(t, .1 + i * .12, .9 + i * .12));
     m.position.set(xDe(i), (1 - k) * -1.5 + Math.sin(t * 1.3 + i * .8) * .05, 0); m.rotation.set(0, Math.sin(t * .9 + i) * .12, 0); m.scale.setScalar(Math.max(.001, k));
    }
   });
   // Cambio de año: la cifra vieja gira hacia atrás y cae; la nueva entra girando desde arriba.
   if (modo === "cuenta") {
    cambian.forEach(({ vieja, nueva }, j) => {
     const a = vive < 0 ? -1 : vive;
     if (a < 0) { nueva.visible = false; return; }
     const ks = E.inOut(fase(a, 0, .55)), ke = E.back(fase(a, .45, 1.15));
     vieja.m.rotation.x = -ks * Math.PI * .9; vieja.m.position.y += -ks * 2.2; vieja.m.position.z = ks * 1.2; vieja.m.visible = ks < 1; vieja.m.scale.setScalar(1 - ks * .6);
     nueva.visible = a > .4; nueva.rotation.set((1 - ke) * Math.PI * 1.2, Math.sin(t * .9 + j) * .12 * ke, 0); nueva.position.set(xDe(vieja.i), (1 - ke) * 2.6, 0); nueva.scale.setScalar(Math.max(.001, ke));
    });
   }
   // Salto de alegría de todo el año al llegar.
   const salto = vive >= 0 ? Math.sin(fase(vive, .9, 1.5) * Math.PI) * .25 : 0;
   const encoge = finales ? .82 : 1;
   anioG.position.y = 1.7 + salto; anioG.position.z = finales ? -1.4 : 0; anioG.scale.setScalar(encoge * (1 + (vive >= 0 ? .1 * E.out(fase(vive, .9, 1.6)) : 0)));
   anioG.rotation.y = Math.sin(t * .35) * .16;
   // Brillo que recorre el oro.
   const ciclo = (t * .45) % 1; barrido.position.set(-4.5 + ciclo * 9, 2.6, 2.2); barrido.intensity = 30 * Math.sin(ciclo * Math.PI);
   // Destello y ondas.
   const fl = vive >= 0 ? Math.max(0, 1 - Math.abs(vive - (tLlega === 0 ? 1.7 : .4)) * 1.6) : 0;
   flash.intensity = 90 * fl; destello.material.opacity = .95 * fl; destello.scale.setScalar(6 + fl * 6);
   const ao = tLlega === 0 ? t - 1.75 : t - tOnda;
   ondas.forEach((o, i) => { const a = ao - i * .14; const v = a > 0 && a < 1.6; o.visible = v; if (v) { const k = E.out(a / 1.6); o.scale.setScalar(.6 + k * 5.5); o.material.opacity = (1 - k) * .85 * (i && fuerzaOnda < 1 ? 0 : fuerzaOnda); o.rotation.set(Math.PI / 2 + Math.sin(i) * .25, 0, i); } });
   aura.material.opacity = .2 + .08 * Math.sin(t * 1.7) + fl * .3;
   disco.material.opacity = .3 + .1 * Math.sin(t * 1.3);
   // Número gigante: entra con fuerza y se va hacia la cámara.
   if (grande) {
    const a = t - tGrande, ke = E.back(fase(a, 0, .3)), kv = fase(a, .62, 1);
    grande.scale.setScalar(Math.max(.001, ke * (1 + kv * .7))); grande.position.z = 1.6 + kv * 2.2; grande.rotation.y = Math.sin(a * 3) * .08;
    grande.material.opacity = 1 - kv; grande.material.transparent = kv > 0; matGrande.emissiveIntensity = .25 + .6 * Math.max(0, 1 - a * 2.5);
   }
   fuegos.userData.paso(t); polvo.userData.paso(t); confeti.userData.paso(t);
  }
 };
};

// Aniversario de la plataforma: la casa de Privada Beteles como constelación en 3D.
// Acto 1: las estrellas vuelan a las esquinas, se trazan las aristas de oro, se encienden las ventanas
// y un cometa recorre el techo. Acto 2: la casa gira despacio. Acto 3: la casa se aleja y sube el
// número de años en oro con onda expansiva y fuegos artificiales.
ESCENAS.aniversario = (ctx, opc) => {
 const { escena: S, azar: r } = ctx;
 const fuente = new Font(CIFRAS);
 const anios = Math.max(1, Math.floor(opc.anios || 1));
 luces(ctx, { clave: 0xfff1d6, fuerza: 1.3, pos: [2, 6, 7], cielo: 0x9fb2ff, suelo: 0x0a0c26, hemi: .3, sombra: false, borde: 0xb48cff });
 const casa = new Group(); S.add(casa);
 const W = 1.15, H = 1.45, D = .8, AP = 2.3, AL = 1.42;
 const P = { // esquinas
  a: [-W, 0, D], b: [W, 0, D], c: [W, H, D], d: [-W, H, D], e: [-W, 0, -D], f: [W, 0, -D], g: [W, H, -D], h: [-W, H, -D],
  i: [-AL, H - .05, D + .08], j: [0, AP, D + .08], k: [AL, H - .05, D + .08], l: [-AL, H - .05, -D - .08], m: [0, AP, -D - .08], n: [AL, H - .05, -D - .08],
  o: [.55, 1.95, -.15], p: [.55, 2.42, -.15], q: [.82, 2.42, -.15], s: [.82, 1.74, -.15],
  t: [-.2, 0, D + .01], u: [-.2, .78, D + .01], v: [.2, .78, D + .01], w: [.2, 0, D + .01]
 };
 const V = k => new Vector3(...P[k]);
 const ARISTAS = ["ab", "bc", "cd", "da", "ef", "fg", "gh", "he", "ae", "bf", "cg", "dh", "ij", "jk", "lm", "mn", "jm", "il", "kn", "op", "pq", "qs", "tu", "uv", "vw"];
 const oroLuz = new MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffc04d, emissiveIntensity: 1.4, metalness: .6, roughness: .3 });
 const aristas = ARISTAS.map(([x, y], i) => { const m = barra(V(x), V(y), .022, oroLuz, 6); m.userData = { largo: m.scale.y, d: i * .055 }; m.scale.y = .0001; casa.add(m); return m; });
 // Volumen: paredes y techo de cristal azul muy tenue.
 const cristal = new MeshPhysicalMaterial({ color: 0x3b3a9e, transparent: true, opacity: .16, roughness: .2, metalness: 0, side: DoubleSide, depthWrite: false });
 const cuerpo = new Mesh(new BoxGeometry(W * 2, H, D * 2), cristal); cuerpo.position.y = H / 2; casa.add(cuerpo);
 const st = new Shape(); st.moveTo(-AL, H - .05); st.lineTo(0, AP); st.lineTo(AL, H - .05); st.lineTo(-AL, H - .05);
 const techo = new Mesh(new ExtrudeGeometry(st, { depth: 2 * D + .16, bevelEnabled: false }), cristal); techo.position.z = -D - .08; casa.add(techo);
 // Estrellas que llegan a cada esquina.
 const esquinas = [...new Set(ARISTAS.join(""))].map(k => V(k));
 const estrellas = esquinas.map((v, i) => { const s = brillo(ctx, 0xfff1c4, .32); const a = r() * TAU, u = r() * 2 - 1; s.userData = { fin: v, ini: new Vector3(Math.cos(a) * 7, 1.4 + u * 4.5, Math.sin(a) * 5), d: i * .04 }; casa.add(s); return s; });
 // Ventanas y puerta que se encienden.
 const VENT = [[-.62, .5], [.62, .5], [-.62, 1.08], [.62, 1.08]];
 const luzVentana = new MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, toneMapped: false });
 const ventanas = VENT.map(([x, y], i) => { const m = new Mesh(new PlaneGeometry(.36, .3), luzVentana.clone()); m.position.set(x, y, D + .012); const g = brillo(ctx, 0xffc861, 1.1, 0); g.position.set(x, y, D + .1); casa.add(m, g); return { m, g, d: 2.3 + i * .25 }; });
 const puerta = new Mesh(new PlaneGeometry(.38, .76), luzVentana.clone()); puerta.position.set(0, .39, D + .012); casa.add(puerta);
 const calidez = new PointLight(0xffb85c, 0, 4, 2); calidez.position.set(0, .8, D + .9); casa.add(calidez);
 // Cometa por el contorno del techo y la fachada.
 const ruta = new CatmullRomCurve3(["i", "j", "k", "c", "b", "a", "d", "i"].map(V), true, "catmullrom", .05);
 const cometa = brillo(ctx, 0xffffff, .5); casa.add(cometa);
 const estela = Array.from({ length: 14 }, (_, i) => { const s = brillo(ctx, 0xffe7a8, .38 * (1 - i / 14), .7 * (1 - i / 14)); casa.add(s); return s; });
 // Luna y cielo.
 const luna = new Mesh(new SphereGeometry(.45, 32, 24), new MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffe9a8, emissiveIntensity: .8 })); luna.position.set(1.9, 2.9, -3); S.add(luna);
 const lunaHalo = brillo(ctx, 0xfff0c0, 2.6, .35); lunaHalo.position.copy(luna.position); S.add(lunaHalo);
 const cielo = particulas(ctx, { n: 260, color: 0xffe3a3, tam: .06, caja: [14, 9, 8], centro: [0, 2.2, -3], vel: [0, 0, 0], vaiven: .05, opacidad: .8 }); S.add(cielo);
 const disco = escenario(ctx, 0x8f8cff, 2.6, .002, .4);
 // Número de años (acto 3).
 const geo = new TextGeometry(String(anios), { font: fuente, size: 1.25, depth: .36, curveSegments: 10, bevelEnabled: true, bevelThickness: .06, bevelSize: .035, bevelSegments: 5 });
 geo.computeBoundingBox(); { const b = geo.boundingBox; geo.translate(-(b.max.x + b.min.x) / 2, -(b.max.y + b.min.y) / 2, -(b.max.z + b.min.z) / 2); }
 const numero = new Mesh(geo, oro({ roughness: .14, clearcoat: .9 })); numero.position.set(0, 1.5, 1.6); numero.visible = false; S.add(numero);
 const barrido = new PointLight(0xfff4dc, 0, 6, 2); S.add(barrido);
 const ondas = [0, 1, 2].map(() => { const m = new Mesh(new TorusGeometry(1, .02, 8, 128), new MeshBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false })); S.add(m); return m; });
 const fuegos = fuegos3D(ctx, { max: 10, colores: [0xffd166, 0xffe9a8, 0xff7eb6, 0x8ecbff, 0xc3a6ff, 0xffffff] }); fuegos.userData.cada(0); S.add(fuegos);
 const confeti = lluvia(ctx, new PlaneGeometry(.07, .12), oro({ side: DoubleSide, roughness: .25 }), { n: 120, caja: [8, 7, 5], centro: [0, 2.4, 0], vel: -.7, giro: 4.5, colores: [0xf2c14e, 0xffffff, 0xc9d6ff], desde: 1e9 }); S.add(confeti);
 let acto = 1, tActo = 0;
 const ir = (t, n) => { if (n <= acto && !(n === 1 && t === 0)) return; acto = n; tActo = t; if (n === 3) { fuegos.userData.ramo(t + .5, 6); fuegos.userData.cada(.6); confeti.userData.iniciar(t + .6); } };
 if ((opc.acto || 1) > 1) ir(0, opc.acto);
 const inicio = acto === 1 ? 0 : -10; // si arranca en el acto 2 o 3, la casa ya está dibujada
 return {
  radio: 1.9, objetivo: new Vector3(0, 1.25, 0), entorno: .9,
  acciones: { acto: (t, n) => ir(t, n), fuegos: (t, ms) => fuegos.userData.cada(acto === 3 ? ms / 1000 : 0) },
  toma: t => {
   // Los actos 2 y 3 tienen más texto abajo: la escena sube.
   const a2 = acto >= 2 ? E.inOut(fase(t, acto === 2 ? tActo : -9, (acto === 2 ? tActo : -9) + 1)) : 0, a3 = acto === 3 ? E.inOut(fase(t, tActo, tActo + 1.4)) : 0;
   return { az: acto >= 2 ? Math.sin(t * .2) * .2 : -.35 + t * .06, el: .12 + .06 * (1 - a3), dist: 1.12 + a2 * .06 + a3 * .14, subir: .13 + a2 * .09 + a3 * .14 };
  },
  paso: t => {
   const tt = t - inicio;
   estrellas.forEach(s => { const { ini, fin, d } = s.userData, k = E.inOut(fase(tt, d, d + 1.3)); s.position.lerpVectors(ini, fin, k); s.material.opacity = .35 + .65 * k * (.75 + .25 * Math.sin(t * 3 + d * 50)); s.scale.setScalar(.32 + .2 * Math.sin(t * 2.4 + d * 40)); });
   aristas.forEach(m => { const { largo, d } = m.userData; m.scale.y = Math.max(.0001, largo * E.out(fase(tt, 1.1 + d, 1.6 + d))); });
   oroLuz.emissiveIntensity = 1.1 + .4 * Math.sin(t * 1.6);
   cristal.opacity = .16 * fase(tt, 2, 3);
   ventanas.forEach(({ m, g, d }) => { const k = fase(tt, d, d + .4); m.material.opacity = k * (.85 + .15 * Math.sin(t * 2 + d)); g.material.opacity = k * .8; });
   puerta.material.opacity = fase(tt, 3.3, 3.7) * .9; calidez.intensity = 4 * fase(tt, 2.3, 3.7);
   const kc = tt > 2.6 ? ((tt - 2.6) / 2.4) % 1 : -1; cometa.visible = kc >= 0;
   if (kc >= 0) { cometa.position.copy(ruta.getPointAt(kc)); estela.forEach((s, i) => { s.visible = true; s.position.copy(ruta.getPointAt(((kc - i * .012) % 1 + 1) % 1)); }); } else estela.forEach(s => { s.visible = false; });
   casa.rotation.y = acto >= 2 ? Math.sin((t - (acto === 2 ? tActo : 0)) * .5) * .6 * (acto === 2 ? fase(t, tActo, tActo + 1) : 1) : 0;
   // Acto 3: la casa se aleja y entra el número.
   const a3 = acto === 3 ? t - tActo : -1;
   const k3 = a3 >= 0 ? E.inOut(fase(a3, 0, 1.2)) : 0;
   casa.position.set(0, k3 * .35, -k3 * 2.4); casa.scale.setScalar(1 - k3 * .3);
   numero.visible = a3 >= 0;
   if (a3 >= 0) { const kn = E.back(fase(a3, .3, 1.2)); numero.position.set(0, -1.6 + kn * 2.85, 1.3); numero.rotation.set(0, (1 - kn) * 4 + Math.sin(t * .8) * .15, 0); numero.scale.setScalar(Math.max(.001, kn)); }
   const ciclo = (t * .45) % 1; barrido.position.set(-3.5 + ciclo * 7, 2.2, 3); barrido.intensity = a3 >= 0 ? 26 * Math.sin(ciclo * Math.PI) : 0;
   ondas.forEach((o, i) => { const a = a3 - 1.1 - i * .14, v = a3 >= 0 && a > 0 && a < 1.6; o.visible = v; if (v) { const k = E.out(a / 1.6); o.position.set(0, 1.25, 1.3); o.scale.setScalar(.5 + k * 5); o.material.opacity = (1 - k) * .8; o.rotation.set(Math.PI / 2 + Math.sin(i) * .25, 0, i); } });
   disco.material.opacity = .35 + .1 * Math.sin(t * 1.3);
   cielo.userData.paso(t); fuegos.userData.paso(t); confeti.userData.paso(t);
  }
 };
};

// ---------------------------------------------------------------- motor
export function soporta3D() {
 try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}
export const escenas = Object.keys(ESCENAS);

// Arma la escena de un tema con un renderizador dado; colocar(t) mueve la cámara y liberar() suelta la memoria.
function construir(renderer, tema, opciones, entorno) {
 const crear = ESCENAS[tema];
 if (!crear) throw new Error("Escena 3D desconocida: " + tema);
 const escena = new Scene();
 escena.environment = entorno; escena.environmentIntensity = .42;
 const camara = new PerspectiveCamera(32, 1, .1, 120);
 const ctx = { escena, camara, renderer, azar: azar(20261228), brillo: texBrillo(), reducido: !!opciones.reducido, corto: !!opciones.corto };
 const s = crear(ctx, opciones);
 if (s.entorno != null) escena.environmentIntensity = s.entorno;
 // El lienzo es transparente sobre la página: los brillos solo suman luz y no tocan la opacidad
 // (con la mezcla aditiva normal, las chispas tenues oscurecían el fondo).
 escena.traverse(o => { for (const m of [].concat(o.material || [])) if (m.blending === AdditiveBlending) Object.assign(m, { blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor }); });
 const pos = new Vector3();
 let subirAplicado = null;
 // Deja libre la parte de abajo para el texto: corre la imagen hacia arriba (la escena puede pedir más).
 const colocar = (t, ancho, alto, { centrada = false } = {}) => {
  s.paso(t);
  const { az, el, dist, subir: sb = .13 } = s.toma(t);
  camara.aspect = ancho / alto;
  const v = centrada ? 0 : Math.round((alto > ancho ? sb + (alto < 700 ? .035 : 0) : sb * .7) * alto);
  const clave = ancho + "x" + alto + ":" + v;
  if (clave !== subirAplicado) { subirAplicado = clave; if (v) camara.setViewOffset(ancho, alto, 0, v, ancho, alto); else camara.clearViewOffset(); camara.updateProjectionMatrix(); }
  const vfov = camara.fov * Math.PI / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * camara.aspect);
  const d = s.radio * (camara.aspect < 1 ? 1.1 : 1) / Math.sin(Math.min(vfov, hfov) / 2) * dist;
  pos.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(d).add(s.objetivo);
  if (escena.fog) { escena.fog.near = d * .9; escena.fog.far = d * 1.9; }
  camara.position.copy(pos); camara.lookAt(s.objetivo);
 };
 const liberar = () => {
  escena.traverse(o => {
   o.geometry?.dispose();
   for (const m of [].concat(o.material || [])) { for (const k of ["map", "emissiveMap"]) m[k]?.dispose(); m.dispose(); }
  });
  ctx.brillo.dispose();
 };
 return { escena, camara, s, colocar, liberar };
}
function nuevoRenderizador(extra = {}) {
 const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance", ...extra });
 renderer.setClearColor(0x000000, 0);
 renderer.outputColorSpace = SRGBColorSpace;
 renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = .98;
 renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
 const pmrem = new PMREMGenerator(renderer), sala = new RoomEnvironment(), entorno = pmrem.fromScene(sala, .04).texture;
 sala.dispose?.();
 return { renderer, entorno, liberar() { entorno.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss(); } };
}

// reducido: una sola imagen fija (para quien pide menos movimiento). fijo: dibuja solo el segundo indicado (pruebas).
export function escena3D(tema, contenedor, opciones = {}) {
 const { reducido = false, fijo = null } = opciones;
 if (!ESCENAS[tema]) throw new Error("Escena 3D desconocida: " + tema);
 const R = nuevoRenderizador(), renderer = R.renderer;
 renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
 const lienzo = renderer.domElement; lienzo.className = "f3-canvas"; lienzo.setAttribute("aria-hidden", "true");
 contenedor.appendChild(lienzo);
 const { escena, camara, s, colocar, liberar } = construir(renderer, tema, opciones, R.entorno);
 let ancho = 0, alto = 0;
 const medir = () => {
  const w = contenedor.clientWidth || innerWidth, h = contenedor.clientHeight || innerHeight;
  if (w === ancho && h === alto) return; ancho = w; alto = h;
  renderer.setSize(w, h, false);
 };
 medir(); addEventListener("resize", medir);
 let tActual = 0;
 const paso = t => {
  tActual = t;
  medir();
  colocar(t, ancho, alto);
  renderer.render(escena, camara);
 };
 let raf = 0, vivo = true; const t0 = performance.now();
 const cuadro = ahora => { if (!vivo) return; raf = requestAnimationFrame(cuadro); if (document.hidden) return; paso((ahora - t0) / 1000); };
 const estatico = fijo != null || reducido;
 if (fijo != null) paso(fijo); else if (reducido) paso(6.5); else raf = requestAnimationFrame(cuadro);
 return {
  lienzo,
  // Acciones de la escena (año nuevo: "segundo", "llegar", "fuegos"). Sin movimiento, se dibuja el resultado.
  accion(nombre, ...args) {
   if (!vivo) return;
   s.acciones?.[nombre]?.(tActual, ...args);
   if (estatico) paso(tActual + (nombre === "fuegos" ? 0 : 8));
  },
  parar() {
   if (!vivo) return; vivo = false; cancelAnimationFrame(raf); removeEventListener("resize", medir);
   liberar(); R.liberar(); lienzo.remove();
  }
 };
}

// Miniaturas para la ventana de Sistema Admin: una foto de cada escena con un solo renderizador
// compartido (se guarda como imagen y el renderizador se libera con liberarMiniaturas()).
let miniR = null;
const miniCache = new Map();
export async function miniatura(tema, opciones = {}, tam = 128) {
 const clave = tema + "|" + JSON.stringify(opciones) + "|" + tam;
 if (miniCache.has(clave)) return miniCache.get(clave);
 if (!miniR) { miniR = nuevoRenderizador({ preserveDrawingBuffer: true, powerPreference: "low-power" }); miniR.renderer.setPixelRatio(1); }
 const { renderer } = miniR;
 renderer.setSize(tam, tam, false);
 const e = construir(renderer, tema, { ...opciones, reducido: true }, miniR.entorno);
 try {
  e.colocar(opciones.t ?? 6, tam, tam, { centrada: true });
  renderer.render(e.escena, e.camara);
  const url = await new Promise(ok => renderer.domElement.toBlob(b => ok(b ? URL.createObjectURL(b) : renderer.domElement.toDataURL()), "image/webp", .88));
  miniCache.set(clave, url);
  return url;
 } finally { e.liberar(); }
}
export function liberarMiniaturas() { miniR?.liberar(); miniR = null; }
