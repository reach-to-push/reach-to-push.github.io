// The training chair and the 12 meshes evaluated for the paper's object-transfer study.
const groups = {
  train: 'Training object',
  chair: 'Unseen chairs',
  other: 'Other unseen objects',
};

// Figure 5, evaluated with the settled chair policy. The chairs are pooled.
const outcomes = [
  ['roxana_round_coffee_table', 'Round table', 156, 200],
  ['wire_computer_cart_a01_01', 'Wire computer cart', 137, 200],
  ['table_trolley_b01_01', 'Table trolley', 127, 200],
  ['chair', 'Chairs (mean of 7)', 815, 1400],
  ['steel_box_truck_a01_01', 'Steel box truck', 113, 200],
  ['anza_large', 'Planter', 99, 200],
];

// Some USD materials export without their original shading. Use muted display
// colors on those surfaces, and retain the texture maps included in the GLBs.
const displayColors = {
  sappington_chair: [[/wood/i, '#986951'], [/leather/i, '#3e4243'], [/metal/i, '#62686b']],
  armchair_chairs: [[/cushions/i, '#b58d49'], [/legs/i, '#4f555a']],
  chair_array: [[/frame/i, '#8d684c'], [/seat/i, '#545856']],
  chair_desk: [[/seat.back/i, '#a98c73'], [/legs|feet/i, '#75848a']],
  sedie_chair: [[/./, '#786759']],
  table_trolley_b01_01: [[/blue/i, '#4b7196'], [/rubber/i, '#494f53'], [/wood/i, '#9a8d73']],
  wire_computer_cart_a01_01: [[/leather|black|rubber/i, '#474f55']],
  steel_box_truck_a01_01: [[/red/i, '#a2554c']],
};

function buildResults(list) {
  return outcomes.map(([id, label, count, total]) => {
    const rate = count / total;
    const z = 1.96;
    const denominator = 1 + z * z / total;
    const midpoint = (rate + z * z / (2 * total)) / denominator;
    const halfWidth = z / denominator * Math.sqrt(rate * (1 - rate) / total + z * z / (4 * total * total));
    const row = document.createElement('li');
    row.className = 'hbar';
    const name = document.createElement('span');
    name.className = 'hbar__name';
    name.textContent = label;
    const track = document.createElement('span');
    track.className = 'hbar__track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'hbar__fill';
    const interval = document.createElement('span');
    interval.className = 'shelf__interval';
    row.style.setProperty('--v', `${100 * rate}%`);
    row.style.setProperty('--lo', `${100 * (midpoint - halfWidth)}%`);
    row.style.setProperty('--hi', `${100 * (midpoint + halfWidth)}%`);
    track.append(fill, interval);
    const value = document.createElement('span');
    value.className = 'hbar__val';
    value.textContent = `${(100 * rate).toFixed(1)}%`;
    row.append(name, track, value);
    list.append(row);
    return { id, row };
  });
}

async function createViewer(stage, state) {
  const [THREE, { OrbitControls }, { GLTFLoader }] = await Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 40);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = Math.PI / 2;
  controls.rotateSpeed = 0.78;

  scene.add(new THREE.HemisphereLight(0xe7eeff, 0x847068, 1.4));
  const key = new THREE.DirectionalLight(0xffedda, 2.9);
  key.position.set(3, 5, 4);
  const fill = new THREE.DirectionalLight(0xa5c8ff, 1.2);
  fill.position.set(-4, 2, 2);
  const rim = new THREE.DirectionalLight(0xd9f6ff, 1.8);
  rim.position.set(0, 3, -4);
  scene.add(key, fill, rim);

  const shadowImage = document.createElement('canvas');
  shadowImage.width = shadowImage.height = 64;
  const ctx = shadowImage.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,.8)');
  gradient.addColorStop(0.48, 'rgba(0,0,0,.42)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(shadowImage),
    transparent: true,
    depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.02;
  shadow.visible = false;
  scene.add(shadow);

  const assets = new GLTFLoader();
  let model;
  let radius = 1;
  let generation = 0;
  let frame;

  function render() {
    if (!model || frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      renderer.render(scene, camera);
    });
  }

  function fitCamera() {
    const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    const distance = radius / Math.sin(Math.min(vertical, horizontal)) * 1.16;
    const direction = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(direction, distance);
    controls.update();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (model) fitCamera();
    render();
  }

  controls.addEventListener('change', render);
  const sizeObserver = new ResizeObserver(resize);
  sizeObserver.observe(stage);
  resize();

  stage.addEventListener('keydown', (event) => {
    if (!model || event.altKey || event.ctrlKey || event.metaKey) return;
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const orbit = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    orbit.theta += step[0] * Math.PI / 12;
    orbit.phi = THREE.MathUtils.clamp(
      orbit.phi + step[1] * Math.PI / 18,
      controls.minPolarAngle,
      controls.maxPolarAngle,
    );
    camera.position.setFromSpherical(orbit).add(controls.target);
    controls.update();
  });

  function release(root) {
    const resources = new Set();
    root.traverse((node) => {
      if (!node.isMesh) return;
      resources.add(node.geometry);
      for (const material of [node.material].flat()) {
        resources.add(material);
        for (const value of Object.values(material)) {
          if (value?.isTexture) resources.add(value);
        }
      }
    });
    for (const resource of resources) {
      if (resource.isTexture) resource.source.data?.close?.();
      resource.dispose();
    }
  }

  return async (object) => {
    const current = ++generation;
    state('loading', `Loading ${object.label}…`);
    try {
      const modelURL = new URL(`../objects/${object.id}.glb`, import.meta.url);
      const gltf = await assets.loadAsync(modelURL.href);
      const source = gltf.scene;
      if (current !== generation) {
        release(source);
        return;
      }

      const box = new THREE.Box3().setFromObject(source, true);
      const dimensions = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const scale = 1.65 / Math.max(dimensions.x, dimensions.y, dimensions.z);
      const colors = displayColors[object.id] || [];
      source.traverse((node) => {
        if (!node.isMesh) return;
        for (const material of [node.material].flat()) {
          if (!material.color || material.map || material.roughnessMap) continue;
          const override = colors.find(([pattern]) => pattern.test(material.name));
          material.color.set(override?.[1] || '#818e94');
        }
      });

      if (model) {
        scene.remove(model);
        release(model);
      }
      model = new THREE.Group();
      source.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
      model.add(source);
      model.scale.setScalar(scale);
      scene.add(model);
      shadow.scale.set(1.55 * scale * dimensions.x, 1.55 * scale * dimensions.z, 1);
      shadow.visible = true;

      radius = dimensions.length() * scale / 2;
      controls.target.set(0, dimensions.y * scale / 2, 0);
      camera.position.copy(controls.target).add(new THREE.Vector3(1.2, 0.68, 1.7));
      fitCamera();
      render();
      state('ready', `${object.label} is ready to rotate.`);
    } catch (error) {
      if (current !== generation) return;
      console.warn('Could not load the object model.', error);
      state('unavailable', `Could not load ${object.label}. Select it again to retry.`);
    }
  };
}

