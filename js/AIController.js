import * as THREE from 'three';
import { MAX_SPEED } from './Vehicle.js';

export class AIController {

	constructor( pathCurve ) {
		this.path = pathCurve;
		this.difficulty = 'hard'; // easy, medium, hard, extreme
		this.prevError = 0;
		this.stuckTimer = 0;
		this.isReversing = false;
		this.lastT = 0;
		this.lapsCompleted = 0;

		// Pre-allocated scratch vectors (zero per-frame allocations)
		this._right = new THREE.Vector3();
		this._toTarget = new THREE.Vector3();
		this._farDir = new THREE.Vector3();
		this._currentDir = new THREE.Vector3();
		this._sep = new THREE.Vector3();
		this._samplePt = new THREE.Vector3();
		this._targetPos = new THREE.Vector3();
		this._farTargetPos = new THREE.Vector3();
	}

	update( vehicle, dt, otherVehicles = [] ) {
		if ( ! this.path ) {
			return { x: 0, z: 0, shiftUp: false, shiftDown: false, touchActive: false, toggleTrans: false, toggleMode: false, changeCar: false };
		}

		const pos = vehicle.spherePos;
		let closestT = 0;
		let minDist = Infinity;

		for ( let t = 0; t < 1; t += 0.02 ) {
			this.path.getPointAt( t, this._samplePt );
			const dist = pos.distanceToSquared( this._samplePt );
			if ( dist < minDist ) {
				minDist = dist;
				closestT = t;
			}
		}

		// Track lap wrap-around for live standings
		if ( this.lastT > 0.8 && closestT < 0.2 ) {
			this.lapsCompleted ++;
		}
		this.lastT = closestT;

		// Normalize speed against MAX_SPEED (1.5) instead of 40.0
		const speedFactor = THREE.MathUtils.clamp( Math.abs( vehicle.linearSpeed ) / MAX_SPEED, 0, 1 );

		let lookaheadDist = 0.05;
		if ( this.difficulty === 'extreme' ) lookaheadDist = 0.04 + speedFactor * 0.05;
		else if ( this.difficulty === 'hard' ) lookaheadDist = 0.055 + speedFactor * 0.065;
		else if ( this.difficulty === 'medium' ) lookaheadDist = 0.075 + speedFactor * 0.08;
		else lookaheadDist = 0.1 + speedFactor * 0.1;

		const targetT = ( closestT + lookaheadDist ) % 1.0;
		this.path.getPointAt( targetT, this._targetPos );

		this._right.set( - 1, 0, 0 ).applyQuaternion( vehicle.container.quaternion ).normalize();
		this._toTarget.subVectors( this._targetPos, pos ).normalize();

		let error = this._right.dot( this._toTarget );

		// Simple car-to-car avoidance / overtaking offset
		for ( const other of otherVehicles ) {
			if ( ! other || other === vehicle ) continue;
			this._sep.subVectors( pos, other.spherePos );
			this._sep.y = 0;
			const distSq = this._sep.lengthSq();
			if ( distSq > 0.001 && distSq < 9.0 ) {
				this._sep.normalize();
				const lateralPush = this._right.dot( this._sep );
				error += lateralPush * 0.35;
			}
		}

		const P = 3.0;
		const D = 0.5;
		const derivative = dt > 0 ? ( error - this.prevError ) / dt : 0;
		this.prevError = error;

		let steer = THREE.MathUtils.clamp( P * error + D * derivative, - 1, 1 );
		if ( this.difficulty === 'easy' ) steer = THREE.MathUtils.clamp( steer + ( Math.random() - 0.5 ) * 0.25, - 1, 1 );
		else if ( this.difficulty === 'medium' ) steer = THREE.MathUtils.clamp( steer + ( Math.random() - 0.5 ) * 0.08, - 1, 1 );

		this.path.getPointAt( ( targetT + 0.05 ) % 1.0, this._farTargetPos );
		this._farDir.subVectors( this._farTargetPos, this._targetPos ).normalize();
		this._currentDir.subVectors( this._targetPos, pos ).normalize();

		const cornerSharpness = 1.0 - Math.max( 0, this._currentDir.dot( this._farDir ) );
		let targetSpeed = 1.0;
		if ( this.difficulty === 'extreme' ) targetSpeed = 1.0 - cornerSharpness * 0.35;
		else if ( this.difficulty === 'hard' ) targetSpeed = 0.95 - cornerSharpness * 0.65;
		else if ( this.difficulty === 'medium' ) targetSpeed = 0.8 - cornerSharpness * 0.85;
		else targetSpeed = 0.65 - cornerSharpness * 0.95;

		let throttle = 0;
		if ( speedFactor < targetSpeed ) {
			throttle = 1.0;
		} else if ( speedFactor > targetSpeed + 0.12 ) {
			throttle = vehicle.linearSpeed > 0.1 ? - 1.0 : 0.0;
		}

		// Recovery / unstuck logic
		if ( Math.abs( vehicle.linearSpeed ) < 0.05 && ! this.isReversing ) {
			if ( throttle > 0 ) this.stuckTimer += dt;
		} else if ( ! this.isReversing ) {
			this.stuckTimer = 0;
		}

		if ( this.stuckTimer > 1.5 ) {
			this.isReversing = true;
		}

		if ( this.isReversing ) {
			this.stuckTimer += dt;
			throttle = - 1.0;
			steer = - steer;
			if ( this.stuckTimer > 3.0 ) {
				this.stuckTimer = 0;
				this.isReversing = false;
			}
		}

		if ( this.difficulty === 'easy' ) throttle *= 0.65;
		if ( this.difficulty === 'medium' ) throttle *= 0.82;

		// Rely on Vehicle AUTO transmission (do not emit conflicting manual shiftUp/shiftDown)
		return {
			x: steer,
			z: throttle,
			shiftUp: false,
			shiftDown: false,
			touchActive: false,
			toggleTrans: false,
			toggleMode: false,
			changeCar: false,
		};
	}

}
