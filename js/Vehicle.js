import * as THREE from 'three';
import { rigidBody } from 'crashcat';

const _tmpVec = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _zAxis = new THREE.Vector3();
const _newZ = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3( 0, 1, 0 );

const SPEED_SCALE = 12.5;
const LINEAR_DAMP = 0.1;
export const MAX_SPEED = 1.5;

function lerpAngle( a, b, t ) {

	let diff = b - a;
	while ( diff > Math.PI ) diff -= Math.PI * 2;
	while ( diff < -Math.PI ) diff += Math.PI * 2;
	return a + diff * t;

}

export class Vehicle {

	constructor() {

		this.linearSpeed = 0;
		this.angularSpeed = 0;
		this.acceleration = 0;

		this.spherePos = new THREE.Vector3( 3.5, 0.5, 5 );
		this.sphereVel = new THREE.Vector3();

		this.rigidBody = null;
		this.physicsWorld = null;

		this.modelVelocity = new THREE.Vector3();
		this.prevModelPos = new THREE.Vector3( 3.5, 0, 5 );

		this.container = new THREE.Group();
		this.bodyNode = null;
		this.wheels = [];
		this.wheelFL = null;
		this.wheelFR = null;
		this.wheelBL = null;
		this.wheelBR = null;

		this.inputX = 0;
		this.inputZ = 0;

		this.driftIntensity = 0;

		// Gearbox & Engine
		this.gear = 1; // -1: R, 0: N, 1-6: Drive
		this.transMode = 'AUTO'; // AUTO, MANUAL
		this.driveModes = ['ECO', 'SPORT', 'SPORT_PLUS'];
		this.driveModeIdx = 1;
		this.driveMode = this.driveModes[this.driveModeIdx];
		this.rpm = 800;
		this.mileage = 0; // Total distance
		this.gearMaxSpeeds = [ 0.3, 0.6, 0.9, 1.2, 1.45, 1.7 ]; // Max linearSpeed per gear
		this.enginePowerMultiplier = 1.0;

	}

	changeModel( model ) {

		this.container.clear();
		this.wheels = [];
		this.wheelFL = null;
		this.wheelFR = null;
		this.wheelBL = null;
		this.wheelBR = null;
		this.bodyNode = null;
		
		this.init( model );

	}

	init( model ) {

		const vehicleModel = model.clone();

		this.container.add( vehicleModel );

		// Find body and wheel nodes
		vehicleModel.traverse( ( child ) => {

			const name = child.name.toLowerCase();

			if ( name === 'body' ) {

				child.rotation.order = 'YXZ';
				this.bodyNode = child;

			} else if ( name.includes( 'wheel' ) ) {

				child.rotation.order = 'YXZ';
				this.wheels.push( child );

				if ( name.includes( 'front' ) && name.includes( 'left' ) ) this.wheelFL = child;
				if ( name.includes( 'front' ) && name.includes( 'right' ) ) this.wheelFR = child;
				if ( name.includes( 'back' ) && name.includes( 'left' ) ) this.wheelBL = child;
				if ( name.includes( 'back' ) && name.includes( 'right' ) ) this.wheelBR = child;

			}

			if ( child.isMesh ) {

				child.castShadow = true;
				child.receiveShadow = true;

			}

		} );

		return this.container;

	}

