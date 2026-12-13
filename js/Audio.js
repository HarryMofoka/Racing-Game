import * as THREE from 'three';

function remap( value, inMin, inMax, outMin, outMax ) {

	return outMin + ( outMax - outMin ) * ( ( value - inMin ) / ( inMax - inMin ) );

}

const NUM_GEARS = 6;

const ENGINE_PROFILES = {
	'i4': { PITCH_LOW: [ 1.05, 1.15, 1.25, 1.30, 1.35, 1.40 ], PITCH_HIGH: [ 3.5, 3.2, 2.9, 2.6, 2.4, 2.2 ], VOL_MULT: 1.0, FILTER_MAX: 7000 },
	'i6': { PITCH_LOW: [ 1.20, 1.30, 1.40, 1.45, 1.50, 1.55 ], PITCH_HIGH: [ 4.0, 3.6, 3.2, 2.9, 2.6, 2.4 ], VOL_MULT: 1.0, FILTER_MAX: 8000 },
	'V8': { PITCH_LOW: [ 0.70, 0.80, 0.90, 0.95, 1.00, 1.05 ], PITCH_HIGH: [ 2.4, 2.1, 1.9, 1.7, 1.6, 1.5 ], VOL_MULT: 1.2, FILTER_MAX: 4000 },
	'V10':{ PITCH_LOW: [ 1.50, 1.60, 1.70, 1.80, 1.90, 2.00 ], PITCH_HIGH: [ 5.0, 4.6, 4.2, 3.9, 3.6, 3.4 ], VOL_MULT: 0.9, FILTER_MAX: 10000 },
	'V12':{ PITCH_LOW: [ 1.30, 1.40, 1.50, 1.60, 1.70, 1.80 ], PITCH_HIGH: [ 4.5, 4.1, 3.8, 3.5, 3.3, 3.1 ], VOL_MULT: 1.1, FILTER_MAX: 12000 },
	'EV': { PITCH_LOW: [ 2.0, 2.0, 2.0, 2.0, 2.0, 2.0 ],       PITCH_HIGH: [ 8.0, 8.0, 8.0, 8.0, 8.0, 8.0 ], VOL_MULT: 0.5, FILTER_MAX: 15000 }
};

const FILTER_CUTOFF_MIN = 700;

export class GameAudio {

	constructor() {

		this.listener = null;
		this.engineSound = null;
		this.engineLayerSound = null;
		this.engineFilter = null;
		this.skidSound = null;
		this.impactBuffer = null;
		this.impactPool = [];
		this.impactIndex = 0;
		this.ready = false;
		this.unlocked = false;
		this.engineType = 'i4';
		this.muted = false;
		this.masterVolume = 0.85;

	}

	setMuted( muted ) {
		this.muted = Boolean( muted );
		if ( this.muted ) this.silence();
	}

	setMasterVolume( volume ) {
		this.masterVolume = THREE.MathUtils.clamp( Number( volume ) || 0, 0, 1 );
		if ( this.masterVolume === 0 ) this.silence();
	}

	silence() {
		if ( ! this.ready ) return;
		this.engineSound?.setVolume( 0 );
		this.engineLayerSound?.setVolume( 0 );
		this.skidSound?.setVolume( 0 );
	}

	setEngineType( type ) {
		if (ENGINE_PROFILES[type]) {
			this.engineType = type;
		}
	}

	init( camera ) {

		this.listener = new THREE.AudioListener();
		camera.add( this.listener );

		const loader = new THREE.AudioLoader();

		this.engineSound = new THREE.Audio( this.listener );
		this.engineLayerSound = new THREE.Audio( this.listener );

		this.engineFilter = this.listener.context.createBiquadFilter();
		this.engineFilter.type = 'lowpass';
		this.engineFilter.Q.value = 0.7;
		this.engineFilter.frequency.value = FILTER_CUTOFF_MIN;
		this.engineSound.setFilter( this.engineFilter );

		this.skidSound = new THREE.Audio( this.listener );

		loader.load( 'audio/engine.ogg', ( buffer ) => {

			this.engineSound.setBuffer( buffer );
			this.engineSound.setLoop( true );
			this.engineSound.setVolume( 0 );

			this.engineLayerSound.setBuffer( buffer );
			this.engineLayerSound.setLoop( true );
			this.engineLayerSound.setVolume( 0 );

			this.checkReady();

		}, undefined, ( err ) => { console.warn( 'Failed to load audio/engine.ogg:', err ); } );

		loader.load( 'audio/skid.ogg', ( buffer ) => {

			this.skidSound.setBuffer( buffer );
			this.skidSound.setLoop( true );
			this.skidSound.setVolume( 0 );
			this.checkReady();

		}, undefined, ( err ) => { console.warn( 'Failed to load audio/skid.ogg:', err ); } );

		loader.load( 'audio/impact.ogg', ( buffer ) => {

			this.impactBuffer = buffer;

			for ( let i = 0; i < 3; i ++ ) {

				const sound = new THREE.Audio( this.listener );
				sound.setBuffer( buffer );
				this.impactPool.push( sound );

			}

		}, undefined, ( err ) => { console.warn( 'Failed to load audio/impact.ogg:', err ); } );

		const unlock = () => {

			if ( this.unlocked ) return;
			this.unlocked = true;

			const ctx = this.listener.context;

			if ( ctx.state === 'suspended' ) {

				ctx.resume();

			}

			this.startSounds();

			window.removeEventListener( 'keydown', unlock );
			window.removeEventListener( 'click', unlock );
			window.removeEventListener( 'touchstart', unlock );

		};

		window.addEventListener( 'keydown', unlock );
		window.addEventListener( 'click', unlock );
		window.addEventListener( 'touchstart', unlock );

	}

