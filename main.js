import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js';
import { FilmPass } from 'three/addons/postprocessing/FilmPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { startDialogue, hideInstructions, showInstructions, gameState, initAudio, addKnowledge, toggleJournal, collectResource } from './interaction.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

// --- Scene Setup ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd4a373); // Warm desert sky
scene.fog = new THREE.Fog(0xd4a373, 10, 50);

// Dynamic Environment (Day/Night)
let targetSkyColor = new THREE.Color(0xd4a373);
document.addEventListener('environmentChange', (e) => {
    if(e.detail === 'dark') {
        targetSkyColor.setHex(0x1a0f14); // Very dark, bloody night
        dirLight.color.setHex(0xff3333); // Red moon
        dirLight.intensity = 0.5;
        scene.fog.color.setHex(0x1a0f14);
    } else if (e.detail === 'light') {
        targetSkyColor.setHex(0x88ccff); // Clear bright sky
        dirLight.color.setHex(0xffffff);
        dirLight.intensity = 2.0;
        scene.fog.color.setHex(0x88ccff);
    } else if (e.detail === 'alert') {
        // Just flash lights slightly
        dirLight.intensity = 3.0;
        setTimeout(() => dirLight.intensity = 1.5, 500);
    }
});

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderCamera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

// --- Lighting ---
const hemiLight = new THREE.HemisphereLight(0xffeedd, 0x444444, 0.8); // Sky color, ground color, intensity
scene.add(hemiLight);

const ambientLight = new THREE.AmbientLight(0xfff5e6, 0.3); // Warm ambient
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffd700, 1.2); // Golden sunlight
dirLight.position.set(20, 50, 20);
dirLight.castShadow = true;
dirLight.shadow.camera.top = 50;
dirLight.shadow.camera.bottom = -50;
dirLight.shadow.camera.left = -50;
dirLight.shadow.camera.right = 50;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
scene.add(dirLight);

// --- Post-Processing Setup ---
const renderScene = new RenderPass(scene, renderCamera);

const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.5, 0.4, 0.85);
bloomPass.threshold = 0.95; // Only glow very bright things
bloomPass.strength = 0.4; // Lower intensity
bloomPass.radius = 0.5;

const vignettePass = new ShaderPass(VignetteShader);
vignettePass.uniforms['offset'].value = 1.0;
vignettePass.uniforms['darkness'].value = 1.5;

const filmPass = new FilmPass(0.35, 0.025, 648, false);

const composer = new EffectComposer(renderer);
composer.addPass(renderScene);
composer.addPass(bloomPass);
composer.addPass(vignettePass);
composer.addPass(filmPass);

// --- Minimap Setup ---
const minimapCanvas = document.getElementById('minimap');
const minimapRenderer = new THREE.WebGLRenderer({ canvas: minimapCanvas, antialias: true });
minimapRenderer.setSize(200, 200);
const minimapCamera = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 1000);
minimapCamera.position.y = 100;
minimapCamera.lookAt(0, 0, 0);
minimapCamera.layers.enable(1); // Enable UI layer for dots

function createMinimapDot(colorHex) {
    let dotGeo = new THREE.PlaneGeometry(4, 4);
    let dotMat = new THREE.MeshBasicMaterial({ color: colorHex });
    let dot = new THREE.Mesh(dotGeo, dotMat);
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 40; // High enough to clear buildings but below camera
    dot.layers.set(1); // Set to UI layer
    return dot;
}

// --- Environment (Desert & Baghdad City) ---
const textureLoader = new THREE.TextureLoader();
const brickTex = textureLoader.load('https://raw.githubusercontent.com/mrdoob/three.js/master/examples/textures/brick_diffuse.jpg');
brickTex.wrapS = THREE.RepeatWrapping;
brickTex.wrapT = THREE.RepeatWrapping;
brickTex.repeat.set(2, 2);
const floorGeo = new THREE.PlaneGeometry(1000, 1000);
const floorMat = new THREE.MeshStandardMaterial({ color: 0xfaedcd, roughness: 0.9 });
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.1; // Prevent Z-fighting with city model
floor.receiveShadow = true;
scene.add(floor);

const collidables = [floor];

// --- GLTF Model Loading (Phase 11) ---
const gltfLoader = new GLTFLoader();

function makeSolid(gltfScene, isCollidable, castShadows = true) {
    gltfScene.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = castShadows;
            child.receiveShadow = true;
            if (child.material) {
                child.material.side = THREE.DoubleSide;
            }
            if (isCollidable && child.geometry) {
                child.geometry.computeBoundsTree();
            }
        }
    });
    if(isCollidable) collidables.push(gltfScene);
}

// Load the main city
gltfLoader.load('assets/models/arabic_city/scene.gltf', (gltf) => {
    const city = gltf.scene;
    city.scale.set(8, 8, 8); // Scaled up to make buildings massive
    city.position.set(0, 0, 0);
    scene.add(city);
    makeSolid(city, true, false); // No cast shadows on massive city for FPS
});

// Load Palm Trees
gltfLoader.load('assets/models/palm_tree/scene.gltf', (gltf) => {
    for(let i=0; i<30; i++) {
        let tree = gltf.scene.clone();
        // Place along the river mostly (X around 20)
        tree.position.set(15 + Math.random()*10, 0, (Math.random() - 0.5) * 200);
        tree.scale.set(0.05, 0.05, 0.05); // Scaled down drastically to fit courtyards
        scene.add(tree);
        makeSolid(tree, true);
    }
});

// Load Camels
let camelModel = null;
let playerMount = null;
let isMounted = false;

gltfLoader.load('assets/models/camel/scene.gltf', (gltf) => {
    camelModel = gltf.scene.clone();
    for(let i=0; i<5; i++) {
        let camel = gltf.scene.clone();
        camel.position.set(5 + Math.random()*10, 0, Math.random()*50 - 25);
        camel.scale.set(1.0, 1.0, 1.0); // Increased size
        scene.add(camel);
        makeSolid(camel, true);
    }
});

let warriorModel = null;
const humanEnemies = [];
const civilians = []; // Array for normal NPCs