	update( dt, controlsInput ) {

		this.inputX = controlsInput.x;
		this.inputZ = controlsInput.z;

		if ( controlsInput.touchActive && ( this.inputX !== 0 || this.inputZ !== 0 ) ) {

			// Touch: orient toward joystick vector while feeding unified drivetrain/RPM/mileage below
			const targetAngle = Math.atan2( this.inputX, this.inputZ );
			_quat.setFromAxisAngle( _up, targetAngle );
			this.container.quaternion.slerp( _quat, 1 - Math.exp( - 3 * dt ) );

			_forward.set( 0, 0, 1 ).applyQuaternion( this.container.quaternion );
			const cross = _forward.x * this.inputZ - _forward.z * this.inputX;
			this.inputX = THREE.MathUtils.clamp( - cross * 2, - 1, 1 );
			this.inputZ = 1.0;

		}

		{

			// Unified steering, gearbox, RPM, and mileage for keyboard, gamepad, and touch
			if ( ! controlsInput.touchActive ) {
				let direction = Math.sign( this.linearSpeed );
				if ( direction === 0 ) direction = Math.abs( this.inputZ ) > 0.1 ? Math.sign( this.inputZ ) : 1;

				const steeringGrip = THREE.MathUtils.clamp( Math.abs( this.linearSpeed ), 0.2, 1.0 );

				const targetAngular = - this.inputX * steeringGrip * 4 * direction;
				this.angularSpeed = THREE.MathUtils.lerp( this.angularSpeed, targetAngular, dt * 4 );

				this.container.rotateY( this.angularSpeed * dt );
			}

			// Toggle modes
			if (controlsInput.toggleTrans) {
				this.transMode = this.transMode === 'AUTO' ? 'MANUAL' : 'AUTO';
			}
			if (controlsInput.toggleMode) {
				this.driveModeIdx = (this.driveModeIdx + 1) % this.driveModes.length;
				this.driveMode = this.driveModes[this.driveModeIdx];
			}

			// Manual Shifting
			if (controlsInput.shiftUp && this.gear < 6) this.gear++;
			if (controlsInput.shiftDown && this.gear > -1) this.gear--;

			const targetSpeed = this.inputZ;

			let currentMaxSpeed = 0;
			if (this.gear > 0) currentMaxSpeed = this.gearMaxSpeeds[this.gear - 1];
			else if (this.gear === -1) currentMaxSpeed = 0.5;

			// Calculate RPM
			let rpmRatio = 0;
			if (this.gear > 0) {
				rpmRatio = Math.max(0, this.linearSpeed) / currentMaxSpeed;
			} else if (this.gear === -1) {
				rpmRatio = Math.max(0, -this.linearSpeed) / currentMaxSpeed;
			} else {
				rpmRatio = Math.max(0, targetSpeed);
			}
			this.rpm = THREE.MathUtils.lerp(this.rpm, 800 + rpmRatio * 7200, dt * 5);
			if (this.rpm > 8000) this.rpm = 8000 + (Math.random() * 100 - 50); // Rev limiter bounce

			// Automatic Shifting
			if (this.transMode === 'AUTO' && this.gear > 0) {
				let shiftRpm = 7000;
				if (this.driveMode === 'ECO') shiftRpm = 4500;
				else if (this.driveMode === 'SPORT') shiftRpm = 6500;

				if (this.rpm > shiftRpm && this.gear < 6 && targetSpeed > 0) {
					this.gear++;
				} else if (this.rpm < 2500 && this.gear > 1) {
					this.gear--;
				}
			}

			if ( targetSpeed < 0 && this.linearSpeed > 0.01 ) {
				// Braking
				this.linearSpeed = THREE.MathUtils.lerp( this.linearSpeed, 0.0, dt * 8 );
			} else if ( targetSpeed < 0 ) {
				// Reverse / braking in reverse
				if (this.gear === -1) {
					this.linearSpeed = THREE.MathUtils.lerp( this.linearSpeed, -currentMaxSpeed, dt * 2 );
				} else if (this.transMode === 'AUTO' && this.linearSpeed <= 0.05) {
					this.gear = -1;
				} else if (this.gear > 0) {
					this.linearSpeed = THREE.MathUtils.lerp( this.linearSpeed, 0, dt * 8 );
				}
			} else if ( targetSpeed > 0 ) {
				// Accelerating
				if (this.gear === -1 && this.transMode === 'AUTO' && this.linearSpeed > -0.05) {
					this.gear = 1;
				}
				if (this.gear > 0) {
					let power = 0.4 * this.enginePowerMultiplier;
					if (this.driveMode === 'ECO') power = 0.25 * this.enginePowerMultiplier;
					else if (this.driveMode === 'SPORT') power = 0.5 * this.enginePowerMultiplier;
					else if (this.driveMode === 'SPORT_PLUS') power = 0.65 * this.enginePowerMultiplier;

					let gearAccel = 1 + (6 - this.gear) * 0.2;
					// Apply power only if below redline
					if (this.rpm < 8000) {
						this.linearSpeed = THREE.MathUtils.lerp( this.linearSpeed, currentMaxSpeed, dt * power * gearAccel * targetSpeed );
					}
				} else if (this.gear === -1) {
					this.linearSpeed = THREE.MathUtils.lerp( this.linearSpeed, 0, dt * 8 );
				}
			} else {
				// Coasting
				this.linearSpeed = THREE.MathUtils.lerp( this.linearSpeed, 0, dt * 0.5 );
			}

			this.mileage += Math.abs(this.linearSpeed) * dt * 0.005; // Arbitrary scale for KM

		}

		_tmpVec.set( 0, 1, 0 ).applyQuaternion( this.container.quaternion );

		if ( _tmpVec.y > 0.5 ) {

			const targetQuat = this.alignWithY( this.container.quaternion, _up );
			this.container.quaternion.slerp( targetQuat, 0.2 );

		}

		this.linearSpeed *= Math.max( 0, 1 - LINEAR_DAMP * dt );

		if ( this.rigidBody ) {

			_forward.set( 0, 0, 1 ).applyQuaternion( this.container.quaternion );
			_forward.y = 0;
			_forward.normalize();

			_right.set( 1, 0, 0 ).applyQuaternion( this.container.quaternion );
			_right.y = 0;
			_right.normalize();

			const angvel = this.rigidBody.motionProperties.angularVelocity;
			const drive = this.linearSpeed * 100 * dt;

			rigidBody.setAngularVelocity( this.physicsWorld, this.rigidBody, [
				angvel[ 0 ] + _right.x * drive,
				angvel[ 1 ],
				angvel[ 2 ] + _right.z * drive
			] );

			const pos = this.rigidBody.position;
			this.spherePos.set( pos[ 0 ], pos[ 1 ], pos[ 2 ] );

			const vel = this.rigidBody.motionProperties.linearVelocity;
			this.sphereVel.set( vel[ 0 ], vel[ 1 ], vel[ 2 ] );

		}

		this.acceleration = THREE.MathUtils.lerp(
			this.acceleration,
			this.linearSpeed + ( 0.25 * this.linearSpeed * Math.abs( this.linearSpeed ) ),
			dt
		);

		if ( this.spherePos.y < - 10 ) {

			const respawnPos = this.spawnPosition || [ 3.5, 0.5, 5 ];
			const respawnAngle = typeof this.spawnAngle === 'number' ? this.spawnAngle : 0;

			if ( this.rigidBody ) {

				rigidBody.setPosition( this.physicsWorld, this.rigidBody, respawnPos, false );
				rigidBody.setLinearVelocity( this.physicsWorld, this.rigidBody, [ 0, 0, 0 ] );
				rigidBody.setAngularVelocity( this.physicsWorld, this.rigidBody, [ 0, 0, 0 ] );

			}

			this.spherePos.set( respawnPos[ 0 ], respawnPos[ 1 ], respawnPos[ 2 ] );
			this.sphereVel.set( 0, 0, 0 );
			this.linearSpeed = 0;
			this.angularSpeed = 0;
			this.acceleration = 0;
			this.container.rotation.set( 0, respawnAngle, 0 );
			this.container.quaternion.setFromAxisAngle( _up, respawnAngle );

		}

		this.container.position.set(
			this.spherePos.x,
			this.spherePos.y - 0.5,
			this.spherePos.z
		);

		if ( dt > 0 ) {

			this.modelVelocity.subVectors( this.container.position, this.prevModelPos ).divideScalar( dt );
			this.prevModelPos.copy( this.container.position );

		}

		this.updateBody( dt );
		this.updateWheels( dt );

		this.driftIntensity = Math.abs( this.linearSpeed - this.acceleration ) +
			( this.bodyNode ? Math.abs( this.bodyNode.rotation.z ) * 2 : 0 );

	}

