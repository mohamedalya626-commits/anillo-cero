// Iconos del inventario: cada modelo 3D se dibuja una vez, de perfil, en un
// lienzo pequeño con fondo transparente. No hacen falta imágenes aparte.
import * as THREE from 'three';

const ICONS = {
  rifle: 'gun_rifle', shotgun: 'gun_shotgun', smg: 'gun_smg', sniper: 'gun_sniper',
  shield: 'pickup_shield', med: 'pickup_med',
};

export function makeIcons(assets, size = 128) {
  const out = {};
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return out; // sin segundo contexto gráfico: los huecos muestran solo el número
  }
  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(2, 3, 4);
  scene.add(key);
  const camera = new THREE.OrthographicCamera(-0.56, 0.56, 0.56, -0.56, 0.1, 10);
  for (const [id, name] of Object.entries(ICONS)) {
    const model = assets.model(name);
    if (!model) continue;
    const group = new THREE.Group(), s = model.size, k = 1 / Math.max(s.x, s.y, s.z);
    for (const p of model.parts) {
      const mesh = new THREE.Mesh(p.geometry, p.material);
      mesh.scale.set(s.x * k, s.y * k, s.z * k);
      mesh.position.y = -s.y * k / 2;
      group.add(mesh);
    }
    // Las armas se ven de perfil con el cañón a la derecha; el resto, en tres cuartos.
    const gun = name.startsWith('gun_');
    camera.position.set(gun ? 3 : 1.8, gun ? 0.25 : 1.2, gun ? 0.5 : 2.4);
    camera.lookAt(0, 0, 0);
    scene.add(group);
    renderer.render(scene, camera);
    out[id] = renderer.domElement.toDataURL('image/png');
    scene.remove(group);
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