function setUpShelf(root) {
  const stage = root.querySelector('[data-shelf-view]');
  const status = root.querySelector('[data-shelf-status]');
  const name = root.querySelector('[data-shelf-name]');
  const meta = root.querySelector('[data-shelf-meta]');
  const list = root.querySelector('[data-shelf-list]');
  const chart = root.querySelector('[data-shelf-bars]');
  const rows = chart.children.length ? [] : buildResults(chart);
  let viewer;

  function setState(state, message) {
    stage.dataset.state = state;
    stage.tabIndex = state === 'ready' ? 0 : -1;
    status.textContent = message;
  }

  async function start() {
    setState('loading', 'Loading object gallery…');
    const dataURL = new URL('../objects/objects.json', import.meta.url);
    const response = await fetch(dataURL);
    if (!response.ok) throw new Error(`Object catalog: ${response.status}`);
    const objects = await response.json();
    const choices = [];
    let selected;
    let selectionVersion = 0;

    function select(index) {
      const object = objects[index];
      if (selected === index && stage.dataset.state !== 'unavailable') return;
      selected = index;
      const version = ++selectionVersion;
      choices.forEach((button, i) => {
        button.setAttribute('aria-checked', String(i === selected));
        button.tabIndex = i === selected ? 0 : -1;
      });
      for (const { id, row } of rows) {
        row.classList.toggle('is-selected', id === object.id || id === object.group);
      }
      name.textContent = object.label;
      meta.textContent = object.group === 'train' ? 'Seen in training' : 'Unseen in training';
      setState('loading', `Loading ${object.label}…`);
      viewer ??= createViewer(stage, setState).catch((error) => {
        console.warn('Could not start the 3D object viewer.', error);
        return null;
      });
      viewer.then((show) => {
        if (version !== selectionVersion) return;
        if (show) show(object);
        else setState('unavailable', '3D viewer unavailable in this browser.');
      });
    }

    for (const [group, label] of Object.entries(groups)) {
      const heading = document.createElement('h3');
      heading.className = 'shelf__group-label';
      heading.textContent = label;
      const options = document.createElement('div');
      options.className = 'shelf__options';
      for (const [index, object] of objects.entries()) {
        if (object.group !== group) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.textContent = object.label;
        button.addEventListener('click', () => select(index));
        options.append(button);
        choices[index] = button;
      }
      list.append(heading, options);
    }

    list.addEventListener('keydown', (event) => {
      const index = choices.indexOf(event.target);
      if (index < 0) return;
      const destinations = {
        ArrowLeft: (index - 1 + choices.length) % choices.length,
        ArrowUp: (index - 1 + choices.length) % choices.length,
        ArrowRight: (index + 1) % choices.length,
        ArrowDown: (index + 1) % choices.length,
        Home: 0,
        End: choices.length - 1,
      };
      const next = destinations[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(next);
      choices[next].focus();
    });

    select(0);
  }

  function initialize() {
    start().catch((error) => {
      console.warn('Could not load the object gallery.', error);
      setState('unavailable', 'The 3D object gallery could not load.');
    });
  }

  if ('IntersectionObserver' in window) {
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      initialize();
    }, { rootMargin: '300px 0px' });
    near.observe(root);
  } else {
    initialize();
  }
}

const shelf = document.querySelector('[data-shelf]');
if (shelf) setUpShelf(shelf);
