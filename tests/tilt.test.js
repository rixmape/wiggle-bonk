import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leanFromUp, upFromAngles, upFromGravity, steerFromLean, normaliseAngle, DEADZONE, sensitivityFromRange, FULL_LOCK_DEG, REACH } from '../src/tilt.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const G = 9.80665;

test('gravity and orientation angles agree on lean in portrait', () => {
  for (const beta of [10, 45, 80]) for (const gamma of [-30, -5, 0, 12, 40]) {
    const fromAngles = leanFromUp(upFromAngles(beta, gamma), 0);
    const up = upFromAngles(beta, gamma);
    const fromGravity = leanFromUp(upFromGravity({ x: up.x * G, y: up.y * G }), 0);
    near(fromAngles, fromGravity);
    assert.ok(Math.sign(fromAngles) === Math.sign(gamma) || gamma === 0, `right tilt leans right at beta ${beta}`);
  }
});

test('lean stays continuous for an upright phone where gamma flips', () => {
  const rolled = (deg) => leanFromUp({ x: -Math.sin((deg * Math.PI) / 180), y: Math.cos((deg * Math.PI) / 180) }, 0);
  near(rolled(15), 15);
  near(leanFromUp(upFromAngles(75, 90), 0), 15, 1e-9);
  near(leanFromUp(upFromAngles(75, -90), 0), -15, 1e-9);
});

test('inverted gravity reports are corrected by the sign', () => {
  near(leanFromUp(upFromGravity({ x: 3, y: 9 }, -1), 0), -leanFromUp(upFromGravity({ x: 3, y: 9 }, 1), 0));
});

test('screen orientation angles remap the lean axis', () => {
  const up = { x: -0.3, y: 0.5 };
  near(leanFromUp(up, 180), -leanFromUp(up, 0));
  near(leanFromUp(up, 90), -leanFromUp(up, 270));
  near(leanFromUp(up, -90), leanFromUp(up, 270));
  assert.equal(normaliseAngle(-90), 270);
  assert.equal(normaliseAngle(450), 90);
  assert.equal(normaliseAngle(undefined), 0);
});

test('steering subtracts the calibrated neutral, scales, clamps and ignores jitter', () => {
  assert.equal(steerFromLean(20, 20, 1), 0);
  near(steerFromLean(32.5, 20, 1), 0.5);
  near(steerFromLean(32.5, 20, 2), 1);
  assert.equal(steerFromLean(-90, 0, 2.5), -1);
  assert.equal(steerFromLean(20 + 25 * DEADZONE * 0.9, 20, 1), 0);
});

test('calibrated range maps to full steer just before the comfy edge', () => {
  const spec = { min: 0.5, max: 2.5, step: 0.1 };
  const sens = sensitivityFromRange(20, -20, spec);
  near(sens, Math.round(FULL_LOCK_DEG / (20 * REACH) / 0.1) * 0.1, 1e-9);
  assert.equal(steerFromLean(20 * REACH + 1, 0, sens), 1);
  assert.equal(sensitivityFromRange(1, 1, spec), spec.max);
  assert.equal(sensitivityFromRange(80, 80, spec), spec.min);
});
