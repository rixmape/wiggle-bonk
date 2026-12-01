/** Pure tilt maths: screen-relative left/right lean from gravity or orientation angles, and steering from it. */
const DEG = Math.PI / 180;
const G = 9.80665;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const DEADZONE = 0.06;
export const FULL_LOCK_DEG = 25;

/** Normalises a screen orientation angle to 0, 90, 180 or 270. */
export const normaliseAngle = (angle) => ((Math.round((Number(angle) || 0) / 90) * 90) % 360 + 360) % 360;

/** Lean to the screen's right in degrees, from an "up" vector in device axes (x right, y toward the top edge). */
export function leanFromUp(up, screenAngle) {
  const a = normaliseAngle(screenAngle);
  const rightComponent = { 0: -up.x, 90: -up.y, 180: up.x, 270: up.y }[a];
  return Math.asin(clamp(rightComponent, -1, 1)) / DEG;
}

/** Device-frame "up" from accelerationIncludingGravity (m/s²); sign is +1 for spec (Android) and -1 for inverted (older iOS) reports. */
export const upFromGravity = (acc, sign = 1) => ({ x: (sign * acc.x) / G, y: (sign * acc.y) / G });

/** Device-frame "up" from DeviceOrientation beta and gamma in degrees, free of the gamma-only upright instability. */
export const upFromAngles = (beta, gamma) => ({ x: -Math.sin(gamma * DEG) * Math.cos(beta * DEG), y: Math.sin(beta * DEG) });

/** Steering in [-1, 1] from a lean, the calibrated neutral lean and a sensitivity multiplier. */
export function steerFromLean(lean, neutral, sensitivity) {
  const v = clamp(((lean - neutral) / FULL_LOCK_DEG) * sensitivity, -1, 1);
  return Math.abs(v) < DEADZONE ? 0 : v;
}

export const MIN_RANGE_DEG = 5;
export const REACH = 0.85;

/** Sensitivity that maps the comfy lean range (degrees each way from neutral) to full steer just before its end. */
export function sensitivityFromRange(right, left, spec) {
  const range = (Math.abs(right) + Math.abs(left)) / 2;
  const raw = FULL_LOCK_DEG / (Math.max(range, MIN_RANGE_DEG) * REACH);
  return Number(clamp(Math.round(raw / spec.step) * spec.step, spec.min, spec.max).toFixed(2));
}
