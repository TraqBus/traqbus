// Renders a scene as premultiplied light: many single lights, each with a hard shadow, averaged.
// Shadows come out soft and corners darken, and the ground is transparent apart from its shadow.
import { T } from './kit.mjs';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
export async function fonts(list) { for (const [n, u] of list) { const f = new FontFace(n, `url(${u})`, { weight: '100 800' }); await f.load(); document.fonts.add(f); } }
export function oblique(w, h, { elev = 0.32, shear = 0.3, cx = 0, cy = 0 } = {}) {
  const c = new T.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 120), d = 50; c.position.set(cx, Math.sin(elev) * d, Math.cos(elev) * d); c.rotation.x = -elev; c.updateMatrixWorld(); c.updateProjectionMatrix();
  const P = c.projectionMatrix.clone(), V = c.matrixWorldInverse, S = new T.Matrix4().set(1, 0, -shear, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), up = new T.Matrix4().makeTranslation(0, -cy, 0);
  c.projectionMatrix.copy(P).multiply(up).multiply(V).multiply(S).multiply(V.clone().invert()); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.userData.fixed = true; return c;
}
export function persp(pos, at, fov, aspect) { const c = new T.PerspectiveCamera(fov, aspect, 0.5, 200); c.position.set(...pos); c.lookAt(...at); c.updateMatrixWorld(); return c; }
let R;
export async function shoot({ root, cam, W, H, hide = null, ground = true, bounds = 20, centre = [0, 0, 0], sun = [-0.5, 0.95, 0.85], N = 160, tile = 2048, map = 4096 }) {
  R ??= new T.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false }); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.setClearColor(0, 0);
  const s = new T.Scene(); s.add(root); if (ground) { const p = new T.Mesh(new T.PlaneGeometry(400, 400), new T.ShadowMaterial({ opacity: 1, color: '#0a1230' })); p.rotation.x = -Math.PI / 2; p.receiveShadow = true; p.renderOrder = -1; s.add(p); }
  // layers: things in "hide" still cast shadows but are not drawn
  if (hide) hide.forEach(o => o.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.colorWrite = false; m.material.depthWrite = false; } }));
  const L = new T.DirectionalLight('#fff', 1), amb = new T.AmbientLight('#dfe6f6', 0.6); s.add(L, L.target, amb); L.castShadow = true; L.shadow.mapSize.set(map, map); Object.assign(L.shadow.camera, { left: -bounds, right: bounds, top: bounds, bottom: -bounds, near: 1, far: 160 }); L.shadow.bias = -0.0006; L.shadow.normalBias = 0.025; L.target.position.set(...centre);
  const out = document.createElement('canvas'); out.width = W; out.height = H; const ox = out.getContext('2d');
  const rt = { type: T.FloatType, colorSpace: T.LinearSRGBColorSpace };
  const add = new FullScreenQuad(new T.ShaderMaterial({ uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D t;uniform float k;void main(){vec4 c=texture2D(t,u);gl_FragColor=vec4(c.rgb,c.a)*k;}', blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
  const fin = new FullScreenQuad(new T.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: add.material.vertexShader, fragmentShader: 'varying vec2 u;uniform sampler2D t;void main(){vec4 c=texture2D(t,u);float a=clamp(c.a,0.,1.);vec3 l=a>.001?c.rgb/a:vec3(0.);l=l/(1.+max(l-.82,0.)*.75);l=mix(1.055*pow(max(l,0.),vec3(1./2.4))-.055,12.92*l,step(l,vec3(.0031308)));gl_FragColor=vec4(l,a*smoothstep(.03,.2,a));}', blending: T.NoBlending, depthTest: false, depthWrite: false, toneMapped: false }));
  const sunDir = new T.Vector3(...sun).normalize(), nSun = Math.round(N * 0.35), nSky = N - nSun;
  for (let ty = 0; ty < H; ty += tile) for (let tx = 0; tx < W; tx += tile) {
    const w = Math.min(tile, W - tx), h = Math.min(tile, H - ty); R.setSize(w, h, false); const a = new T.WebGLRenderTarget(w, h, rt), b = new T.WebGLRenderTarget(w, h, rt); R.autoClear = false; R.setRenderTarget(b); R.clear();
    for (let i = 0; i < N; i++) {
      const isSun = i < nSun, u = halton(i + 1, 2), v = halton(i + 1, 3), d = new T.Vector3();
      if (isSun) d.copy(sunDir).add(new T.Vector3(u - 0.5, (u * 7 % 1) - 0.5, v - 0.5).multiplyScalar(0.085)).normalize(); else { const r = Math.sqrt(u) * 0.985, f = v * 6.2832; d.set(r * Math.cos(f), Math.sqrt(1 - r * r), r * Math.sin(f)); }
      const wgt = isSun ? 0.56 / nSun : 0.44 / nSky; L.color.set(isSun ? '#fff3df' : '#dde6ff'); L.intensity = isSun ? 6.2 : 3.4 / Math.max(d.y, 0.25) * 0.75; L.position.copy(L.target.position).addScaledVector(d, 70);
      const jx = halton(i + 1, 5) - 0.5, jy = halton(i + 1, 7) - 0.5, full = cam.projectionMatrix.clone(), fi = cam.projectionMatrixInverse.clone();
      const sx = W / w, sy = H / h, ccx = (2 * (tx + w / 2 + jx) / W - 1), ccy = 1 - 2 * (ty + h / 2 + jy) / H;
      cam.projectionMatrix.premultiply(new T.Matrix4().set(sx, 0, 0, -ccx * sx, 0, sy, 0, -ccy * sy, 0, 0, 1, 0, 0, 0, 0, 1)); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      R.setRenderTarget(a); R.clear(); R.render(s, cam); cam.projectionMatrix.copy(full); cam.projectionMatrixInverse.copy(fi);
      add.material.uniforms.t.value = a.texture; add.material.uniforms.k.value = wgt; R.setRenderTarget(b); add.render(R);
    }
    fin.material.uniforms.t.value = b.texture; R.setRenderTarget(null); R.clear(); fin.render(R); ox.drawImage(R.domElement, tx, ty); a.dispose(); b.dispose();
  }
  return out.toDataURL('image/png');
}
