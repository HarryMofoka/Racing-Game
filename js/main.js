import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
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
import {
	deleteSavedTrack,
	listSavedTracks,
	loadPlayerSettings,
	savePlayerSettings,
	validateTrackCells,
} from './Storage.js';

const TARGET_LAPS = 3;
const POWER_MAP = { i4: 1.0, i6: 1.4, V8: 2.0, V10: 2.5, V12: 3.0, EV: 2.5 };

const renderer = new THREE.WebGLRenderer( { antialias: true, outputBufferType: THREE.HalfFloatType } );
renderer.setSize( window.innerWidth, window.innerHeight );
renderer.setPixelRatio( Math.min( window.devicePixelRatio || 1, 2 ) );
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
dirLight.position.set( 11.4, 15, - 5.3 );
dirLight.castShadow = true;
dirLight.shadow.mapSize.setScalar( 4096 );
dirLight.shadow.camera.near = 0.5;
dirLight.shadow.camera.far = 60;
dirLight.shadow.radius = 4;
scene.add( dirLight );

const hemiLight = new THREE.HemisphereLight( 0xc8d8e8, 0x7a8a5a, 2 );
hemiLight.position.copy( dirLight.position );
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

function showNotice( message ) {
	const banner = document.getElementById( 'notice-banner' );
	if ( ! banner ) return;
	banner.textContent = message;
	banner.style.display = 'block';
	window.setTimeout( () => {
		banner.style.display = 'none';
	}, 4500 );
}

async function loadModels() {
	const progressEl = document.getElementById( 'loading-progress' );
	let loaded = 0;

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

				loaded ++;
				if ( progressEl ) {
					progressEl.textContent = `Loading 3D assets (${ loaded }/${ modelNames.length })...`;
				}
				resolve();
			}, undefined, reject );
		} )
	);

	await Promise.all( promises );
}

