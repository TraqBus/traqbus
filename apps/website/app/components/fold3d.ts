// The hero letter unfolding along its two creases, in three.js. Loaded on demand (desktop, motion
// allowed) after first paint. Draws two paper panels that swing out from behind the address panel,
// then resolves to exactly the flat paper the DOM shows, so the hand-over is seamless.
import type { Texture } from 'three';

const PAPER = '#f3f6f9';
const BACK = '#86aed8';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export async function unfold(letter: HTMLElement, hingeX: number): Promise<void> {
  const THREE = await import('three');
  const W = letter.clientWidth;
  const H = letter.clientHeight;
  const pw = (W - hingeX) / 2;

  const canvas = document.createElement('canvas');
  canvas.className = 'fold3d';
  canvas.setAttribute('aria-hidden', 'true');
  letter.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const fov = 28;
  const dist = H / 2 / Math.tan((fov * Math.PI) / 360);
  const camera = new THREE.PerspectiveCamera(fov, W / H, 1, dist * 4);
  camera.position.set(W / 2, -H / 2, dist);
  camera.lookAt(W / 2, -H / 2, 0);

  const paperTex = (w: number, crease: boolean): Texture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = Math.round((256 * H) / w);
    const g = c.getContext('2d')!;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, c.width, c.height);
    if (crease) {
      const grad = g.createLinearGradient(0, 0, 6, 0);
      grad.addColorStop(0, 'rgba(20,33,74,0.10)');
      grad.addColorStop(1, 'rgba(20,33,74,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 6, c.height);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  const panel = (crease: boolean) => {
    const geo = new THREE.PlaneGeometry(pw, H);
    geo.translate(pw / 2, -H / 2, 0);
    const front = new THREE.MeshBasicMaterial({ map: paperTex(pw, crease), side: THREE.FrontSide });
    const back = new THREE.MeshBasicMaterial({ color: BACK, side: THREE.BackSide });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, front), new THREE.Mesh(geo, back));
    return { group, front, back, geo };
  };

  const scene = new THREE.Scene();
  const a = panel(true);
  const b = panel(true);
  a.group.position.set(hingeX, 0, 0);
  b.group.position.set(pw, 0, 0);
  a.group.add(b.group);
  scene.add(a.group);

  // Light falls from the upper left: a panel turned away from it darkens, flat paper is untouched.
  const shade = (angle: number) => 0.74 + 0.26 * Math.abs(Math.cos(angle));

  const DUR = 1500;
  await new Promise<void>(resolve => {
    const start = performance.now();
    const frame = (now: number) => {
      const t = now - start;
      const pa = ease(clamp01(t / 1000));
      const pb = ease(clamp01((t - 420) / 1080));
      const ra = Math.PI * (1 - pa);
      const rb = Math.PI * (1 - pb);
      a.group.rotation.y = ra;
      b.group.rotation.y = rb;
      a.front.color.setScalar(shade(ra));
      a.back.color.set(BACK).multiplyScalar(shade(ra));
      b.front.color.setScalar(shade(ra + rb));
      b.back.color.set(BACK).multiplyScalar(shade(ra + rb));
      renderer.render(scene, camera);
      if (t < DUR) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });

  // Hand over to the DOM letter, then free the GPU.
  canvas.classList.add('done');
  setTimeout(() => {
    for (const p of [a, b]) { p.geo.dispose(); p.front.map?.dispose(); p.front.dispose(); p.back.dispose(); }
    renderer.dispose();
    canvas.remove();
  }, 400);
}