// Load NPCs (Warriors/Civilians)
gltfLoader.load('assets/models/warrior/scene.gltf', (gltf) => {
    for(let i=0; i<15; i++) {
        let npc = gltf.scene.clone();
        npc.position.set((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60);
        npc.scale.set(0.8, 0.8, 0.8); // Scaled down to match player
        scene.add(npc);
        makeSolid(npc, true);
        
        // AI State
        npc.userData = {
            type: 'guard',
            state: 'patrol',
            targetPoint: new THREE.Vector3((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60),
            speed: 2.0,
            alertness: 0
        };
        npc.add(createMinimapDot(0xff0000)); // Red dot
        humanEnemies.push(npc);
    }
    
    // Set as Main Character Model
    warriorModel = gltf.scene.clone();
    warriorModel.scale.set(0.8, 0.8, 0.8);
    warriorModel.position.set(0, -1.0, 0); // Ground level relative to playerGroup
    warriorModel.rotation.y = Math.PI; // Face away from camera
    makeSolid(warriorModel, false); // Player shouldn't collide with self
    playerGroup.add(warriorModel);
    
    // Create Civilians from the same model
    for(let i=0; i<15; i++) {
        let civ = gltf.scene.clone();
        let civColor = new THREE.Color().setHSL(Math.random(), 0.5, 0.4);
        civ.traverse(c => {
            if(c.isMesh) {
                if (Array.isArray(c.material)) {
                    c.material = c.material.map(m => {
                        let newMat = m.clone();
                        if(newMat.color) newMat.color.copy(civColor);
                        return newMat;
                    });
                } else if(c.material) {
                    c.material = c.material.clone();
                    if(c.material.color) c.material.color.copy(civColor);
                }
            }
        });
        civ.position.set((Math.random() - 0.5) * 80, 0, (Math.random() - 0.5) * 80);
        civ.scale.set(0.8, 0.8, 0.8);
        scene.add(civ);
        makeSolid(civ, true);
        civ.userData = { 
            type: 'civilian', 
            targetPoint: new THREE.Vector3((Math.random() - 0.5) * 80, 0, (Math.random() - 0.5) * 80),
            speed: 1.0 + Math.random() * 1.0
        };
        civ.add(createMinimapDot(0x00ff00)); // Green dot
        civilians.push(civ);
    }
    
    // Hide old procedural parts
    robe.visible = false;
    headGroup.visible = false;
    leftArm.visible = false;
    rightArm.visible = false;
    if(typeof sash !== 'undefined') sash.visible = false;
    if(typeof sheath !== 'undefined') sheath.visible = false;
});

// --- The Oasis River ---
const riverGeo = new THREE.PlaneGeometry(15, 1000);
const riverMat = new THREE.MeshStandardMaterial({ color: 0x0a9396, transparent: true, opacity: 0.8, roughness: 0.1 });
const river = new THREE.Mesh(riverGeo, riverMat);
river.position.set(20, 0.1, 0);
river.rotation.x = -Math.PI / 2;
scene.add(river);

// --- Removed Procedural Architecture to fix FPS and Z-Fighting ---

// --- Breakable Targets ---
const targets = [];
const vaseGeo = new THREE.CylinderGeometry(0.3, 0.2, 1, 8);
const vaseMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
for(let i=0; i<3; i++) {
    let vase = new THREE.Mesh(vaseGeo, vaseMat);
    vase.position.set(-15 + (i*15), 11, -15);
    vase.castShadow = true;
    scene.add(vase);
    targets.push(vase);
}

// --- Dust Particle System (Sandstorm) ---
const dustGeo = new THREE.BufferGeometry();
const dustCount = 3000;
const dustPos = new Float32Array(dustCount * 3);
const dustVel = [];

for(let i=0; i<dustCount; i++) {
    dustPos[i*3] = (Math.random() - 0.5) * 300;
    dustPos[i*3+1] = Math.random() * 50;
    dustPos[i*3+2] = (Math.random() - 0.5) * 300;
    dustVel.push({
        x: (Math.random() - 0.5) * 2 + 5, // blowing wind
        y: (Math.random() - 0.5) * 0.5,
        z: (Math.random() - 0.5) * 2
    });
}
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({
    color: 0xd4af37, // golden sand
    size: 0.3,
    transparent: true,
    opacity: 0.3
});
const dustSystem = new THREE.Points(dustGeo, dustMat);
scene.add(dustSystem);

// --- Populate World ---
// Palm Trees
const treeMat = new THREE.MeshStandardMaterial({ color: 0x5c4033 }); // Trunk
const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d6a4f }); // Leaves
for(let i=0; i<20; i++) {
    let x = (Math.random() - 0.5) * 80;
    let z = (Math.random() - 0.5) * 80;
    if(Math.abs(x) < 20 && Math.abs(z) < 20) continue; // Keep out of center
    
    let trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 6), treeMat);
    trunk.position.set(x, 3, z);
    trunk.castShadow = true;
    scene.add(trunk);
    
    let leaves = new THREE.Mesh(new THREE.ConeGeometry(3, 4, 5), leafMat);
    leaves.position.set(x, 7, z);
    leaves.castShadow = true;
    scene.add(leaves);
}

// Market Stalls (Carpets / Crates / More Targets)
const crateGeo = new THREE.BoxGeometry(1, 1, 1);
const crateMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b });
const carpetGeo = new THREE.PlaneGeometry(3, 4);
const carpetColors = [0x9b2226, 0x0a9396, 0xe9d8a6, 0xca6702];

for(let i=0; i<10; i++) {
    let x = (Math.random() - 0.5) * 40;
    let z = (Math.random() - 0.5) * 40;
    
    let carpet = new THREE.Mesh(carpetGeo, new THREE.MeshStandardMaterial({ color: carpetColors[i%4] }));
    carpet.position.set(x, 0.01, z);
    carpet.rotation.x = -Math.PI / 2;
    carpet.rotation.z = Math.random() * Math.PI;
    scene.add(carpet);
    
    let crate = new THREE.Mesh(crateGeo, crateMat);
    crate.position.set(x, 0.5, z);
    crate.castShadow = true;
    scene.add(crate);
    
    let vase = new THREE.Mesh(vaseGeo, vaseMat);
    vase.position.set(x, 1.1, z);
    vase.castShadow = true;
    scene.add(vase);
    targets.push(vase);
}

// Ambient Particles (Dust)
const particleGeo = new THREE.BufferGeometry();
const particleCount = 2000;
const posArray = new Float32Array(particleCount * 3);
for(let i=0; i<particleCount * 3; i++) {
    posArray[i] = (Math.random() - 0.5) * 100;
}
particleGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
const particleMat = new THREE.PointsMaterial({ size: 0.1, color: 0xffd700, transparent: true, opacity: 0.5 });
const particlesMesh = new THREE.Points(particleGeo, particleMat);
scene.add(particlesMesh);

// --- Beggar NPC ---
const beggarGeo = new THREE.CapsuleGeometry(0.8, 1, 4, 8);
const beggarMat = new THREE.MeshStandardMaterial({ color: 0x222222 }); 
const beggar = new THREE.Mesh(beggarGeo, beggarMat);
beggar.position.set(15, 1, 10);
beggar.castShadow = true;
beggar.userData = { type: 'npc', id: 'beggar' };
beggar.add(createMinimapDot(0xd4af37)); // Gold dot
scene.add(beggar);

