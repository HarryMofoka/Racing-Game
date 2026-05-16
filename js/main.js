import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
import { LightProbeGridHelper } from 'three/addons/helpers/LightProbeGridHelper.js';
import { createWorldSettings, createWorld, addBroadphaseLayer, addObjectLayer, enableCollision, registerAll, updateWorld, rigidBody, box, MotionType } from 'crashcat';
import { Vehicle, MAX_SPEED } from './Vehicle.js';
import { Camera } from './Camera.js';
import { Controls } from './Controls.js';
import { buildTrack, decodeCells, computeSpawnPosition, computeTrackBounds, computeTrackPath, TRACK_CELLS } from './Track.js';
import { buildWallColliders, createSphereBody } from './Physics.js';
import { AIController } from './AIController.js';
import { SmokeTrails } from './Particles.js';
import { DriftMarks } from './DriftMarks.js';
import { GameAudio } from './Audio.js';
import { LapTimer } from './LapTimer.js';
import { ColorMapGLTFLoader } from './Loader.js';


const renderer = new THREE.WebGLRenderer( { antialias: true, outputBufferType: THREE.HalfFloatType } );
renderer.setSize( window.innerWidth, window.innerHeight );
renderer.setPixelRatio( window.devicePixelRatio );
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const bloomPass = new UnrealBloomPass( new THREE.Vector2( window.innerWidth, window.innerHeight ) );
bloomPass.strength = 0.02;
bloomPass.radius = 0.02;
bloomPass.threshold = 0.5;

renderer.setEffects( [ bloomPass ] );

document.body.appendChild( renderer.domElement );

const scene = new THREE.Scene();
scene.background = new THREE.Color( 0xadb2ba );
scene.fog = new THREE.Fog( 0xadb2ba, 30, 55 );

const dirLight = new THREE.DirectionalLight( 0xffffff, 3 );
dirLight.position.set( 11.4, 15, -5.3 );
dirLight.castShadow = true;
dirLight.shadow.mapSize.setScalar( 4096 );
dirLight.shadow.camera.near = 0.5;
dirLight.shadow.camera.far = 60;
dirLight.shadow.radius = 4;
scene.add( dirLight );

const hemiLight = new THREE.HemisphereLight( 0xc8d8e8, 0x7a8a5a, 2 );
hemiLight.position.copy( dirLight.position )
scene.add( hemiLight );


window.addEventListener( 'resize', () => {

	renderer.setSize( window.innerWidth, window.innerHeight );

} );

const loader = new ColorMapGLTFLoader();

const modelNames = [
	'vehicle-truck-yellow', 'vehicle-truck-green', 'vehicle-truck-purple', 'vehicle-truck-red',
	'raceCarGreen', 'raceCarOrange', 'raceCarRed', 'raceCarWhite',
	'track-straight', 'track-corner', 'track-bump', 'track-finish',
	'decoration-empty', 'decoration-forest', 'decoration-tents',
];

const models = {};

async function loadModels() {

	const promises = modelNames.map( ( name ) =>
		new Promise( ( resolve, reject ) => {

			loader.load( `models/${ name }.glb`, ( gltf ) => {

				const meshes = [];
				gltf.scene.traverse( ( child ) => {

					if ( child.isMesh ) {

						child.material.side = THREE.FrontSide;
						meshes.push( child );

					}

				} );

				// Godot imports vehicle models at root_scale=0.5
				if ( name.startsWith( 'vehicle-' ) || name.startsWith( 'raceCar' ) ) {

					gltf.scene.scale.setScalar( 0.5 );

				}

				if ( meshes.length === 1 ) {

					const mesh = meshes[ 0 ];
					mesh.removeFromParent();
					models[ name ] = mesh;

				} else {

					models[ name ] = gltf.scene;

				}

				resolve();

			}, undefined, reject );

		} )
	);

	await Promise.all( promises );

}