	checkReady() {

		if ( this.engineSound.buffer && this.skidSound.buffer ) {

			this.ready = true;

			if ( this.unlocked ) this.startSounds();

		}

	}

	startSounds() {

		if ( ! this.ready ) return;

		if ( ! this.engineSound.isPlaying ) this.engineSound.play();
		if ( ! this.engineLayerSound.isPlaying ) this.engineLayerSound.play();
		if ( ! this.skidSound.isPlaying ) this.skidSound.play();

	}

	update( dt, speed, throttle, driftIntensity, realRpm, realGear ) {

		if ( ! this.ready ) return;
		if ( this.muted || this.masterVolume <= 0 ) {
			this.silence();
			return;
		}

		const absSpeed = THREE.MathUtils.clamp( Math.abs( speed ), 0, 1 );
		const load = THREE.MathUtils.clamp( Math.max( 0, throttle ), 0, 1 );

		// Use real RPM and Gear from the Vehicle physics
		const normalizedRpm = Math.max( 0, Math.min( 1, ( realRpm - 800 ) / 7200 ) );
		const audioGear = realGear <= 0 ? 0 : Math.min( realGear - 1, NUM_GEARS - 1 );

		const profile = ENGINE_PROFILES[ this.engineType ];

		const targetVol = remap( absSpeed + load * 0.5, 0, 1.5, 0.02, 0.25 ) * profile.VOL_MULT * this.masterVolume;
		const currentVol = this.engineSound.getVolume();
		const newVol = THREE.MathUtils.lerp( currentVol, targetVol, dt * 5 );
		this.engineSound.setVolume( newVol );
		this.engineLayerSound.setVolume( newVol * 0.4 );

		let pitch;
		if ( this.engineType === 'EV' ) {
			// absSpeed is normalized [0, 1]; remap across [0, 1] so EV reaches PITCH_HIGH (8.0)
			pitch = remap( absSpeed, 0, 1, profile.PITCH_LOW[ 0 ], profile.PITCH_HIGH[ 0 ] );
		} else {
			pitch = THREE.MathUtils.lerp( profile.PITCH_LOW[ audioGear ], profile.PITCH_HIGH[ audioGear ], normalizedRpm );
		}
		this.engineSound.setPlaybackRate( pitch );
		this.engineLayerSound.setPlaybackRate( pitch * 0.5 );

		let targetCutoff = remap( load, 0, 1, FILTER_CUTOFF_MIN, profile.FILTER_MAX );
		if (this.engineType === 'EV') targetCutoff = profile.FILTER_MAX; // Always bright for EV
		this.engineFilter.frequency.setTargetAtTime(
			targetCutoff,
			this.listener.context.currentTime,
			0.05
		);

		const shouldSkid = driftIntensity > 0.5;
		let skidVol = 0;

		if ( shouldSkid ) {

			skidVol = remap(
				THREE.MathUtils.clamp( driftIntensity, 0.5, 2.5 ),
				0.5, 2.5, 0.05, 0.3
			);

		}

		const curSkidVol = this.skidSound.getVolume();
		this.skidSound.setVolume( THREE.MathUtils.lerp( curSkidVol, skidVol * this.masterVolume, dt * 10 ) );

		const skidPitch = THREE.MathUtils.clamp( Math.abs( speed ), 1, 3 );
		const curSkidPitch = this.skidSound.getPlaybackRate();
		this.skidSound.setPlaybackRate( THREE.MathUtils.lerp( curSkidPitch, skidPitch, 0.1 ) );

	}

	playImpact( impactVelocity ) {

		if ( ! this.unlocked || this.impactPool.length === 0 ) return;

		const sound = this.impactPool[ this.impactIndex ];
		this.impactIndex = ( this.impactIndex + 1 ) % this.impactPool.length;

		if ( sound.isPlaying ) sound.stop();

		const volume = THREE.MathUtils.clamp( remap( impactVelocity, 0, 6, 0.01, 1.0 ), 0.01, 1.0 );
		sound.setVolume( volume );
		sound.play();

	}

}