async function init() {
	const loadingOverlay = document.getElementById( 'loading-overlay' );
	const progressEl = document.getElementById( 'loading-progress' );
	const retryBtn = document.getElementById( 'btn-retry-load' );

	const mapParam = new URLSearchParams( window.location.search ).get( 'map' );
	const editorLink = document.getElementById( 'editor-link' );
	if ( mapParam && editorLink ) {
		editorLink.href = 'editor.html?map=' + encodeURIComponent( mapParam );
	}

	try {
		registerAll();
		await loadModels();
		if ( loadingOverlay ) loadingOverlay.style.display = 'none';
	} catch ( err ) {
		console.error( 'Asset loading failed:', err );
		if ( progressEl ) progressEl.textContent = 'Failed to load 3D assets. Please check your connection and retry.';
		if ( retryBtn ) {
			retryBtn.style.display = 'inline-block';
			retryBtn.onclick = () => window.location.reload();
		}
		return;
	}

	let customCells = null;
	let spawn = null;

	if ( mapParam ) {
		try {
			const decoded = decodeCells( mapParam );
			const check = validateTrackCells( decoded );
			if ( check.valid ) {
				customCells = decoded;
				spawn = computeSpawnPosition( customCells );
			} else {
				showNotice( `Invalid custom track (${ check.reason }) — loaded default track.` );
			}
		} catch {
			showNotice( 'Malformed ?map= parameter — loaded default track.' );
		}
	}

	const activeCells = customCells || TRACK_CELLS;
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

	const playerSpawnPos = spawn ? spawn.position : [ 3.5, 0.5, 5 ];
	const playerSpawnAngle = spawn ? spawn.angle : 0;

	const sphereBody = createSphereBody( world, playerSpawnPos );
	const vehicle = new Vehicle();
	vehicle.rigidBody = sphereBody;
	vehicle.physicsWorld = world;
	vehicle.spawnPosition = [ ...playerSpawnPos ];
	vehicle.spawnAngle = playerSpawnAngle;
	vehicle.spherePos.set( playerSpawnPos[ 0 ], playerSpawnPos[ 1 ], playerSpawnPos[ 2 ] );
	vehicle.prevModelPos.set( playerSpawnPos[ 0 ], 0, playerSpawnPos[ 2 ] );
	vehicle.container.rotation.y = playerSpawnAngle;

	const settings = loadPlayerSettings();
	const carList = [
		'vehicle-truck-yellow', 'vehicle-truck-green', 'vehicle-truck-purple', 'vehicle-truck-red',
		'raceCarGreen', 'raceCarOrange', 'raceCarRed', 'raceCarWhite',
	];
	const carDisplayNames = [
		'Truck Yellow', 'Truck Green', 'Truck Purple', 'Truck Red',
		'RaceCar Green', 'RaceCar Orange', 'RaceCar Red', 'RaceCar White',
	];
	let currentCarIdx = Math.max( 0, Math.min( carList.length - 1, Number( settings.carIdx ) || 4 ) );

	const vehicleGroup = vehicle.init( models[ carList[ currentCarIdx ] ] );
	scene.add( vehicleGroup );
	dirLight.target = vehicleGroup;

	const cam = new Camera();
	scene.add( cam.debug );

	const controls = new Controls();
	const particles = new SmokeTrails( scene );
	const driftMarks = new DriftMarks( scene, mapParam );

	const audio = new GameAudio();
	audio.init( cam.camera );
	audio.setEngineType( settings.engineType );
	audio.setMuted( settings.muted );
	audio.setMasterVolume( settings.masterVolume );
	vehicle.enginePowerMultiplier = POWER_MAP[ settings.engineType ] || 1.0;

	// UI References
	let gameState = 'MENU'; // MENU | COUNTDOWN | PLAYING | FINISHED
	let countdownRemaining = 0;
	let activeMenu = 'menu-start';
	const uiLayer = document.getElementById( 'ui-layer' );
	const btnPause = document.getElementById( 'btn-pause' );
	const carPreviewName = document.getElementById( 'car-preview-name' );
	const raceHud = document.getElementById( 'race-hud' );
	const hudPosition = document.getElementById( 'hud-position' );
	const hudLap = document.getElementById( 'hud-lap' );
	const countdownBanner = document.getElementById( 'countdown-banner' );
	const finishSummary = document.getElementById( 'finish-summary' );

	const menuIds = [ 'menu-start', 'menu-maps', 'menu-garage', 'menu-settings', 'menu-finish' ];
	function showMenu( menuId ) {
		activeMenu = menuId;
		for ( const id of menuIds ) {
			const el = document.getElementById( id );
			if ( el ) el.style.display = id === menuId ? 'block' : 'none';
		}
	}

	function enterMenu( menuId = 'menu-start' ) {
		gameState = 'MENU';
		audio.silence();
		uiLayer.style.display = 'flex';
		window.setTimeout( () => { uiLayer.style.opacity = '1'; }, 10 );
		btnPause.style.display = 'none';
		if ( raceHud ) raceHud.style.display = 'none';
		if ( editorLink ) editorLink.style.display = 'inline-block';
		showMenu( menuId );
	}

	function startRaceCountdown() {
		gameState = 'COUNTDOWN';
		countdownRemaining = 3.0;
		uiLayer.style.opacity = '0';
		window.setTimeout( () => { uiLayer.style.display = 'none'; }, 250 );
		btnPause.style.display = 'block';
		if ( raceHud ) raceHud.style.display = 'block';
		if ( editorLink ) editorLink.style.display = 'none';
		audio.listener?.context?.resume?.();
	}

	function populateMapList() {
		const list = document.getElementById( 'map-list' );
		if ( ! list ) return;
		list.textContent = '';

		const defaultBtn = document.createElement( 'button' );
		defaultBtn.type = 'button';
		defaultBtn.className = 'menu-btn secondary';
		defaultBtn.textContent = 'Default Circuit';
		defaultBtn.addEventListener( 'click', () => { window.location.href = 'index.html'; } );
		list.appendChild( defaultBtn );

		const savedTracks = listSavedTracks();
		for ( const track of savedTracks ) {
			const row = document.createElement( 'div' );
			row.className = 'map-row';

			const playBtn = document.createElement( 'button' );
			playBtn.type = 'button';
			playBtn.className = 'menu-btn secondary';
			playBtn.textContent = track.name;
			playBtn.addEventListener( 'click', () => {
				window.location.href = 'index.html?map=' + encodeURIComponent( track.encoded );
			} );

			const delBtn = document.createElement( 'button' );
			delBtn.type = 'button';
			delBtn.className = 'map-del-btn';
			delBtn.textContent = '✕';
			delBtn.setAttribute( 'aria-label', `Delete ${ track.name }` );
			delBtn.addEventListener( 'click', () => {
				deleteSavedTrack( track.id );
				populateMapList();
			} );

			row.appendChild( playBtn );
			row.appendChild( delBtn );
			list.appendChild( row );
		}
	}

	document.getElementById( 'btn-play' )?.addEventListener( 'click', startRaceCountdown );
	btnPause?.addEventListener( 'click', () => enterMenu( 'menu-start' ) );
	document.getElementById( 'btn-create-map' )?.addEventListener( 'click', () => {
		window.location.href = 'editor.html';
	} );
	document.getElementById( 'btn-garage' )?.addEventListener( 'click', () => {
		carPreviewName.textContent = carDisplayNames[ currentCarIdx ];
		showMenu( 'menu-garage' );
	} );
	document.getElementById( 'btn-settings' )?.addEventListener( 'click', () => showMenu( 'menu-settings' ) );
	document.getElementById( 'btn-maps' )?.addEventListener( 'click', () => {
		populateMapList();
		showMenu( 'menu-maps' );
	} );
	document.getElementById( 'btn-back-maps' )?.addEventListener( 'click', () => showMenu( 'menu-start' ) );
	document.getElementById( 'btn-back-garage' )?.addEventListener( 'click', () => showMenu( 'menu-start' ) );
	document.getElementById( 'btn-back-settings' )?.addEventListener( 'click', () => showMenu( 'menu-start' ) );
	document.getElementById( 'btn-select-car' )?.addEventListener( 'click', () => showMenu( 'menu-start' ) );
	document.getElementById( 'btn-race-again' )?.addEventListener( 'click', () => window.location.reload() );
	document.getElementById( 'btn-finish-menu' )?.addEventListener( 'click', () => enterMenu( 'menu-start' ) );

	document.getElementById( 'btn-prev-car' )?.addEventListener( 'click', () => {
		currentCarIdx = ( currentCarIdx - 1 + carList.length ) % carList.length;
		vehicle.changeModel( models[ carList[ currentCarIdx ] ] );
		carPreviewName.textContent = carDisplayNames[ currentCarIdx ];
		savePlayerSettings( { carIdx: currentCarIdx } );
	} );

	document.getElementById( 'btn-next-car' )?.addEventListener( 'click', () => {
		currentCarIdx = ( currentCarIdx + 1 ) % carList.length;
		vehicle.changeModel( models[ carList[ currentCarIdx ] ] );
		carPreviewName.textContent = carDisplayNames[ currentCarIdx ];
		savePlayerSettings( { carIdx: currentCarIdx } );
	} );

	const engineSelect = document.getElementById( 'engine-select' );
	if ( engineSelect ) {
		engineSelect.value = settings.engineType;
		engineSelect.addEventListener( 'change', ( e ) => {
			const type = e.target.value;
			audio.setEngineType( type );
			vehicle.enginePowerMultiplier = POWER_MAP[ type ] || 1.0;
			savePlayerSettings( { engineType: type } );
		} );
	}

	let aiDifficulty = settings.aiDifficulty;
	const diffSelect = document.getElementById( 'difficulty-select' );
	if ( diffSelect ) {
		diffSelect.value = aiDifficulty;
		diffSelect.addEventListener( 'change', ( e ) => {
			aiDifficulty = e.target.value;
			aiControllers.forEach( ( ai ) => { ai.difficulty = aiDifficulty; } );
			savePlayerSettings( { aiDifficulty } );
		} );
	}

	const muteBtn = document.getElementById( 'btn-mute-toggle' );
	const volSlider = document.getElementById( 'audio-volume' );
	if ( muteBtn ) {
		muteBtn.textContent = settings.muted ? 'MUTE: ON' : 'MUTE: OFF';
		muteBtn.addEventListener( 'click', () => {
			const nextMuted = ! audio.muted;
			audio.setMuted( nextMuted );
			muteBtn.textContent = nextMuted ? 'MUTE: ON' : 'MUTE: OFF';
			savePlayerSettings( { muted: nextMuted } );
		} );
	}
	if ( volSlider ) {
		volSlider.value = String( Math.round( settings.masterVolume * 100 ) );
		volSlider.addEventListener( 'input', ( e ) => {
			const vol = Number( e.target.value ) / 100;
			audio.setMasterVolume( vol );
			savePlayerSettings( { masterVolume: vol } );
		} );
	}

	// Escape key pauses race or navigates back from submenus
	window.addEventListener( 'keydown', ( e ) => {
		if ( e.key !== 'Escape' ) return;
		if ( gameState === 'PLAYING' || gameState === 'COUNTDOWN' ) {
			enterMenu( 'menu-start' );
		} else if ( gameState === 'MENU' && activeMenu !== 'menu-start' ) {
			showMenu( 'menu-start' );
		}
	} );

	// AI Setup aligned along -forward of spawn.angle
	const aiBots = [];
	const aiControllers = [];
	const pathCurve = computeTrackPath( activeCells );
	const fwdX = Math.sin( playerSpawnAngle );
	const fwdZ = Math.cos( playerSpawnAngle );
	const rightX = Math.cos( playerSpawnAngle );
	const rightZ = - Math.sin( playerSpawnAngle );

	if ( pathCurve ) {
		const botCars = [ 'raceCarOrange', 'raceCarRed', 'raceCarWhite' ];
		for ( let i = 0; i < 3; i ++ ) {
			const backOffset = ( i + 1 ) * 2.4;
			const sideOffset = ( i % 2 === 0 ? 1 : - 1 ) * 0.9;
			const botSpawnPos = [
				playerSpawnPos[ 0 ] - fwdX * backOffset + rightX * sideOffset,
				0.5,
				playerSpawnPos[ 2 ] - fwdZ * backOffset + rightZ * sideOffset,
			];

			const botBody = createSphereBody( world, botSpawnPos );
			const botVehicle = new Vehicle();
			botVehicle.rigidBody = botBody;
			botVehicle.physicsWorld = world;
			botVehicle.spawnPosition = [ ...botSpawnPos ];
			botVehicle.spawnAngle = playerSpawnAngle;
			botVehicle.enginePowerMultiplier = 2.0;

			const group = botVehicle.init( models[ botCars[ i ] ] );
			group.rotation.y = playerSpawnAngle;
			botVehicle.spherePos.set( botSpawnPos[ 0 ], botSpawnPos[ 1 ], botSpawnPos[ 2 ] );
			scene.add( group );
			aiBots.push( botVehicle );

			const ai = new AIController( pathCurve );
			ai.difficulty = aiDifficulty;
			aiControllers.push( ai );
		}
	}

	const lapTimer = new LapTimer( customCells, mapParam );
	const allVehicles = [ vehicle, ...aiBots ];
	let playerLastT = 0;
	let playerLaps = 0;

	const _forward = new THREE.Vector3();
	const _camLead = new THREE.Vector3();
	const _tmpPt = new THREE.Vector3();

	function sampleProgressT( pos ) {
		if ( ! pathCurve ) return 0;
		let closestT = 0;
		let minDist = Infinity;
		for ( let t = 0; t < 1; t += 0.04 ) {
			pathCurve.getPointAt( t, _tmpPt );
			const d = pos.distanceToSquared( _tmpPt );
			if ( d < minDist ) {
				minDist = d;
				closestT = t;
			}
		}
		return closestT;
	}

	const contactListener = {
		onContactAdded( bodyA, bodyB ) {
			if ( bodyA !== sphereBody && bodyB !== sphereBody ) return;
			_forward.set( 0, 0, 1 ).applyQuaternion( vehicle.container.quaternion );
			_forward.y = 0;
			_forward.normalize();
			const impactVelocity = Math.abs( vehicle.modelVelocity.dot( _forward ) );
			audio.playImpact( impactVelocity );
		},
	};

	const timer = new THREE.Timer();

	function animate() {
		requestAnimationFrame( animate );

		timer.update();
		const dt = Math.min( timer.getDelta(), 0.1 );
		const input = controls.update();

		if ( input.changeCar && gameState === 'PLAYING' ) {
			currentCarIdx = ( currentCarIdx + 1 ) % carList.length;
			vehicle.changeModel( models[ carList[ currentCarIdx ] ] );
			savePlayerSettings( { carIdx: currentCarIdx } );
		}

		if ( gameState === 'COUNTDOWN' ) {
			countdownRemaining -= dt;
			if ( countdownBanner ) {
				countdownBanner.style.display = 'block';
				countdownBanner.textContent = countdownRemaining > 0.2 ? String( Math.ceil( countdownRemaining ) ) : 'GO!';
			}
			if ( countdownRemaining <= 0 ) {
				gameState = 'PLAYING';
				if ( countdownBanner ) {
					window.setTimeout( () => { countdownBanner.style.display = 'none'; }, 550 );
				}
			}
		}

		if ( gameState === 'PLAYING' ) {
			updateWorld( world, contactListener, dt );
			vehicle.update( dt, input );

			for ( let i = 0; i < aiBots.length; i ++ ) {
				const aiInput = aiControllers[ i ].update( aiBots[ i ], dt, allVehicles );
				aiBots[ i ].update( dt, aiInput );
			}

			particles.update( dt, vehicle );
			driftMarks.update( dt, vehicle );
			audio.update( dt, vehicle.linearSpeed / MAX_SPEED, input.z, vehicle.driftIntensity, vehicle.rpm, vehicle.gear );

			const hasInput = input.touchActive || Math.abs( input.x ) > 0.05 || Math.abs( input.z ) > 0.05;
			lapTimer.update( dt, vehicle.spherePos, hasInput );

			// Live race standings & lap completion
			const playerT = sampleProgressT( vehicle.spherePos );
			if ( playerLastT > 0.8 && playerT < 0.2 ) {
				playerLaps ++;
			}
			playerLastT = playerT;
			const playerScore = playerLaps + playerT;
			let rank = 1;
			for ( const ai of aiControllers ) {
				if ( ( ai.lapsCompleted + ai.lastT ) > playerScore ) rank ++;
			}
			if ( hudPosition ) hudPosition.textContent = `POS ${ rank }/${ aiBots.length + 1 }`;
			if ( hudLap ) hudLap.textContent = `LAP ${ Math.min( playerLaps + 1, TARGET_LAPS ) }/${ TARGET_LAPS }`;

			if ( playerLaps >= TARGET_LAPS ) {
				gameState = 'FINISHED';
				audio.silence();
				if ( finishSummary ) {
					finishSummary.textContent = `Finished P${ rank } of ${ aiBots.length + 1 } across ${ TARGET_LAPS } laps!`;
				}
				enterMenu( 'menu-finish' );
			}
		} else if ( gameState === 'MENU' ) {
			vehicle.container.rotateY( dt * 0.5 );
			audio.silence();
		}

		dirLight.position.set(
			vehicle.spherePos.x + 11.4,
			vehicle.spherePos.y + 16,
			vehicle.spherePos.z + 5.5
		);

		const mv = vehicle.modelVelocity;
		_camLead.set( 0, 0, 1 ).applyQuaternion( vehicle.container.quaternion ).multiplyScalar( Math.sqrt( mv.x * mv.x + mv.z * mv.z ) );
		cam.update( dt, vehicle.spherePos, _camLead );

		// Minimap with track cells & all racers
		const minimapCanvas = document.getElementById( 'minimap' );
		const uiDashboard = document.getElementById( 'dashboard' );
		const isRacing = gameState === 'PLAYING' || gameState === 'COUNTDOWN';

		if ( uiDashboard ) uiDashboard.style.display = isRacing ? 'block' : 'none';
		if ( minimapCanvas ) minimapCanvas.style.display = isRacing ? 'block' : 'none';

		if ( isRacing && minimapCanvas ) {
			const ctx = minimapCanvas.getContext( '2d' );
			ctx.clearRect( 0, 0, 150, 150 );

			const scale = 150 / ( Math.max( bounds.halfWidth, bounds.halfDepth ) * 2.2 );
			const offsetX = 75 - bounds.centerX * scale;
			const offsetZ = 75 - bounds.centerZ * scale;

			ctx.save();
			ctx.translate( offsetX, offsetZ );
			ctx.scale( scale, scale );

			// Draw track road tiles
			const cellSize = 4;
			for ( const cell of activeCells ) {
				if ( ! cell[ 2 ].startsWith( 'track-' ) ) continue;
				ctx.fillStyle = cell[ 2 ] === 'track-finish' ? '#ffffff' : 'rgba(255, 255, 255, 0.25)';
				ctx.fillRect( cell[ 0 ] * cellSize, cell[ 1 ] * cellSize, cellSize, cellSize );
			}

			// Draw AI opponents
			ctx.fillStyle = '#f97316';
			for ( const bot of aiBots ) {
				ctx.beginPath();
				ctx.arc( bot.spherePos.x, bot.spherePos.z, 2.2 / scale, 0, Math.PI * 2 );
				ctx.fill();
			}

			// Draw player
			ctx.fillStyle = '#5af168';
			ctx.beginPath();
			ctx.arc( vehicle.spherePos.x, vehicle.spherePos.z, 2.8 / scale, 0, Math.PI * 2 );
			ctx.fill();
			ctx.restore();
		}

		if ( isRacing && document.getElementById( 'speed-display' ) ) {
			const absSpeed = Math.abs( vehicle.linearSpeed );
			document.getElementById( 'speed-display' ).textContent = Math.round( absSpeed * 100 );

			const dashGear = document.getElementById( 'gear-indicator' );
			if ( vehicle.gear === - 1 ) dashGear.textContent = 'R';
			else if ( vehicle.gear === 0 ) dashGear.textContent = 'N';
			else dashGear.textContent = vehicle.gear;

			document.getElementById( 'rpm-display' ).textContent = Math.round( vehicle.rpm ) + ' RPM';
			document.getElementById( 'trans-mode-display' ).textContent = vehicle.transMode;
			document.getElementById( 'drive-mode-display' ).textContent = vehicle.driveMode;
			document.getElementById( 'mileage-display' ).textContent = vehicle.mileage.toFixed( 2 );

			const tachoBar = document.querySelector( '.tacho-bar' );
			if ( tachoBar ) {
				const rpmRatio = Math.max( 0, Math.min( 1, vehicle.rpm / 8000 ) );
				tachoBar.style.strokeDashoffset = 283 - ( 283 * rpmRatio );
				tachoBar.classList.remove( 'tacho-redline', 'tacho-yellow' );
				if ( vehicle.rpm > 7500 ) tachoBar.classList.add( 'tacho-redline' );
				else if ( vehicle.rpm > 6500 ) tachoBar.classList.add( 'tacho-yellow' );
			}
		}

		renderer.render( scene, cam.camera );
	}

	animate();
}

init();