	alignWithY( quaternion, newY ) {

		_zAxis.set( 0, 0, 1 ).applyQuaternion( quaternion );
		const xAxis = _tmpVec.crossVectors( _zAxis, newY ).negate().normalize();
		_newZ.crossVectors( xAxis, newY ).normalize();

		_mat4.makeBasis( xAxis, newY, _newZ );
		return _quat.setFromRotationMatrix( _mat4 );

	}

	updateBody( dt ) {

		if ( ! this.bodyNode ) return;

		this.bodyNode.rotation.x = lerpAngle(
			this.bodyNode.rotation.x,
			-( this.linearSpeed - this.acceleration ) / 6,
			dt * 10
		);

		this.bodyNode.rotation.z = lerpAngle(
			this.bodyNode.rotation.z,
			-( this.inputX / 5 ) * this.linearSpeed,
			dt * 5
		);

		this.bodyNode.position.y = THREE.MathUtils.lerp( this.bodyNode.position.y, 0.3, dt * 5 );

	}

	updateWheels( dt ) {

		for ( const wheel of this.wheels ) {

			wheel.rotation.x += this.acceleration * dt * 60;

		}

		if ( this.wheelFL ) {

			this.wheelFL.rotation.y = lerpAngle( this.wheelFL.rotation.y, -this.inputX / 1.5, dt * 10 );

		}

		if ( this.wheelFR ) {

			this.wheelFR.rotation.y = lerpAngle( this.wheelFR.rotation.y, -this.inputX / 1.5, dt * 10 );

		}

	}

}
