
import { Chemical, ACTIVE_SCHEME } from './src/flower/chemical.js';

// Mock console.error
console.error = () => {};

const GENERATION = {
  valenceDist: { 1: 0.35, 2: 0.3, 3: 0.15, 4: 0.2 },
  en: { min: 1.0, max: 3.5, mean: 2.2, stddev: 0.4 },
  radius: { min: 1.0, max: 2.5, mean: 1.5, stddev: 0.4 },
};

class RNG {
  constructor(seed) { this.s = seed >>> 0; }
  next() {
    this.s = (this.s * 1664525 + 1013904223) >>> 0;
    return this.s / 0x100000000;
  }
  gaussian(mean, std) {
    const u1 = Math.max(1e-12, this.next());
    const u2 = this.next();
    const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + std * z0;
  }
  weighted(dist) {
    const r = this.next();
    let acc = 0;
    for (const [k, p] of Object.entries(dist)) {
      acc += p;
      if (r < acc) return parseInt(k);
    }
    return parseInt(Object.keys(dist).pop());
  }
}

const rng = new RNG(42);

function generateType() {
    const v = rng.weighted(GENERATION.valenceDist);
    const vBits = (v - 1) & 0b11;
    const enVal = Math.max(GENERATION.en.min, Math.min(GENERATION.en.max, rng.gaussian(GENERATION.en.mean, GENERATION.en.stddev)));
    const enBits = Math.floor(enVal * ACTIVE_SCHEME.en.multiplier) & ACTIVE_SCHEME.en.mask;
    const rVal = Math.max(GENERATION.radius.min, Math.min(GENERATION.radius.max, rng.gaussian(GENERATION.radius.mean, GENERATION.radius.stddev)));
    const rBits = Math.floor((rVal - ACTIVE_SCHEME.radius.offset) / ACTIVE_SCHEME.radius.multiplier) & ACTIVE_SCHEME.radius.mask;
    return ((rBits << ACTIVE_SCHEME.radius.shift) | (enBits << ACTIVE_SCHEME.en.shift) | vBits) & 0xff;
}

const TOTAL_ATOMS = 200;
let soup = [];

for (let i = 0; i < TOTAL_ATOMS; i++) {
    const c = new Chemical(`m${i}`);
    c.nodes = [{ atomId: i, type: generateType(), id: 0, charge: 0, x: 0, y: 0, z: 0 }];
    c.initTopology();
    soup.push(c);
}

const ITERATIONS = 10000;
const T = 298;

for (let it = 0; it < ITERATIONS; it++) {
    if (soup.length < 2) break;
    const i = Math.floor(rng.next() * soup.length);
    let j = Math.floor(rng.next() * soup.length);
    while (i === j) j = Math.floor(rng.next() * soup.length);

    const result = soup[i].reactWith(soup[j], { temperature: T });
    if (result.products.length < 2 || result.bondsBroken > 0 || result.bondsFormed > 0) {
        soup.splice(Math.max(i, j), 1);
        soup.splice(Math.min(i, j), 1);
        soup.push(...result.products);
    }
}

soup.sort((a, b) => b.nodes.length - a.nodes.length);
console.log(`Final molecule count: ${soup.length}`);
console.log("\nTop 5 Molecules:");
for (let i = 0; i < Math.min(5, soup.length); i++) {
    const f = soup[i];
    const props = f.deriveMolecularProperties();
    console.log(`  #${i+1}: Size ${f.nodes.length} | ${f.generateRationalNotation(0)}`);
    console.log(`       Stability: ${props.stability.toFixed(3)}, Density: ${props.energyDensity.toFixed(3)}`);
}

const largestSize = soup[0].nodes.length;
console.log(`\nVERDICT: Largest is ${largestSize}/${TOTAL_ATOMS}.`);
