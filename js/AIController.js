import * as THREE from 'three';

export class AIController {

	constructor(pathCurve) {
		this.path = pathCurve;
		this.difficulty = 'hard'; // easy, medium, hard, extreme
		
		// PID controller for steering
		this.prevError = 0;
		this.integral = 0;
	}

	update(vehicle, dt) {
		if (!this.path) return { x: 0, z: 0, shiftUp: false, shiftDown: false };

		// 1. Find closest point on path
		const pos = vehicle.spherePos;
		let closestT = 0;
		let minDist = Infinity;
		
		// Sample the path to find closest t
		// A full loop is t=0 to 1
		for (let t = 0; t <= 1; t += 0.02) {
			const pt = this.path.getPointAt(t);
			const dist = pos.distanceToSquared(pt);
			if (dist < minDist) {
				minDist = dist;
				closestT = t;
			}
		}
		
		// 2. Look ahead based on speed
		let speedFactor = Math.abs(vehicle.linearSpeed) / 40.0; // Assume 40 is high speed
		
		let lookaheadDist = 0.05; // Base lookahead
		if (this.difficulty === 'extreme') lookaheadDist = 0.04 + speedFactor * 0.06;
		else if (this.difficulty === 'hard') lookaheadDist = 0.06 + speedFactor * 0.08;
		else if (this.difficulty === 'medium') lookaheadDist = 0.08 + speedFactor * 0.1;
		else if (this.difficulty === 'easy') lookaheadDist = 0.12 + speedFactor * 0.15;

		let targetT = (closestT + lookaheadDist) % 1.0;
		const targetPos = this.path.getPointAt(targetT);

		// 3. Calculate steering angle to targetPos
		const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicle.container.quaternion).normalize();
		const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(vehicle.container.quaternion).normalize();
		
		const toTarget = new THREE.Vector3().subVectors(targetPos, pos).normalize();
		
		// Cross product to get steering direction
		// Positive is right, negative is left
		let error = right.dot(toTarget);
		
		// PID
		const P = 3.0;
		const D = 0.5;
		let derivative = 0;
		if (dt > 0) derivative = (error - this.prevError) / dt;
		this.prevError = error;

		let steer = P * error + D * derivative;
		steer = THREE.MathUtils.clamp(steer, -1, 1);
		
		// Add some noise for lower difficulties
		if (this.difficulty === 'easy') steer += (Math.random() - 0.5) * 0.3;
		if (this.difficulty === 'medium') steer += (Math.random() - 0.5) * 0.1;

		// 4. Calculate throttle based on corner sharpness
		// Sample a point slightly further to see if there's a sharp turn
		const farTargetPos = this.path.getPointAt((targetT + 0.05) % 1.0);
		const farDir = new THREE.Vector3().subVectors(farTargetPos, targetPos).normalize();
		const currentDir = new THREE.Vector3().subVectors(targetPos, pos).normalize();
		
		const cornerSharpness = 1.0 - Math.max(0, currentDir.dot(farDir)); // 0 = straight, 1 = hairpin
		
		let targetSpeed = 1.0; // Max
		
		if (this.difficulty === 'extreme') {
			targetSpeed = 1.0 - cornerSharpness * 0.4;
		} else if (this.difficulty === 'hard') {
			targetSpeed = 1.0 - cornerSharpness * 0.8;
		} else if (this.difficulty === 'medium') {
			targetSpeed = 0.8 - cornerSharpness * 1.0;
		} else {
			targetSpeed = 0.6 - cornerSharpness * 1.2;
		}

		let throttle = 0;
		// linearSpeed maxes out around 2.0
		const normalizedSpeed = Math.abs(vehicle.linearSpeed) / 2.0;
		
		if (normalizedSpeed < targetSpeed) {
			throttle = 1.0; // Full gas
		} else if (normalizedSpeed > targetSpeed + 0.1) {
			// Brake if moving forward too fast.
			throttle = vehicle.linearSpeed > 0.1 ? -1.0 : 0.0; 
		}

		// Simple automatic shifting
		let shiftUp = false;
		let shiftDown = false;
		if (vehicle.rpm > 7500) shiftUp = true;
		if (vehicle.rpm < 4000) shiftDown = true;

		// Recovery/Unstuck logic
		if (Math.abs(vehicle.linearSpeed) < 0.05 && !this.isReversing) {
			// Only count stuck if we are trying to move forward but stuck
			if (throttle > 0) this.stuckTimer = (this.stuckTimer || 0) + dt;
		} else if (!this.isReversing) {
			this.stuckTimer = 0;
		}

		if (this.stuckTimer > 1.5) {
			this.isReversing = true;
		}

		if (this.isReversing) {
			this.stuckTimer += dt;
			throttle = -1.0; // Reverse!
			steer = -steer;  // Steer opposite
			if (this.stuckTimer > 3.0) {
				this.stuckTimer = 0; // Try going forward again
				this.isReversing = false;
			}
		}

		// Make them less perfect
		if (this.difficulty === 'easy') throttle *= 0.6;
		if (this.difficulty === 'medium') throttle *= 0.8;

		return {
			x: steer, // Steer positive = right
			z: throttle,
			shiftUp,
			shiftDown,
			touchActive: false,
			toggleTrans: false,
			toggleMode: false,
			changeCar: false
		};
	}

}