async function init() {

	registerAll();
	await loadModels();

	const mapParam = new URLSearchParams( window.location.search ).get( 'map' );
	let customCells = null;
	let spawn = null;

	if ( mapParam ) {

		try {

			customCells = decodeCells( mapParam );
			spawn = computeSpawnPosition( customCells );

		} catch ( e ) {

			console.warn( 'Invalid map parameter, using default track' );

		}

	}

	// Compute track bounds and size physics/shadows to fit
	const bounds = computeTrackBounds( customCells );
	const hw = bounds.halfWidth;
	const hd = bounds.halfDepth;
	const groundSize = Math.max( hw, hd ) * 2 + 20;

	const shadowExtent = Math.max( hw, hd ) + 10;
	dirLight.shadow.camera.left = - shadowExtent;
	dirLight.shadow.camera.right = shadowExtent;
	dirLight.shadow.camera.top = shadowExtent;
	dirLight.shadow.camera.bottom = - shadowExtent;
	dirLight.shadow.camera.updateProjectionMatrix();

	scene.fog.near = groundSize * 0.4;
	scene.fog.far = groundSize * 0.8;

	buildTrack( scene, models, customCells );

	// Probes

	const probeHeight = 6;
	const probes = new LightProbeGrid(
		hw * 2, probeHeight, hd * 2,
		Math.max( 4, Math.round( hw / 4 ) ),
		2,
		Math.max( 4, Math.round( hd / 4 ) ),
	);
	probes.position.set( bounds.centerX, probeHeight / 2, bounds.centerZ );
	probes.bake( renderer, scene, { cubemapSize: 32, near: 0.1, far: groundSize } );
	scene.add( probes );

	// scene.add( new LightProbeGridHelper( probes, 0.5 ) );

	//

	const worldSettings = createWorldSettings();
	worldSettings.gravity = [ 0, - 9.81, 0 ];

	const BPL_MOVING = addBroadphaseLayer( worldSettings );
	const BPL_STATIC = addBroadphaseLayer( worldSettings );
	const OL_MOVING = addObjectLayer( worldSettings, BPL_MOVING );
	const OL_STATIC = addObjectLayer( worldSettings, BPL_STATIC );

	enableCollision( worldSettings, OL_MOVING, OL_STATIC );
	enableCollision( worldSettings, OL_MOVING, OL_MOVING );

	const world = createWorld( worldSettings );
	world._OL_MOVING = OL_MOVING;
	world._OL_STATIC = OL_STATIC;

	buildWallColliders( world, null, customCells );

	const roadHalf = groundSize / 2;
	rigidBody.create( world, {
		shape: box.create( { halfExtents: [ roadHalf, 0.01, roadHalf ] } ),
		motionType: MotionType.STATIC,
		objectLayer: OL_STATIC,
		position: [ bounds.centerX, - 0.125, bounds.centerZ ],
		friction: 5.0,
		restitution: 0.0,
	} );

	const sphereBody = createSphereBody( world, spawn ? spawn.position : null );

	const vehicle = new Vehicle();
	vehicle.rigidBody = sphereBody;
	vehicle.physicsWorld = world;

	if ( spawn ) {

		const [ sx, sy, sz ] = spawn.position;
		vehicle.spherePos.set( sx, sy, sz );
		vehicle.prevModelPos.set( sx, 0, sz );
		vehicle.container.rotation.y = spawn.angle;

	}

	const carList = ['vehicle-truck-yellow', 'vehicle-truck-green', 'vehicle-truck-purple', 'vehicle-truck-red', 'raceCarGreen', 'raceCarOrange', 'raceCarRed', 'raceCarWhite'];
	let currentCarIdx = 4; // Start with raceCarGreen

	let vehicleGroup = vehicle.init( models[ carList[currentCarIdx] ] );
	scene.add( vehicleGroup );

	dirLight.target = vehicleGroup;

	const cam = new Camera();
	scene.add( cam.debug );

	const controls = new Controls();

	const particles = new SmokeTrails( scene );
	const driftMarks = new DriftMarks( scene, mapParam );

	const audio = new GameAudio();
	audio.init( cam.camera );
	
	// UI Manager
	let gameState = 'MENU'; // MENU, PLAYING
	const uiLayer = document.getElementById('ui-layer');
	const menuStart = document.getElementById('menu-start');
	const menuGarage = document.getElementById('menu-garage');
	const menuSettings = document.getElementById('menu-settings');
	const btnPause = document.getElementById('btn-pause');
	const menuMaps = document.getElementById('menu-maps');
	const carPreviewName = document.getElementById('car-preview-name');
	
	const carDisplayNames = [
		'Truck Yellow', 'Truck Green', 'Truck Purple', 'Truck Red',
		'RaceCar Green', 'RaceCar Orange', 'RaceCar Red', 'RaceCar White'
	];
	// Map our currentCarIdx to the display array index
	// currentCarIdx starts at 4 (RaceCar Green)
	
	function showMenu(menuId) {
		menuStart.style.display = 'none';
		if (menuMaps) menuMaps.style.display = 'none';
		menuGarage.style.display = 'none';
		menuSettings.style.display = 'none';
		document.getElementById(menuId).style.display = 'block';
	}

	function populateMapList() {
		const list = document.getElementById('map-list');
		if (!list) return;
		list.innerHTML = '';
		
		const defaultBtn = document.createElement('button');
		defaultBtn.className = 'menu-btn secondary';
		defaultBtn.style.width = '100%';
		defaultBtn.style.marginBottom = '10px';
		defaultBtn.textContent = 'Default Track';
		defaultBtn.addEventListener('click', () => { window.location.href = 'index.html'; });
		list.appendChild(defaultBtn);

		let customCount = 0;
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (key.startsWith('starter-kit-racing-')) {
				const mapId = key.substring('starter-kit-racing-'.length);
				const btn = document.createElement('button');
				btn.className = 'menu-btn secondary';
				btn.style.width = '100%';
				btn.style.marginBottom = '10px';
				btn.textContent = 'Custom Track: ' + mapId;
				btn.addEventListener('click', () => { window.location.href = 'index.html?map=' + mapId; });
				list.appendChild(btn);
				customCount++;
			}
		}
	}

	document.getElementById('btn-play').addEventListener('click', () => {
		gameState = 'PLAYING';
		uiLayer.style.opacity = '0';
		setTimeout(() => { uiLayer.style.display = 'none'; }, 300);
		btnPause.style.display = 'block';
		audio.listener.context.resume(); // Ensure audio plays
	});

	btnPause.addEventListener('click', () => {
		gameState = 'MENU';
		uiLayer.style.display = 'flex';
		setTimeout(() => { uiLayer.style.opacity = '1'; }, 10);
		btnPause.style.display = 'none';
		showMenu('menu-start');
	});

	document.getElementById('btn-garage').addEventListener('click', () => {
		showMenu('menu-garage');
		carPreviewName.textContent = carDisplayNames[currentCarIdx];
	});

	document.getElementById('btn-settings').addEventListener('click', () => {
		showMenu('menu-settings');
	});
	
	const btnMaps = document.getElementById('btn-maps');
	if (btnMaps) {
		btnMaps.addEventListener('click', () => {
			populateMapList();
			showMenu('menu-maps');
		});
	}

	const btnBackMaps = document.getElementById('btn-back-maps');
	if (btnBackMaps) btnBackMaps.addEventListener('click', () => showMenu('menu-start'));

	document.getElementById('btn-back-garage').addEventListener('click', () => showMenu('menu-start'));
	document.getElementById('btn-back-settings').addEventListener('click', () => showMenu('menu-start'));

	document.getElementById('btn-prev-car').addEventListener('click', () => {
		currentCarIdx = (currentCarIdx - 1 + carList.length) % carList.length;
		vehicle.changeModel( models[ carList[currentCarIdx] ] );
		carPreviewName.textContent = carDisplayNames[currentCarIdx];
	});

	document.getElementById('btn-next-car').addEventListener('click', () => {
		currentCarIdx = (currentCarIdx + 1) % carList.length;
		vehicle.changeModel( models[ carList[currentCarIdx] ] );
		carPreviewName.textContent = carDisplayNames[currentCarIdx];
	});

	document.getElementById('btn-select-car').addEventListener('click', () => {
		showMenu('menu-start');
	});
	
	const engineSelect = document.getElementById('engine-select');
	if (engineSelect) {
		engineSelect.value = 'i4';
		engineSelect.addEventListener('change', (e) => {
			const type = e.target.value;
			audio.setEngineType(type);
			const powerMap = { 'i4': 1.0, 'i6': 1.4, 'V8': 2.0, 'V10': 2.5, 'V12': 3.0, 'EV': 2.5 };
			vehicle.enginePowerMultiplier = powerMap[type] || 1.0;
		});
	}
	
	let aiDifficulty = 'hard';
	const diffSelect = document.getElementById('difficulty-select');
	if (diffSelect) {
		diffSelect.value = aiDifficulty;
		diffSelect.addEventListener('change', (e) => {
			aiDifficulty = e.target.value;
			aiControllers.forEach(ai => ai.difficulty = aiDifficulty);
		});
	}

	// AI Setup
	const aiBots = [];
	const aiControllers = [];
	const pathCurve = computeTrackPath( customCells || TRACK_CELLS );
	
	if (pathCurve) {
		// Create 3 AI bots
		const botCars = ['raceCarOrange', 'raceCarRed', 'raceCarWhite'];
		for (let i = 0; i < 3; i++) {
			const offset = (i + 1) * 2; // Spawn them behind
			const botSpawnPos = [spawn ? spawn.position[0] : 3.5, 0.5, (spawn ? spawn.position[2] : 5) + offset];
			
			const botBody = createSphereBody( world, botSpawnPos );
			const botVehicle = new Vehicle();
			botVehicle.rigidBody = botBody;
			botVehicle.physicsWorld = world;
			botVehicle.enginePowerMultiplier = 2.0; // Give them decent power to keep up
			
			const group = botVehicle.init( models[ botCars[i] ] );
			if (spawn) group.rotation.y = spawn.angle;
			botVehicle.spherePos.set(botSpawnPos[0], botSpawnPos[1], botSpawnPos[2]);
			
			scene.add( group );
			aiBots.push(botVehicle);
			
			const ai = new AIController(pathCurve);
			ai.difficulty = aiDifficulty;
			aiControllers.push(ai);
		}
	}

	const lapTimer = new LapTimer( customCells, mapParam );

	const _forward = new THREE.Vector3();
	const _camLead = new THREE.Vector3();

	const contactListener = {
		onContactAdded( bodyA, bodyB ) {

			if ( bodyA !== sphereBody && bodyB !== sphereBody ) return;

			_forward.set( 0, 0, 1 ).applyQuaternion( vehicle.container.quaternion );
			_forward.y = 0;
			_forward.normalize();

			const impactVelocity = Math.abs( vehicle.modelVelocity.dot( _forward ) );
			audio.playImpact( impactVelocity );

		}
	};

	const timer = new THREE.Timer();

	function animate() {

		requestAnimationFrame( animate );

		timer.update();
		const dt = Math.min( timer.getDelta(), 0.1 );

		const input = controls.update();

		if (input.changeCar && gameState === 'PLAYING') {
			currentCarIdx = (currentCarIdx + 1) % carList.length;
			vehicle.changeModel( models[ carList[currentCarIdx] ] );
		}

		if (gameState === 'PLAYING') {
			updateWorld( world, contactListener, dt );

			vehicle.update( dt, input );
			
			for (let i = 0; i < aiBots.length; i++) {
				const aiInput = aiControllers[i].update(aiBots[i], dt);
				aiBots[i].update(dt, aiInput);
			}
		} else {
			// In Menu state, slowly rotate camera around the car to preview it
			vehicle.container.rotateY( dt * 0.5 );
		}

		dirLight.position.set(
			vehicle.spherePos.x + 11.4,
			vehicle.spherePos.y + 16,
			vehicle.spherePos.z + 5.5
		);

		const mv = vehicle.modelVelocity;
		_camLead.set( 0, 0, 1 ).applyQuaternion( vehicle.container.quaternion ).multiplyScalar( Math.sqrt( mv.x * mv.x + mv.z * mv.z ) );
		cam.update( dt, vehicle.spherePos, _camLead );
		particles.update( dt, vehicle );
		driftMarks.update( dt, vehicle );
		audio.update( dt, vehicle.linearSpeed / MAX_SPEED, input.z, vehicle.driftIntensity, vehicle.rpm, vehicle.gear );

		const hasInput = input.touchActive || Math.abs( input.x ) > 0.05 || Math.abs( input.z ) > 0.05;
		lapTimer.update( dt, vehicle.spherePos, hasInput );

		// Minimap Update
		const minimapCanvas = document.getElementById('minimap');
		if (minimapCanvas) {
			const ctx = minimapCanvas.getContext('2d');
			ctx.clearRect(0, 0, 150, 150);
			
			const scale = 150 / (Math.max(bounds.halfWidth, bounds.halfDepth) * 2.2);
			const offsetX = 75 - bounds.centerX * scale;
			const offsetZ = 75 - bounds.centerZ * scale;

			ctx.save();
			ctx.translate(offsetX, offsetZ);
			ctx.scale(scale, scale);

			// Draw track bounds (simplified track map)
			ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
			ctx.fillRect(bounds.centerX - bounds.halfWidth, bounds.centerZ - bounds.halfDepth, bounds.halfWidth * 2, bounds.halfDepth * 2);

			// Draw player
			ctx.fillStyle = '#5af168';
			ctx.beginPath();
			ctx.arc(vehicle.spherePos.x, vehicle.spherePos.z, 2.5 / scale, 0, Math.PI * 2);
			ctx.fill();

			// Draw player direction
			_forward.set( 0, 0, 1 ).applyQuaternion( vehicle.container.quaternion );
			ctx.strokeStyle = '#fff';
			ctx.lineWidth = 1.5 / scale;
			ctx.beginPath();
			ctx.moveTo(vehicle.spherePos.x, vehicle.spherePos.z);
			ctx.lineTo(vehicle.spherePos.x + _forward.x * 5, vehicle.spherePos.z + _forward.z * 5);
			ctx.stroke();

			ctx.restore();
		}

		// Update Dashboard UI
		const uiDashboard = document.getElementById('dashboard');
		const uiMinimap = document.getElementById('minimap');
		
		if (gameState === 'PLAYING') {
			if (uiDashboard) uiDashboard.style.display = 'block';
			if (uiMinimap) uiMinimap.style.display = 'block';

			if (document.getElementById('speed-display')) {
				const absSpeed = Math.abs(vehicle.linearSpeed);
				const speedDisplay = Math.round(absSpeed * 100); 
				
				document.getElementById('speed-display').textContent = speedDisplay;
				
				const dashGear = document.getElementById('gear-indicator');
				if (vehicle.gear === -1) dashGear.textContent = 'R';
				else if (vehicle.gear === 0) dashGear.textContent = 'N';
				else dashGear.textContent = vehicle.gear;
				
				const dashRpm = document.getElementById('rpm-display');
				dashRpm.textContent = Math.round(vehicle.rpm) + ' RPM';

				const dashTrans = document.getElementById('trans-mode-display');
				if (dashTrans) dashTrans.textContent = vehicle.transMode;

				const dashDrive = document.getElementById('drive-mode-display');
				if (dashDrive) dashDrive.textContent = vehicle.driveMode;

				const dashMileage = document.getElementById('mileage-display');
				if (dashMileage) dashMileage.textContent = vehicle.mileage.toFixed(2);
				
				const tachoBar = document.querySelector('.tacho-bar');
				if (tachoBar) {
					const maxRpm = 8000;
					let rpmRatio = Math.max(0, Math.min(1, vehicle.rpm / maxRpm));
					const dashOffset = 283 - (283 * rpmRatio);
					tachoBar.style.strokeDashoffset = dashOffset;
					
					tachoBar.classList.remove('tacho-redline', 'tacho-yellow');
					if (vehicle.rpm > 7500) {
						tachoBar.classList.add('tacho-redline');
					} else if (vehicle.rpm > 6500) {
						tachoBar.classList.add('tacho-yellow');
					}
				}
			}
		} else {
			if (uiDashboard) uiDashboard.style.display = 'none';
			if (uiMinimap) uiMinimap.style.display = 'none';
		}

		renderer.render( scene, cam.camera );

	}

	animate();

}

init();
