import { test } from "node:test";
import assert from "node:assert/strict";
import {
  haversineM,
  distanceToSegmentM,
  nearestOnLine,
  pointInPolygonRings,
  evaluateGuess,
  pointsForDistance,
  applyHints,
  pickRandom,
  MAX_POINTS,
} from "../js/geo.js";

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b} (tol ${tol})`);

test("haversine: 0.01 grader lat ≈ 1112 m", () => {
  const d = haversineM([-16.9, 65.6], [-16.9, 65.61]);
  close(d, 1112, 3);
});

test("punkt-til-segment: vinkelret nedfald fra midt på segment", () => {
  // Segment langs breddegrad 65.6 fra lon -16.91 til -16.89; klik 0.001 grader nord
  const r = distanceToSegmentM([-16.9, 65.601], [-16.91, 65.6], [-16.89, 65.6]);
  close(r.distance, 111.2, 1);
  close(r.point[0], -16.9, 1e-6);
  close(r.point[1], 65.6, 1e-6);
});

test("punkt-til-segment: klemmes til endepunkt", () => {
  const r = distanceToSegmentM([-16.0, 65.6], [-16.91, 65.6], [-16.89, 65.6]);
  close(r.point[0], -16.89, 1e-6);
});

test("nearestOnLine vælger korrekt segment", () => {
  const line = [
    [-16.9, 65.6],
    [-16.9, 65.7],
    [-16.8, 65.7],
  ];
  // Klik nær det vandrette segment (lat 65.7): nærmeste punkt er (-16.8, 65.7)
  const r = nearestOnLine([-16.8, 65.69], line);
  close(r.point[0], -16.8, 1e-6);
  close(r.point[1], 65.7, 1e-6);
});

test("point-in-polygon: inde, ude og hul", () => {
  const outer = [
    [0, 0],
    [0, 10],
    [10, 10],
    [10, 0],
    [0, 0],
  ];
  const hole = [
    [4, 4],
    [4, 6],
    [6, 6],
    [6, 4],
    [4, 4],
  ];
  assert.equal(pointInPolygonRings([5, 5], [outer]), true);
  assert.equal(pointInPolygonRings([15, 5], [outer]), false);
  assert.equal(pointInPolygonRings([5, 5], [outer, hole]), false);
  assert.equal(pointInPolygonRings([1, 1], [outer, hole]), true);
});

test("pointsForDistance: eksponentiel fald", () => {
  assert.equal(pointsForDistance(0), MAX_POINTS);
  assert.equal(pointsForDistance(500), 368);
  assert.equal(pointsForDistance(1000), 135);
});

test("evaluateGuess: punkt giver point efter afstand", () => {
  const f = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [-16.9, 65.6] },
    properties: {},
  };
  const r = evaluateGuess(f, [-16.9, 65.6]);
  assert.equal(r.points, MAX_POINTS);
  assert.equal(r.inside, false);
});

test("evaluateGuess: flade ramt inde giver fuldt point", () => {
  const f = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-16.91, 65.6],
          [-16.91, 65.61],
          [-16.9, 65.61],
          [-16.9, 65.6],
          [-16.91, 65.6],
        ],
      ],
    },
    properties: {},
  };
  const inside = evaluateGuess(f, [-16.905, 65.605]);
  assert.equal(inside.points, MAX_POINTS);
  assert.equal(inside.inside, true);
  const outside = evaluateGuess(f, [-16.89, 65.605]);
  assert.equal(outside.inside, false);
  assert.ok(outside.points < MAX_POINTS && outside.points > 0);
});

test("applyHints trækker 100 pr. hint og går ikke under 0", () => {
  assert.equal(applyHints(800, 0), 800);
  assert.equal(applyHints(800, 2), 600);
  assert.equal(applyHints(50, 2), 0);
});

test("pickRandom returnerer unikke elementer", () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const picked = pickRandom(items, 10);
  assert.equal(picked.length, 10);
  assert.equal(new Set(picked).size, 10);
});
