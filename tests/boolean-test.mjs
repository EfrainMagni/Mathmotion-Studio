// Pruebas del Buscatrazos (src/engine/booleanOps.ts). Se ejecuta con Node ≥ 22.18 (eliminación de tipos):
//   node tests/boolean-test.mjs
import assert from 'node:assert/strict';
import { booleanOp, objectRings, ringArea, bridgeHoles, pointInShape } from '../src/engine/booleanOps.ts';

const circle = (x, y, r, id = 'c') => ({ id, kind: 'svg', name: id, markup: '', sourceSvg: '', bw: 2 * r, bh: 2 * r, x, y, scale: 1, rotation: 0, vector: { tool: 'ellipse' } });
const rect = (x, y, w, h, rotation = 0) => ({ id: 'r', kind: 'svg', name: 'r', markup: '', sourceSvg: '', bw: w, bh: h, x, y, scale: 1, rotation, vector: { tool: 'rectangle' } });
const area = (pieces) => pieces.reduce((s, p) => s + ringArea(p.outer) + p.holes.reduce((t, h) => t + ringArea(h), 0), 0);
const close = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel, `${msg}: ${a.toFixed(1)} vs ${b.toFixed(1)}`);

// Áreas exactas de la lente de dos círculos iguales de radio r con centros a distancia d.
const lens = (r, d) => 2 * r * r * Math.acos(d / (2 * r)) - (d / 2) * Math.sqrt(4 * r * r - d * d);
const R = 100, D = 100;
const A = objectRings(circle(0, 0, R)), B = objectRings(circle(D, 0, R));
const polyCircle = Math.abs(ringArea(A[0]));
const L = lens(R, D);

// --- 2 círculos
const inter = booleanOp([A, B], 'intersect');
assert.equal(inter.length, 1); close(area(inter), L, 0.01, 'intersección 2 círculos');
console.log('PASS intersección de 2 círculos = lente', area(inter).toFixed(1), 'exacta', L.toFixed(1));

const uni = booleanOp([A, B], 'union');
assert.equal(uni.length, 1); assert.equal(uni[0].holes.length, 0); close(area(uni), 2 * polyCircle - L, 0.01, 'unión');
console.log('PASS unión de 2 círculos', area(uni).toFixed(1));

const sub = booleanOp([A, B], 'subtract');
assert.equal(sub.length, 1); close(area(sub), polyCircle - L, 0.01, 'resta');
assert.ok(sub[0].outer.every((p) => p.x <= D / 2 + 1), 'la resta queda a la izquierda');
console.log('PASS resta A − B (luna creciente)', area(sub).toFixed(1));

const xor = booleanOp([A, B], 'exclude');
assert.equal(xor.length, 2); close(area(xor), 2 * (polyCircle - L), 0.01, 'exclusión');
console.log('PASS exclusión de 2 círculos → 2 piezas', area(xor).toFixed(1));

const div2 = booleanOp([A, B], 'divide');
assert.equal(div2.length, 3, 'dividir 2 círculos → 3 piezas');
close(area(div2), 2 * polyCircle - L, 0.01, 'dividir conserva el área');
const cov = div2.map((p) => p.sources.join('+')).sort();
assert.deepEqual(cov, ['0', '0+1', '1']);
console.log('PASS dividir 2 círculos → 3 piezas', cov);

// --- 3 círculos (Venn)
const C = objectRings(circle(D / 2, D * Math.sqrt(3) / 2, R));
const div3 = booleanOp([A, B, C], 'divide');
assert.equal(div3.length, 7, 'dividir 3 círculos → 7 piezas');
assert.deepEqual(div3.map((p) => p.sources.join('+')).sort(), ['0', '0+1', '0+1+2', '0+2', '1', '1+2', '2']);
close(area(div3), area(booleanOp([A, B, C], 'union')), 0.005, 'dividir 3 = unión 3');
console.log('PASS dividir 3 círculos (Venn) → 7 piezas');