// --- Normal Civilians ---
// Civilians are now dynamically loaded in the gltfLoader to use realistic humanoid models

// --- Interactive NPC (Al-Kindi) ---
const npcGeo = new THREE.CapsuleGeometry(1, 2, 4, 8);
const npcMat = new THREE.MeshStandardMaterial({ color: 0x4a4e69 }); // Scholar robes
const npc = new THREE.Mesh(npcGeo, npcMat);
npc.position.set(0, 2, -10);
npc.castShadow = true;
npc.add(createMinimapDot(0xd4af37));
scene.add(npc);

// Add a glowing indicator above NPC
const indicatorGeo = new THREE.OctahedronGeometry(0.3);
const npcIndColor = new THREE.Color(0xd4af37).multiplyScalar(2.0); // Make it bloom
const indicatorMat = new THREE.MeshBasicMaterial({ color: npcIndColor, wireframe: true });
const indicator = new THREE.Mesh(indicatorGeo, indicatorMat);
indicator.position.set(0, 4, -10);
scene.add(indicator);

// --- Interactive Knowledge Scroll ---
const scrollGeo = new THREE.CylinderGeometry(0.2, 0.2, 1, 8);
const scrollMat = new THREE.MeshStandardMaterial({ color: 0xf4a261 });
const scrollMesh = new THREE.Mesh(scrollGeo, scrollMat);
scrollMesh.position.set(5, 0.5, -5);
scrollMesh.rotation.z = Math.PI / 2;
scrollMesh.castShadow = true;
scrollMesh.userData = { type: 'scroll', id: 'scholars_secret', title: "The Scholar's Secret", desc: "A hidden note detailing how to copy the ledger using a special alchemical ink." };
scene.add(scrollMesh);

const scrollIndGeo = new THREE.OctahedronGeometry(0.15);
const scrollIndColor = new THREE.Color(0x2a9d8f).multiplyScalar(2.0); // Make it bloom
const scrollIndMat = new THREE.MeshBasicMaterial({ color: scrollIndColor, wireframe: true });
const scrollIndicator = new THREE.Mesh(scrollIndGeo, scrollIndMat);
scrollIndicator.position.set(5, 1.5, -5);
scene.add(scrollIndicator);

// Interactables array
const interactables = [npc, scrollMesh, beggar];

// --- Desert Herbs (Crafting) ---
const herbGeo = new THREE.ConeGeometry(0.2, 0.4, 4);
const herbMat = new THREE.MeshStandardMaterial({ color: 0x4ade80 });
for(let i=0; i<15; i++) {
    let herb = new THREE.Mesh(herbGeo, herbMat);
    herb.position.set((Math.random() - 0.5) * 60, 0.2, (Math.random() - 0.5) * 60);
    herb.userData = { type: 'resource', id: 'desert_herb' };
    scene.add(herb);
    interactables.push(herb);
}

// --- Player & Camera Setup ---
scene.add(camera);
camera.position.set(15, 1.7, 15); // Spawn in the open courtyard
camera.layers.disable(1); // Hide minimap dots from player view

const playerGroup = new THREE.Group();
scene.add(playerGroup);

// Robe (Body)
const robeGeo = new THREE.CylinderGeometry(0.2, 0.5, 1.4, 16);
const robeMat = new THREE.MeshStandardMaterial({ color: 0xffffff }); // White Scholar robe
const robe = new THREE.Mesh(robeGeo, robeMat);
robe.position.y = 0.7;
robe.castShadow = true;
playerGroup.add(robe);

// Head & Hood
const headGroup = new THREE.Group();
headGroup.position.y = 1.6;
playerGroup.add(headGroup);

const faceGeo = new THREE.SphereGeometry(0.2, 16, 16);
const faceMat = new THREE.MeshStandardMaterial({ color: 0x111111 }); // Shadowed face
const face = new THREE.Mesh(faceGeo, faceMat);
headGroup.add(face);

const hoodGeo = new THREE.ConeGeometry(0.28, 0.5, 16);
const hood = new THREE.Mesh(hoodGeo, robeMat);
hood.position.y = 0.1;
hood.position.z = -0.05;
hood.rotation.x = -Math.PI / 8;
hood.castShadow = true;
headGroup.add(hood);

// Arms
const armGeo = new THREE.CapsuleGeometry(0.1, 0.6, 4, 8);
const leftArm = new THREE.Mesh(armGeo, robeMat);
leftArm.position.set(-0.35, 1.1, 0);
leftArm.castShadow = true;
playerGroup.add(leftArm);

const rightArm = new THREE.Mesh(armGeo, robeMat);
rightArm.position.set(0.35, 1.1, 0);
rightArm.castShadow = true;
playerGroup.add(rightArm);

// Assassin Details
const sashGeo = new THREE.CylinderGeometry(0.21, 0.22, 0.2, 16);
const sashMat = new THREE.MeshStandardMaterial({ color: 0x8b0000 }); // Red sash
const sash = new THREE.Mesh(sashGeo, sashMat);
sash.position.y = 0.5;
playerGroup.add(sash);

const sheathGeo = new THREE.BoxGeometry(0.05, 0.8, 0.1);
const sheathMat = new THREE.MeshStandardMaterial({ color: 0x3d2314 }); // Leather brown
const sheath = new THREE.Mesh(sheathGeo, sheathMat);
sheath.position.set(0, 0.9, -0.22);
sheath.rotation.z = Math.PI / 6;
playerGroup.add(sheath);

let isThirdPerson = false;
let currentOffset = new THREE.Vector3(0, -1, 0); // Start in first person
playerGroup.visible = false; // Start in 1st person

// --- First Person Rig (Dishonored Style) ---
const firstPersonGroup = new THREE.Group();
camera.add(firstPersonGroup);

// Right Hand (Sword)
const fpRightArm = new THREE.Group();
fpRightArm.position.set(0.4, -0.4, -0.6); // Bottom right of screen
firstPersonGroup.add(fpRightArm);

const fpHandMat = new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.6 }); // Skin
const fpHand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), fpHandMat);
fpRightArm.add(fpHand);

const swordGroup = new THREE.Group();
swordGroup.rotation.x = -Math.PI / 3;
swordGroup.rotation.z = -Math.PI / 6;
fpRightArm.add(swordGroup);

const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.15, 8), new THREE.MeshStandardMaterial({ color: 0x3d2314 }));
swordGroup.add(hilt);

const guard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.04), new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.8, roughness: 0.2 }));
guard.position.y = 0.08;
swordGroup.add(guard);

const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.01), new THREE.MeshStandardMaterial({ color: 0xaaaaaa, metalness: 1.0, roughness: 0.2 }));
blade.position.y = 0.38;
swordGroup.add(blade);

