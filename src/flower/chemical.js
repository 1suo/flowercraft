// This file contains the core logic for the Chemical class, the atomic unit of our system.

// --- Helper Functions for Procedural Generation ---

/**
 * A robust, deterministic pseudo-random number generator (LCG) based on a seed.
 * @param {number} seed - The chemical's 32-bit integer ID.
 * @returns {() => number} A function that returns the next pseudo-random number between 0 and 1.
 */
const createSeededRandom = (seed) => {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) & 0xFFFFFFFF;
    return state / 0xFFFFFFFF;
  };
};

/**
 * Converts HSL (Hue, Saturation, Lightness) to RGB.
 * h, s, l are in the set [0, 1].
 * @returns {[number, number, number]} An [r, g, b] array where each value is [0, 1].
 */
function hslToRgb(h, s, l) {
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [r, g, b];
}


// --- The Chemical Class ---

export class Chemical {
  constructor(id) {
    this.id = id; // A 32-bit integer, the chemical's "DNA"

    // Memoize properties to avoid re-calculating them constantly.
    this._reactiveProperties = null;
    this._emissionSpectrum = null;
    this._opacityEffect = null;
  }

  // --- Procedural Property Getters ---

  getReactiveProperties() {
    if (this._reactiveProperties) return this._reactiveProperties;
    
    const rand = createSeededRandom(this.id);
    this._reactiveProperties = {
      valence: Math.floor(rand() * 9) - 4,
      charge: rand() * 2 - 1,
      reactiveGroup: Math.floor(rand() * 4),
    };
    return this._reactiveProperties;
  }

  getEmissionSpectrum() {
    if (this._emissionSpectrum) return this._emissionSpectrum;

    const rand = createSeededRandom(this.id);
    const hue = rand();
    const saturation = 0.6 + rand() * 0.4; // Bias towards vibrant
    const lightness = 0.5 + rand() * 0.25; // Bias towards visible
    this._emissionSpectrum = hslToRgb(hue, saturation, lightness);
    return this._emissionSpectrum;
  }

  getOpacityEffect() {
    if (this._opacityEffect) return this._opacityEffect;

    const rand = createSeededRandom(~this.id); // Use different seed for different property
    // Most chemicals are not solvents. Only a small fraction will have a significant effect.
    const isSolvent = rand() < 0.1;
    this._opacityEffect = isSolvent ? 0.1 + rand() * 0.5 : 0.0; // 0% to 60% transparency effect
    return this._opacityEffect;
  }

  // --- Behavior Methods ---

  /**
   * Determines if and how this chemical reacts with another.
   * @param {Chemical} partner - The other chemical to react with.
   * @param {object} environment - The cell's current state (e.g., { energy }).
   * @returns {{product: Chemical | null, energyReleased: number}}
   */
  reactWith(partner, environment) {
    const propsA = this.getReactiveProperties();
    const propsB = partner.getReactiveProperties();

    let compatibility = 0;
    if (propsA.reactiveGroup === propsB.reactiveGroup) compatibility += 0.8;
    compatibility += 1.0 - Math.abs(propsA.charge + propsB.charge);
    compatibility += 1.0 - Math.abs(propsA.valence + propsB.valence);

    // Reaction requires energy
    compatibility *= environment.energy;

    if (compatibility > 1.5) {
      const product = new Chemical(this.id ^ partner.id);
      const energyReleased = (propsA.charge + propsB.charge) * 0.1;
      return { product, energyReleased };
    }

    return { product: null, energyReleased: 0 };
  }
}
