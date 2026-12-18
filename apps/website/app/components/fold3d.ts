// The hero letter unfolding along its two creases, in three.js. Loaded on demand (desktop, motion
// allowed) after first paint, over a letter that is already open and readable: the two flaps are
// drawn as translucent ink-blue shadows swinging out from the crease and settling flat, where they
// vanish. Nothing on the page is ever hidden by it.

// Read from the page's tokens so a palette swap reaches the 3D paper too.
const token = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export async function unfold(letter: HTMLElement, hingeX: number, onStart: () => void = () => undefined): Promise<void> {
  const THREE = await import('three');
  const INK = token('--ground', '#1d3f94');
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

  const panel = () => {
    const geo = new THREE.PlaneGeometry(pw, H);
    geo.translate(pw / 2, -H / 2, 0);
    const mat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, mat));
    return { group, mat, geo };
  };

  const scene = new THREE.Scene();
  const a = panel();
  const b = panel();
  a.group.position.set(hingeX, 0, 0);
  b.group.position.set(pw, 0, 0);
  a.group.add(b.group);
  scene.add(a.group);

  // A flap standing up off the page casts the most shadow; folded away or lying flat, none.
  const shadow = (angle: number) => 0.3 * Math.abs(Math.sin(angle));

  const DUR = 1300;
  await new Promise<void>(resolve => {
    const start = performance.now();
    let started = false;
    const frame = (now: number) => {
      const t = now - start;
      const pa = ease(clamp01(t / 850));
      const pb = ease(clamp01((t - 350) / 950));
      const ra = Math.PI * (1 - pa);
      const rb = Math.PI * (1 - pb);
      a.group.rotation.y = ra;
      b.group.rotation.y = rb;
      a.mat.opacity = shadow(ra);
      b.mat.opacity = shadow(ra + rb);
      renderer.render(scene, camera);
      if (!started) { started = true; onStart(); }
      if (t < DUR) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });

  // Hand over to the DOM letter, then free the GPU.
  canvas.classList.add('done');
  setTimeout(() => {
    for (const p of [a, b]) { p.geo.dispose(); p.mat.dispose(); }
    renderer.dispose();
    canvas.remove();
  }, 400);
}