// Load 3D Sword for First Person (replacing geometric sword)
gltfLoader.load('assets/models/sword/scene.gltf', (gltf) => {
    const realSword = gltf.scene;
    realSword.scale.set(0.2, 0.2, 0.2);
    realSword.position.set(0, 0.3, 0);
    swordGroup.add(realSword);
    // Hide the geometric placeholders
    guard.visible = false;
    blade.visible = false;
    hilt.visible = false;
});

// Left Hand (Blink Magic)
const fpLeftArm = new THREE.Group();
fpLeftArm.position.set(-0.4, -0.4, -0.6); // Bottom left
firstPersonGroup.add(fpLeftArm);

const fpLeftHand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), fpHandMat);
fpLeftArm.add(fpLeftHand);

const mark = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), new THREE.MeshBasicMaterial({ color: 0xd4af37 }));
mark.position.set(0, 0, -0.05);
fpLeftHand.add(mark);

const magicLight = new THREE.PointLight(0xd4af37, 2, 2);
magicLight.position.copy(mark.position);
fpLeftArm.add(magicLight);

// Controls
const controls = new PointerLockControls(camera, document.body);
controls.pointerSpeed = 0.5; // Decreased sensitivity per user request

let audioCtx;
function playFootstep(isSprinting) {
    if(!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isSprinting ? 80 : 50, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(10, audioCtx.currentTime + 0.1);
    
    gain.gain.setValueAtTime(isSprinting ? 0.3 : 0.1, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
    
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    osc.start();
    osc.stop(audioCtx.currentTime + 0.1);
}

document.getElementById('instructions').addEventListener('click', () => {
    if(!gameState.isInDialogue) {
        initAudio();
        if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        controls.lock();
    }
});

controls.addEventListener('lock', hideInstructions);
controls.addEventListener('unlock', () => {
    if(!gameState.isInDialogue) {
        showInstructions();
    }
});

// Prevent context menu
document.addEventListener('contextmenu', event => event.preventDefault());

// --- Slingshot / Sniper Action ---
let isAiming = false;
const defaultFOV = 75;
const sniperFOV = 20;
const projectiles = [];

document.addEventListener('mousedown', (event) => {
    if(!controls.isLocked || gameState.isInDialogue) return;
    
    if(event.button === 2) { // Right click aim
        isAiming = true;
    } else if(event.button === 0 && isAiming) { // Left click shoot
        shootProjectile();
    }
});

document.addEventListener('mouseup', (event) => {
    if(event.button === 2) {
        isAiming = false;
    }
});

function shootProjectile() {
    const projGeo = new THREE.SphereGeometry(0.1, 8, 8);
    const projMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const proj = new THREE.Mesh(projGeo, projMat);
    
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    
    // Start slightly in front of camera to avoid clipping
    proj.position.copy(camera.position).add(direction.clone().multiplyScalar(1));
    proj.velocity = direction.multiplyScalar(100); // Fast sniper speed
    
    scene.add(proj);
    projectiles.push(proj);
    
    // Smooth UI recoil effect instead of breaking camera rotation
    document.getElementById('crosshair').style.transform = 'translate(-50%, -50%) scale(2)';
    setTimeout(() => {
        document.getElementById('crosshair').style.transform = 'translate(-50%, -50%) scale(1)';
    }, 100);
}

// --- Movement & Input ---
const moveState = { forward: false, backward: false, left: false, right: false, sprint: false };
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
let baseSpeed = 40.0;
let sprintSpeed = 80.0;
let canJump = false;
let darkVision = false;
let playerStamina = 100;

document.addEventListener('keydown', (event) => {
    if(gameState.isInDialogue) return;
    
    switch(event.code) {
        case 'KeyW': moveState.forward = true; break;
        case 'KeyS': moveState.backward = true; break;
        case 'KeyA': moveState.left = true; break;
        case 'KeyD': moveState.right = true; break;
        case 'ShiftLeft': moveState.sprint = true; break;
        case 'KeyH':
            if(!playerMount && camelModel && !isMounted) {
                playerMount = camelModel.clone();
                playerMount.scale.set(1.0, 1.0, 1.0); // Increased size
                const dir = new THREE.Vector3();
                camera.getWorldDirection(dir);
                dir.y = 0; dir.normalize();
                playerMount.position.copy(camera.position).add(dir.multiplyScalar(3.0));
                playerMount.position.y = 0;
                playerMount.lookAt(camera.position);
                scene.add(playerMount);
                makeSolid(playerMount, true);
                playerMount.userData = { type: 'mount' };
                interactables.push(playerMount);
                document.getElementById('quest-text').innerText = "Mount summoned! Press E to ride.";
            }
            break;
        case 'Space': 
            if(canJump) { velocity.y += 15; canJump = false; }
            else {
                // Parkour / Mantling System
                const fwdDir = new THREE.Vector3();
                camera.getWorldDirection(fwdDir);
                fwdDir.y = 0; fwdDir.normalize();
                
                raycaster.set(camera.position, fwdDir);
                raycaster.far = 1.5; // Optimize raycast length
                let wallHits = raycaster.intersectObjects(collidables, true);
                if(wallHits.length > 0 && wallHits[0].distance < 1.5) {
                    // Wall detected. Check for a flat surface slightly above and forward.
                    let vaultPos = camera.position.clone().add(fwdDir.multiplyScalar(2.0));
                    vaultPos.y += 3.0; // Cast from above
                    raycaster.set(vaultPos, new THREE.Vector3(0, -1, 0));
                    raycaster.far = 3.0; // Optimize downward raycast
                    let downHits = raycaster.intersectObjects(collidables, true);
                    if(downHits.length > 0 && downHits[0].distance < 3.0) {
                        let targetY = downHits[0].point.y + 2.0; // Account for camera height
                        if(targetY > camera.position.y && targetY < camera.position.y + 4.0) {
                            camera.position.y = targetY;
                            camera.position.x = downHits[0].point.x;
                            camera.position.z = downHits[0].point.z;
                            velocity.y = 0;
                            // Visual vault effect
                            document.getElementById('quest-text').innerText = "Mantled up!";
                        }
                    }
                }
                raycaster.far = Infinity; // Reset raycaster
            }
            break;
        case 'KeyF': blinkTeleport(); break;
        case 'KeyQ': toggleDarkVision(); break;
        case 'KeyV': toggleCamera(); break;
        case 'KeyE': checkInteraction(); break;
        case 'KeyG': 
            if(gameState.inventory['smoke_bomb'] > 0) {
                gameState.inventory['smoke_bomb']--;
                throwSmokeBomb();
                document.getElementById('quest-text').innerText = "Smoke Bomb thrown!";
            } else {
                document.getElementById('quest-text').innerText = "No Smoke Bombs!";
            }
            break;
        case 'Tab': 
            event.preventDefault(); 
            if(!gameState.isInDialogue) {
                if(toggleJournal()) controls.unlock();
                else controls.lock();
            }
            break;
    }
});

document.addEventListener('keyup', (event) => {
    switch(event.code) {
        case 'KeyW': moveState.forward = false; break;
        case 'KeyS': moveState.backward = false; break;
        case 'KeyA': moveState.left = false; break;
        case 'KeyD': moveState.right = false; break;
        case 'ShiftLeft': moveState.sprint = false; break;
    }
});

function toggleCamera() {
    isThirdPerson = !isThirdPerson;
    playerGroup.visible = isThirdPerson;
    firstPersonGroup.visible = !isThirdPerson;
}

function throwSmokeBomb() {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    let targetPos = camera.position.clone().add(dir.multiplyScalar(5.0));
    targetPos.y = 0.5;
    
    // Create Smoke Particles
    const smokeGeo = new THREE.BufferGeometry();
    const count = 100;
    const posArray = new Float32Array(count * 3);
    for(let i=0; i<count; i++) {
        posArray[i*3] = targetPos.x + (Math.random() - 0.5) * 10;
        posArray[i*3+1] = targetPos.y + Math.random() * 5;
        posArray[i*3+2] = targetPos.z + (Math.random() - 0.5) * 10;
    }
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    const smokeMat = new THREE.PointsMaterial({ size: 1.5, color: 0xaaaaaa, transparent: true, opacity: 0.8 });
    const smokeMesh = new THREE.Points(smokeGeo, smokeMat);
    scene.add(smokeMesh);
    
    // Fade out smoke in animation loop or just remove after 5 sec
    setTimeout(() => { scene.remove(smokeMesh); }, 5000);
    
    // Blind enemies
    for(let k=0; k<humanEnemies.length; k++) {
        let npc = humanEnemies[k];
        if(npc.position.distanceTo(targetPos) < 15) {
            npc.userData.state = 'patrol';
            npc.userData.alertness = 0;
            npc.userData.speed = 2.0;
        }
    }
}

function blinkTeleport() {
    if(playerStamina < 30) {
        document.getElementById('quest-text').innerText = "Not enough stamina to Blink!";
        return;
    }
    playerStamina -= 30;

    raycaster.setFromCamera(new THREE.Vector2(0,0), camera);
    const intersects = raycaster.intersectObjects(collidables, true);
    
    let targetPos = new THREE.Vector3();
    let blinked = false;
    
    if(intersects.length > 0 && intersects[0].distance < 10) {
        targetPos.copy(intersects[0].point).add(new THREE.Vector3(0, 2, 0));
        blinked = true;
    } else {
        // Air dash!
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir);
        targetPos.copy(camera.position).add(dir.multiplyScalar(10)); // 10 meters forward limit
        if(targetPos.y < 2) targetPos.y = 2; // Floor safety
        blinked = true;
    }
    
    if (blinked) {
        camera.position.copy(targetPos);
        velocity.y = 0;
        
        // Left hand magic flash
        magicLight.intensity = 10;
        mark.scale.set(3, 3, 3);
        setTimeout(() => {
            magicLight.intensity = 2;
            mark.scale.set(1, 1, 1);
        }, 200);
        
        // Visual flash
        const overlay = document.getElementById('damageOverlay');
        overlay.style.background = 'radial-gradient(circle, transparent 40%, rgba(212, 175, 55, 0.4) 100%)';
        overlay.style.opacity = '1';
        setTimeout(() => { 
            overlay.style.opacity = '0'; 
            setTimeout(() => {
                overlay.style.background = 'radial-gradient(circle, transparent 40%, rgba(255, 0, 0, 0.4) 100%)';
            }, 300);
        }, 150);
    }
}

function toggleDarkVision() {
    darkVision = !darkVision;
    if(darkVision) {
        scene.fog.color.setHex(0x001133);
        scene.background.setHex(0x001133);
        dirLight.intensity = 0.05;
        ambientLight.intensity = 1.5;
        ambientLight.color.setHex(0x0055ff);
        enemyMat.color.setHex(0xffffff); // Highlight enemies
    } else {
        scene.fog.color.setHex(0xd4a373);
        scene.background.setHex(0xd4a373);
        dirLight.intensity = 1.5;
        ambientLight.intensity = 0.6;
        ambientLight.color.setHex(0xfff5e6);
        enemyMat.color.setHex(0x000000);
    }
}

// --- Raycasting (Interaction) ---
const raycaster = new THREE.Raycaster();

// --- Cinematic Takedown State ---
let takedownTarget = null;
let takedownTimer = 0;

function checkInteraction() {
    if(takedownTarget) return; // Busy

    // 1. Stealth Takedowns
    for(let j = humanEnemies.length - 1; j >= 0; j--) {
        let npc = humanEnemies[j];
        if(camera.position.distanceTo(npc.position) < 3.0 && npc.userData.state !== 'chase') {
            let dirToPlayer = new THREE.Vector3().subVectors(camera.position, npc.position).normalize();
            let forward = new THREE.Vector3(0,0,1).applyQuaternion(npc.quaternion);
            if(dirToPlayer.dot(forward) < -0.5) { // Behind the enemy
                // Initiate Cinematic Takedown
                takedownTarget = npc;
                takedownTimer = 1.0;
                gameState.isInDialogue = true; // Lock controls
                document.getElementById('quest-text').innerText = "Takedown successful. Stay hidden.";
                return; // Stop checking other interactions
            }
        }
    }

    // 2. Normal Interactions
    raycaster.setFromCamera(new THREE.Vector2(0,0), camera);
    const intersects = raycaster.intersectObjects(interactables);
    
    if(intersects.length > 0) {
        const obj = intersects[0].object;
        if(camera.position.distanceTo(obj.position) < 5) {
            if(obj === npc) {
                controls.unlock();
                startDialogue('start', () => {
                    controls.lock();
                    document.getElementById('quest-text').innerText = "Find the 3 Lost Scrolls and banish the Shadows.";
                });
            } else if(obj.userData && obj.userData.id === 'beggar') {
                controls.unlock();
                startDialogue('beggar', () => { controls.lock(); });
            } else if (obj.userData && obj.userData.type === 'scroll') {
                addKnowledge(obj.userData.id, obj.userData.title, obj.userData.desc);
                scene.remove(obj);
                scene.remove(scrollIndicator);
                const index = interactables.indexOf(obj);
                if (index > -1) interactables.splice(index, 1);
                
                spawnWave(3);
                document.getElementById('quest-text').innerText = "Ambush! Survive the Shadows!";
            } else if (obj.userData && obj.userData.type === 'resource') {
                collectResource(obj.userData.id);
                scene.remove(obj);
                const index = interactables.indexOf(obj);
                if (index > -1) interactables.splice(index, 1);
            } else if (obj.userData && obj.userData.type === 'mount') {
                if(!isMounted) {
                    isMounted = true;
                    playerGroup.add(playerMount);
                    playerMount.position.set(0, -1.7, 0); // Ride position
                    playerMount.rotation.set(0, Math.PI, 0);
                    
                    if(warriorModel) {
                        warriorModel.position.set(0, 0.5, 0); // sitting on top
                    }
                    camera.position.y += 1.5;
                    sprintSpeed = 120.0;
                    baseSpeed = 60.0;
                    document.getElementById('quest-text').innerText = "Mounted. Press E to dismount.";
                } else {
                    isMounted = false;
                    scene.add(playerMount); // detach
                    const dir = new THREE.Vector3();
                    camera.getWorldDirection(dir);
                    dir.y = 0; dir.normalize();
                    playerMount.position.copy(camera.position).add(dir.multiplyScalar(2.0));
                    playerMount.position.y = 0;
                    
                    if(warriorModel) {
                        warriorModel.position.set(0, -1.0, 0); // standing
                    }
                    camera.position.y -= 1.5;
                    sprintSpeed = 80.0;
                    baseSpeed = 40.0;
                    document.getElementById('quest-text').innerText = "Dismounted.";
                }
            }
        }
    }
}

// --- Enemies & Combat ---
let playerHealth = 100;
const enemies = [];

function spawnWave(count) {
    if(!warriorModel) return;
    for(let i=0; i<count; i++) {
        let enemy = warriorModel.clone();
        enemy.traverse(c => {
            if(c.isMesh) {
                c.material = new THREE.MeshBasicMaterial({ color: 0x000000 }); // Pitch black void
            }
        });
        // Spawn around player
        let angle = Math.random() * Math.PI * 2;
        let radius = 15 + Math.random() * 10;
        enemy.position.set(
            camera.position.x + Math.cos(angle) * radius,
            -1.0,
            camera.position.z + Math.sin(angle) * radius
        );
        scene.add(enemy);
        enemies.push(enemy);
    }
}

function damagePlayer(amount) {
    playerHealth -= amount;
    const hpBar = document.getElementById('health-bar');
    hpBar.style.width = Math.max(0, playerHealth) + '%';
    
    // Flash red
    const overlay = document.getElementById('damageOverlay');
    overlay.style.opacity = '1';
    setTimeout(() => { overlay.style.opacity = '0'; }, 300);
    
    if(playerHealth <= 0) {
        // Simple respawn
        camera.position.set(0, 2, 10);
        playerHealth = 100;
        hpBar.style.width = '100%';
    }
}

// Explosions array
const explosions = [];
function createExplosion(pos) {
    const geo = new THREE.BufferGeometry();
    const count = 30;
    const posArray = new Float32Array(count * 3);
    const velocities = [];
    for(let i=0; i<count; i++) {
        posArray[i*3] = pos.x;
        posArray[i*3+1] = pos.y;
        posArray[i*3+2] = pos.z;
        velocities.push(new THREE.Vector3((Math.random()-0.5)*10, (Math.random()-0.5)*10, (Math.random()-0.5)*10));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    const mat = new THREE.PointsMaterial({ size: 0.2, color: 0xffffff });
    const points = new THREE.Points(geo, mat);
    scene.add(points);
    explosions.push({ mesh: points, vels: velocities, life: 1.0 });
}

// --- Animation Loop ---
const clock = new THREE.Clock();
let lastFootstep = 0;

function animate() {
    requestAnimationFrame(animate);

    const delta = clock.getDelta();

    // Rotate indicator
    indicator.rotation.y += delta;
    indicator.position.y = 4 + Math.sin(clock.elapsedTime * 2) * 0.2;

    if(scrollIndicator.parent) {
        scrollIndicator.rotation.y += delta;
        scrollIndicator.position.y = 1.5 + Math.sin(clock.elapsedTime * 3) * 0.1;
    }

    // Camera FOV transition (Sniper zoom)
    const targetFOV = isAiming ? sniperFOV : defaultFOV;
    camera.fov += (targetFOV - camera.fov) * 15 * delta;
    camera.updateProjectionMatrix();
    renderCamera.fov = camera.fov;
    renderCamera.updateProjectionMatrix();

    // Sync player group YAW with camera
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    euler.setFromQuaternion(camera.quaternion);
    playerGroup.rotation.y = euler.y;

    // Player body sits at feet level
    playerGroup.position.copy(camera.position).add(new THREE.Vector3(0, -1.8, 0));

    // Cinematic Takedown Logic overrides camera
    if(takedownTarget) {
        takedownTimer -= delta;
        
        // Spin camera around the takedown
        let camAngle = takedownTimer * Math.PI * 2;
        let offset = new THREE.Vector3(Math.cos(camAngle)*2.5, 1.5, Math.sin(camAngle)*2.5);
        
        // Force rendering camera to the cinematic angle
        renderCamera.position.copy(takedownTarget.position).add(offset);
        renderCamera.lookAt(takedownTarget.position);
        
        // Player model tackles them visually
        if(warriorModel) {
            warriorModel.position.copy(takedownTarget.position).add(new THREE.Vector3(0, -1, 0));
            warriorModel.lookAt(takedownTarget.position);
        }

        if(takedownTimer <= 0) {
            // Finish takedown
            createExplosion(takedownTarget.position);
            scene.remove(takedownTarget);
            let idx = humanEnemies.indexOf(takedownTarget);
            if(idx > -1) humanEnemies.splice(idx, 1);
            
            takedownTarget = null;
            gameState.isInDialogue = false; // Unlock
            
            // Restore player model position
            if(warriorModel) {
                warriorModel.position.set(0, -1, 0);
                warriorModel.rotation.set(0, 0, 0);
            }
        }
    } else if(isThirdPerson) {
        let camOffset = new THREE.Vector3(0.8, 0.5, 3.0); // Offset: right, up, back
        if(isAiming) camOffset.set(0.6, 0.2, 1.5);
        
        let targetCamOffsetLocal = camOffset.applyAxisAngle(new THREE.Vector3(0,1,0), euler.y);
        let targetCamPos = camera.position.clone().add(targetCamOffsetLocal);
        
        // Simple collision check for the camera so it doesn't clip into walls backwards
        let dirToCam = new THREE.Vector3().subVectors(targetCamPos, camera.position);
        let distToCam = dirToCam.length();
        dirToCam.normalize();
        raycaster.set(camera.position, dirToCam);
        raycaster.far = distToCam; // Optimize camera collision raycast
        let hits = raycaster.intersectObjects(collidables, true);
        if(hits.length > 0 && hits[0].distance < distToCam) {
            targetCamPos = camera.position.clone().add(dirToCam.multiplyScalar(Math.max(0, hits[0].distance - 0.2)));
        }
        raycaster.far = Infinity; // Reset raycaster
        
        renderCamera.position.lerp(targetCamPos, 15 * delta);
        // Look at a point slightly above player's head
        let lookTarget = camera.position.clone().add(new THREE.Vector3(0, 0, -2).applyAxisAngle(new THREE.Vector3(0,1,0), euler.y));
        renderCamera.lookAt(lookTarget);
    } else {
        renderCamera.position.copy(camera.position);
        renderCamera.quaternion.copy(camera.quaternion);
    }

    // Walk Cycle Animation
    let speedScalar = new THREE.Vector2(velocity.x, velocity.z).length();
    
    // First person weapon bobbing
    if (!isThirdPerson && speedScalar > 5.0 && canJump) {
        let bobX = Math.cos(clock.elapsedTime * 10) * 0.01;
        let bobY = Math.sin(clock.elapsedTime * 20) * 0.02;
        firstPersonGroup.position.set(bobX, bobY, 0);
    } else {
        firstPersonGroup.position.lerp(new THREE.Vector3(0,0,0), 10 * delta);
    }
    
    if(speedScalar > 5.0 && canJump) { 
        let bob = Math.sin(clock.elapsedTime * 15) * 0.05;
        if(warriorModel) {
            warriorModel.position.y = -1.0 + Math.abs(bob);
            warriorModel.rotation.z = Math.sin(clock.elapsedTime * 7.5) * 0.05;
        }
    } else {
        if(warriorModel) {
            warriorModel.position.y = -1.0;
            warriorModel.rotation.z = 0;
        }
    }

    // Rotate particles slowly
    particlesMesh.rotation.y += delta * 0.05;

    // Move projectiles & collision
    for(let i = projectiles.length - 1; i >= 0; i--) {
        let p = projectiles[i];
        p.position.add(p.velocity.clone().multiplyScalar(delta));
        
        let hit = false;
        // Check target hit
        for(let j = targets.length - 1; j >= 0; j--) {
            if(p.position.distanceTo(targets[j].position) < 1.0) {
                scene.remove(targets[j]);
                targets.splice(j, 1);
                hit = true;
                break;
            }
        }
        
        // Check enemy hit
        for(let j = enemies.length - 1; j >= 0; j--) {
            if(p.position.distanceTo(enemies[j].position) < 1.5) {
                // Spawn explosion
                createExplosion(enemies[j].position);
                
                scene.remove(enemies[j]);
                enemies.splice(j, 1);
                hit = true;
                if(enemies.length === 0) {
                    document.getElementById('quest-text').innerText = "The courtyard is safe... for now.";
                }
                break;
            }
        }
        
        // Check human enemy hit
        for(let j = humanEnemies.length - 1; j >= 0; j--) {
            if(p.position.distanceTo(humanEnemies[j].position) < 2.0) {
                createExplosion(humanEnemies[j].position);
                scene.remove(humanEnemies[j]);
                humanEnemies.splice(j, 1);
                hit = true;
                break;
            }
        }
        
        // Remove if hit or out of bounds (and create distraction noise)
        if(hit || p.position.distanceTo(camera.position) > 150) {
            // Distract AI
            let noisePos = p.position.clone();
            for(let k=0; k<humanEnemies.length; k++) {
                if(humanEnemies[k].position.distanceTo(noisePos) < 25 && humanEnemies[k].userData.state !== 'chase') {
                    humanEnemies[k].userData.state = 'investigate';
                    humanEnemies[k].userData.targetPoint.copy(noisePos);
                    humanEnemies[k].userData.speed = 3.0;
                    humanEnemies[k].userData.alertness += 20;
                }
            }

            scene.remove(p);
            projectiles.splice(i, 1);
        }
    }

    // Move Enemies
    for(let i=0; i<enemies.length; i++) {
        let e = enemies[i];
        // Move towards player
        let dir = new THREE.Vector3().subVectors(camera.position, e.position).normalize();
        e.position.add(dir.multiplyScalar(delta * 8.0)); // Shadow speed
        
        // Hover effect
        e.position.y = -0.5 + Math.sin(clock.elapsedTime * 5 + i) * 0.2;
        
        // Damage player if touched
        if(e.position.distanceTo(camera.position) < 1.5) {
            damagePlayer(15);
            createExplosion(e.position);
            scene.remove(e);
            enemies.splice(i, 1);
            i--; // Adjust index
        }
    }

    // Move Human Enemies (Patrol & Chase)
    for(let i=0; i<humanEnemies.length; i++) {
        let npc = humanEnemies[i];
        let ud = npc.userData;
        let dist = npc.position.distanceTo(camera.position);
        
        if (ud.state === 'patrol') {
            if (npc.position.distanceTo(ud.targetPoint) < 1.0) {
                ud.targetPoint.set((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60);
            }
            let dir = new THREE.Vector3().subVectors(ud.targetPoint, npc.position).normalize();
            npc.position.add(dir.multiplyScalar(delta * ud.speed));
            
            let lookAtTarget = npc.position.clone().add(dir);
            npc.lookAt(new THREE.Vector3(lookAtTarget.x, npc.position.y, lookAtTarget.z));
            
            // Vision Cone Check
            let dirToPlayer = new THREE.Vector3().subVectors(camera.position, npc.position).normalize();
            let forward = new THREE.Vector3(0,0,1).applyQuaternion(npc.quaternion);
            
            if (dist < 20) {
                raycaster.set(npc.position.clone().add(new THREE.Vector3(0,1.5,0)), dirToPlayer);
                let hits = raycaster.intersectObjects(collidables, true);
                if (hits.length === 0 || hits[0].distance > dist) {
                    if (forward.dot(dirToPlayer) > 0.5) { // Roughly 60 degree cone
                        ud.alertness += delta * 100;
                    }
                }
            } else {
                ud.alertness = Math.max(0, ud.alertness - delta * 20);
            }
            
            if (ud.alertness > 100) {
                ud.state = 'chase';
                ud.speed = 4.5;
                document.dispatchEvent(new CustomEvent('environmentChange', { detail: 'alert' }));
            }
        } else if (ud.state === 'chase') {
            let dir = new THREE.Vector3().subVectors(camera.position, npc.position).normalize();
            npc.position.add(dir.multiplyScalar(delta * ud.speed));
            npc.lookAt(new THREE.Vector3(camera.position.x, npc.position.y, camera.position.z));
            
            if (dist < 2.0) {
                damagePlayer(25); // Lethal strike
                ud.state = 'patrol';
                ud.alertness = 0;
            }
            if (dist > 40) { // Player escaped
                ud.state = 'patrol';
                ud.alertness = 0;
                ud.speed = 2.0;
            }
        } else if (ud.state === 'investigate') {
            let dir = new THREE.Vector3().subVectors(ud.targetPoint, npc.position).normalize();
            npc.position.add(dir.multiplyScalar(delta * ud.speed));
            npc.lookAt(new THREE.Vector3(ud.targetPoint.x, npc.position.y, ud.targetPoint.z));
            
            if (npc.position.distanceTo(ud.targetPoint) < 1.5) {
                ud.state = 'patrol'; // Go back to normal after checking
                ud.speed = 2.0;
            }
        }
        
        // Simple bobbing to simulate walking
        npc.position.y = Math.sin(clock.elapsedTime * 10 + i) * 0.05;
    }

    // Move Civilians
    for(let i=0; i<civilians.length; i++) {
        let civ = civilians[i];
        let ud = civ.userData;
        
        if (civ.position.distanceTo(ud.targetPoint) < 2.0) {
            ud.targetPoint.set((Math.random() - 0.5) * 80, 1.8, (Math.random() - 0.5) * 80);
        }
        
        let dir = new THREE.Vector3().subVectors(ud.targetPoint, civ.position).normalize();
        civ.position.add(dir.multiplyScalar(delta * ud.speed));
        
        let lookAtTarget = civ.position.clone().add(dir);
        civ.lookAt(new THREE.Vector3(lookAtTarget.x, civ.position.y, lookAtTarget.z));
        civ.position.y = Math.sin(clock.elapsedTime * 8 + i) * 0.03; // walking bob
    }

    // Update explosions
    for(let i=explosions.length-1; i>=0; i--) {
        let exp = explosions[i];
        exp.life -= delta * 2.0;
        if(exp.life <= 0) {
            scene.remove(exp.mesh);
            explosions.splice(i, 1);
            continue;
        }
        
        let posAtt = exp.mesh.geometry.attributes.position;
        for(let j=0; j<exp.vels.length; j++) {
            posAtt.array[j*3] += exp.vels[j].x * delta;
            posAtt.array[j*3+1] += exp.vels[j].y * delta;
            posAtt.array[j*3+2] += exp.vels[j].z * delta;
        }
        posAtt.needsUpdate = true;
        exp.mesh.material.opacity = exp.life;
        exp.mesh.material.transparent = true;
    }

    // Update Sandstorm Particles
    let dPos = dustSystem.geometry.attributes.position.array;
    for(let i=0; i<dustCount; i++) {
        dPos[i*3] += dustVel[i].x * delta;
        dPos[i*3+1] += dustVel[i].y * delta;
        dPos[i*3+2] += dustVel[i].z * delta;
        
        // Reset if out of bounds
        if(dPos[i*3] > 150) dPos[i*3] = -150;
        if(dPos[i*3] < -150) dPos[i*3] = 150;
        if(dPos[i*3+1] < 0) dPos[i*3+1] = 50;
        if(dPos[i*3+2] > 150) dPos[i*3+2] = -150;
        if(dPos[i*3+2] < -150) dPos[i*3+2] = 150;
    }
    dustSystem.geometry.attributes.position.needsUpdate = true;

    if (controls.isLocked && !gameState.isInDialogue) {
        // Apply friction & gravity
        velocity.x -= velocity.x * 10.0 * delta;
        velocity.z -= velocity.z * 10.0 * delta;
        velocity.y -= 9.8 * 8.0 * delta; // Gravity

        // Downward raycast for floor/roof collision
        raycaster.set(camera.position, new THREE.Vector3(0, -1, 0));
        const intersects = raycaster.intersectObjects(collidables, true);
        
        let floorHeight = 0;
        if(intersects.length > 0 && intersects[0].distance < 3.0) {
            floorHeight = intersects[0].point.y;
        } else {
            floorHeight = -999; // Freefall
        }
        
        let hoverHeight = isMounted ? 3.2 : 1.7; // 1.7 for unmounted player height
        if (camera.position.y <= floorHeight + hoverHeight) {
            velocity.y = Math.max(0, velocity.y);
            camera.position.y = floorHeight + hoverHeight;
            canJump = true;
        } else {
            canJump = false;
        }

        // Stamina logic
        let speedScalar = new THREE.Vector2(velocity.x, velocity.z).length();
        let isMovingFast = speedScalar > 5.0;
        
        if(moveState.sprint && isMovingFast) {
            playerStamina -= delta * 15; // Drain stamina
            if(playerStamina <= 0) {
                playerStamina = 0;
                moveState.sprint = false;
            }
        } else {
            playerStamina = Math.min(100, playerStamina + delta * 20); // Regenerate
        }
        document.getElementById('stamina-bar').style.width = playerStamina + '%';

        camera.position.y += velocity.y * delta;
        
        // Safety net (lower kill plane instead of forcing floating)
        if(camera.position.y < -50) {
            velocity.y = 0;
            camera.position.set(0, 2, 10);
            canJump = true;
            damagePlayer(10); // Penalty for falling out of world
        }

        // Calculate move direction
        direction.z = Number(moveState.forward) - Number(moveState.backward);
        direction.x = Number(moveState.right) - Number(moveState.left);
        direction.normalize();

        let currentSpeed = (moveState.sprint && playerStamina > 0) ? sprintSpeed : baseSpeed;
        
        if (moveState.forward || moveState.backward) velocity.z -= direction.z * currentSpeed * delta;
        if (moveState.left || moveState.right) velocity.x -= direction.x * currentSpeed * delta;

        // Footstep logic
        if (isMovingFast && canJump) {
            let interval = moveState.sprint ? 0.3 : 0.6;
            if (clock.elapsedTime - lastFootstep > interval) {
                playFootstep(moveState.sprint);
                lastFootstep = clock.elapsedTime;
            }
        }

        // Smooth Sky Color Transition
        scene.background.lerp(targetSkyColor, delta * 0.5);

        controls.moveRight(-velocity.x * delta);
        controls.moveForward(-velocity.z * delta);
    }

    composer.render();
    
    // Render minimap
    minimapCamera.position.x = camera.position.x;
    minimapCamera.position.z = camera.position.z;
    minimapRenderer.render(scene, minimapCamera);
}

// Environmental dynamic updates based on Detroit morality
document.addEventListener('environmentChange', (e) => {
    if(e.detail === 'dark') {
        scene.background.setHex(0x3a0000); // Blood red sky
        scene.fog.color.setHex(0x3a0000);
        dirLight.color.setHex(0xff0000);
        ambientLight.intensity = 0.2;
    } else if (e.detail === 'light') {
        scene.background.setHex(0x87CEEB); // Bright blue sky
        scene.fog.color.setHex(0x87CEEB);
        dirLight.intensity = 2.0;
        ambientLight.intensity = 1.0;
    }
});

animate();

// Window Resize Handle
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderCamera.aspect = window.innerWidth / window.innerHeight;
    renderCamera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
});