const inter3 = booleanOp([A, B, C], 'intersect');
assert.equal(inter3.length, 1);
const center = div3.find((p) => p.sources.length === 3);
close(area(inter3), ringArea(center.outer), 0.01, 'intersección 3 = pieza central');
assert.ok(pointInShape({ x: D / 2, y: D * Math.sqrt(3) / 6 }, [inter3[0].outer]), 'el baricentro está en la intersección triple');
console.log('PASS intersección de 3 círculos', area(inter3).toFixed(1));

const xor3 = booleanOp([A, B, C], 'exclude');
const odd = div3.filter((p) => p.sources.length % 2).reduce((s, p) => s + ringArea(p.outer), 0);
close(area(xor3), odd, 0.01, 'exclusión 3');
console.log('PASS exclusión de 3 círculos (regiones impares)', area(xor3).toFixed(1));

// --- disjuntos
const far = objectRings(circle(1000, 0, 50));
assert.equal(booleanOp([A, far], 'intersect').length, 0);
assert.equal(booleanOp([A, far], 'union').length, 2);
console.log('PASS figuras que no se tocan: intersección vacía, unión con 2 componentes');

// --- agujero: círculo pequeño dentro de rectángulo
const big = objectRings(rect(0, 0, 400, 300));
const small = objectRings(circle(0, 0, 50));
const hole = booleanOp([big, small], 'subtract');
assert.equal(hole.length, 1); assert.equal(hole[0].holes.length, 1);
close(area(hole), 400 * 300 - Math.abs(ringArea(small[0])), 0.001, 'resta con agujero');
const bridged = bridgeHoles(hole[0]);
close(Math.abs(ringArea(bridged)), area(hole), 0.001, 'puente conserva el área');
assert.ok(!pointInShape({ x: 0, y: 10 }, [bridged]), 'el hueco queda vacío');
assert.ok(pointInShape({ x: -150, y: 0 }, [bridged]), 'el marco sigue relleno');
console.log('PASS resta con agujero interior y puente de ancho cero');
const divHole = booleanOp([big, small], 'divide');
assert.equal(divHole.length, 2); assert.equal(divHole.find((p) => p.sources.length === 1).holes.length, 1);
console.log('PASS dividir figura contenida → marco con agujero + disco');

// --- figuras idénticas y rotadas
assert.equal(booleanOp([A, objectRings(circle(0, 0, R))], 'divide').length, 1);
close(area(booleanOp([A, objectRings(circle(0, 0, R))], 'union')), polyCircle, 0.005, 'idénticas');
console.log('PASS figuras idénticas superpuestas');
const rot = booleanOp([objectRings(rect(0, 0, 200, 200)), objectRings(rect(0, 0, 200, 200, 45))], 'intersect');
close(area(rot), 8 * 100 * 100 * Math.tan(Math.PI / 8), 0.001, 'octógono');
assert.equal(rot[0].outer.length, 8);
console.log('PASS cuadrado ∩ cuadrado rotado 45° = octógono regular de 8 vértices');

// --- Bézier cerrado
const blob = { id: 'p', kind: 'svg', name: 'p', markup: '', sourceSvg: '', bw: 100, bh: 100, x: 50, y: 0, scale: 2, rotation: 30,
  vector: { tool: 'pen', closed: true, nodes: [
    { x: 0, y: 50, type: 'smooth', in: { x: 0, y: 77 }, out: { x: 0, y: 22 } },
    { x: 50, y: 0, type: 'smooth', in: { x: 22, y: 0 }, out: { x: 77, y: 0 } },
    { x: 100, y: 50, type: 'smooth', in: { x: 100, y: 22 }, out: { x: 100, y: 77 } },
    { x: 50, y: 100, type: 'smooth', in: { x: 77, y: 100 }, out: { x: 22, y: 100 } }] } };
const blobArea = Math.abs(ringArea(objectRings(blob)[0]));
close(blobArea, Math.PI * 100 * 100, 0.01, 'Bézier escalado ×2 ≈ círculo r=100');
assert.equal(booleanOp([objectRings(blob), A], 'divide').length, 3);
console.log('PASS trazado Bézier cerrado con escala y rotación');
console.log('\nTodas las pruebas del Buscatrazos pasaron.');
