const SPECTRAL_MIN_NM = 400;
const SPECTRAL_STEP_NM = 10;
const SPECTRAL_SAMPLE_COUNT = 31;
const PHOTON_ENERGY_EV_NM = 1239.841984;
const PI_RESONANCE_EV = 2.5;
const OSCILLATOR_AREA_FACTOR = Math.PI;

export const VISIBLE_WAVELENGTHS = Object.freeze(
  Array.from({ length: SPECTRAL_SAMPLE_COUNT }, (_, index) => SPECTRAL_MIN_NM + index * SPECTRAL_STEP_NM),
);

// CIE standard illuminant D65, sampled at the same 10 nm interval.
const D65 = Object.freeze([
  82.7549, 91.4860, 93.4318, 86.6823, 104.8650, 117.0080, 117.8120, 114.8610,
  115.9230, 108.8110, 109.3540, 107.8020, 104.7900, 107.6890, 104.4050, 104.0460,
  100.0000, 96.3342, 95.7880, 88.6856, 90.0062, 89.5991, 87.6987, 83.2886,
  83.6992, 80.0268, 80.2146, 82.2778, 78.2842, 69.7213, 71.6091,
]);

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function gaussian(wavelength, center, width) {
  const delta = (wavelength - center) / Math.max(1e-6, width);
  return Math.exp(-0.5 * delta * delta);
}

function cie1931(wavelength) {
  const x = 1.056 * gaussian(wavelength, 599.8, wavelength < 599.8 ? 37.9 : 31.0)
    + 0.362 * gaussian(wavelength, 442.0, wavelength < 442.0 ? 16.0 : 26.7)
    - 0.065 * gaussian(wavelength, 501.1, wavelength < 501.1 ? 20.4 : 26.2);
  const y = 0.821 * gaussian(wavelength, 568.8, wavelength < 568.8 ? 46.9 : 40.5)
    + 0.286 * gaussian(wavelength, 530.9, wavelength < 530.9 ? 16.3 : 31.1);
  const z = 1.217 * gaussian(wavelength, 437.0, wavelength < 437.0 ? 11.8 : 36.0)
    + 0.681 * gaussian(wavelength, 459.0, wavelength < 459.0 ? 26.0 : 13.8);
  return [Math.max(0, x), Math.max(0, y), Math.max(0, z)];
}

const COLOR_MATCHING = Object.freeze(VISIBLE_WAVELENGTHS.map(cie1931));
const WHITE_XYZ = COLOR_MATCHING.reduce((xyz, matching, index) => {
  const light = D65[index];
  xyz[0] += light * matching[0];
  xyz[1] += light * matching[1];
  xyz[2] += light * matching[2];
  return xyz;
}, [0, 0, 0]);

function xyzToLinearRgb(x, y, z) {
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.2040 * y + 1.0570 * z,
  ];
}

const WHITE_LINEAR_RGB = xyzToLinearRgb(
  WHITE_XYZ[0] / WHITE_XYZ[1],
  1,
  WHITE_XYZ[2] / WHITE_XYZ[1],
);

export function spectrumToLinearRgb(spectrum) {
  const xyz = [0, 0, 0];
  for (let index = 0; index < SPECTRAL_SAMPLE_COUNT; index++) {
    const reflected = clamp01(spectrum?.[index] ?? 0) * D65[index];
    xyz[0] += reflected * COLOR_MATCHING[index][0];
    xyz[1] += reflected * COLOR_MATCHING[index][1];
    xyz[2] += reflected * COLOR_MATCHING[index][2];
  }
  const linear = xyzToLinearRgb(
    xyz[0] / WHITE_XYZ[1],
    xyz[1] / WHITE_XYZ[1],
    xyz[2] / WHITE_XYZ[1],
  );
  return linear.map((channel, index) => clamp01(channel / Math.max(1e-9, WHITE_LINEAR_RGB[index])));
}

export function reflectanceFromCoefficients(absorption, scattering) {
  return VISIBLE_WAVELENGTHS.map((_, index) => {
    const k = Math.max(0, absorption?.[index] || 0);
    const s = Math.max(1e-6, scattering?.[index] || 0);
    if (k <= 1e-9) return 1;
    const a = 1 + k / s;
    return clamp01(a - Math.sqrt(Math.max(0, a * a - 1)));
  });
}

function symmetricEigen(matrix) {
  const size = matrix.length;
  const values = matrix.map((row) => row.slice());
  const vectors = Array.from({ length: size }, (_, row) => (
    Array.from({ length: size }, (_, column) => row === column ? 1 : 0)
  ));
  const iterationLimit = Math.max(12, size * size * 8);
  for (let iteration = 0; iteration < iterationLimit; iteration++) {
    let p = 0;
    let q = 0;
    let largest = 0;
    for (let row = 0; row < size; row++) {
      for (let column = row + 1; column < size; column++) {
        const magnitude = Math.abs(values[row][column]);
        if (magnitude > largest) {
          largest = magnitude;
          p = row;
          q = column;
        }
      }
    }
    if (largest < 1e-10) break;
    const angle = 0.5 * Math.atan2(2 * values[p][q], values[q][q] - values[p][p]);
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const app = values[p][p];
    const aqq = values[q][q];
    const apq = values[p][q];
    values[p][p] = cosine * cosine * app - 2 * sine * cosine * apq + sine * sine * aqq;
    values[q][q] = sine * sine * app + 2 * sine * cosine * apq + cosine * cosine * aqq;
    values[p][q] = 0;
    values[q][p] = 0;
    for (let index = 0; index < size; index++) {
      if (index !== p && index !== q) {
        const aip = values[index][p];
        const aiq = values[index][q];
        values[index][p] = values[p][index] = cosine * aip - sine * aiq;
        values[index][q] = values[q][index] = sine * aip + cosine * aiq;
      }
      const vip = vectors[index][p];
      const viq = vectors[index][q];
      vectors[index][p] = cosine * vip - sine * viq;
      vectors[index][q] = sine * vip + cosine * viq;
    }
  }
  return Array.from({ length: size }, (_, index) => ({
    energy: values[index][index],
    vector: vectors.map((row) => row[index]),
  })).sort((left, right) => left.energy - right.energy);
}

export function projectMolecularGraphSpectrum(fields, { boundary = false } = {}) {
  const allNodes = fields?.nodes || [];
  const allEdges = fields?.edges || [];
  const unsaturated = new Set();
  for (const edge of allEdges) {
    if ((edge.order || 1) > 1) {
      unsaturated.add(edge.a);
      unsaturated.add(edge.b);
    }
    if (edge.cyclic || (edge.bondStrain || 0) > 0.32) {
      unsaturated.add(edge.a);
      unsaturated.add(edge.b);
    }
  }
  for (const node of allNodes) {
    if (Math.abs(node.charge || 0) > 0.18 || Math.abs(node.formalCharge || 0) > 0) unsaturated.add(node.index);
    if ((node.cycle || 0) > 0.15 || ((node.free || 0) > 0.24 && (node.accessibility || 0) > 0.30)) unsaturated.add(node.index);
  }
  const nodes = allNodes.filter((node) => unsaturated.has(node.index));
  const basisIndex = new Map(nodes.map((node, index) => [node.index, index]));
  const edges = allEdges.filter((edge) => basisIndex.has(edge.a) && basisIndex.has(edge.b));
  const size = nodes.length;
  const mass = allNodes.reduce((sum, node) => sum + (node.mass || 0), 0);
  const sizeFactor = clamp01(mass / Math.max(1, allNodes.length * 2));
  const compactness = clamp01(fields?.compactness || 0);
  const scattering = VISIBLE_WAVELENGTHS.map((wavelength) => clamp01(
    (0.06 + 0.24 * sizeFactor + 0.18 * compactness)
    * Math.pow(550 / wavelength, 1.2 + 2.8 * (1 - sizeFactor)),
  ));
  if (size < 2) {
    return {
      absorption: VISIBLE_WAVELENGTHS.map(() => 0),
      scattering,
      transitions: [],
      orbitalEnergies: size ? [-(nodes[0]?.en || 0)] : [],
    };
  }

  const hamiltonian = Array.from({ length: size }, () => Array(size).fill(0));
  for (let basis = 0; basis < nodes.length; basis++) {
    const node = nodes[basis];
    const surfaceShift = boundary
      ? (node.accessibility || 0) * (1.20 * (node.polarityContext || 0) + 0.50 * (node.free || 0))
      : 0;
    hamiltonian[basis][basis] = -(node.en || 0)
      + 0.75 * (node.formalCharge || 0)
      + 0.35 * (node.partialCharge || 0)
      + 0.20 * (node.polarityContext || 0)
      + 0.16 * (node.localBondStrain || 0)
      - 0.10 * (node.motifContext || 0)
      + surfaceShift;
  }
  for (const edge of edges) {
    const exposed = mean([allNodes[edge.a]?.accessibility || 0, allNodes[edge.b]?.accessibility || 0]);
    const boundaryCoupling = boundary ? 1 - 0.55 * exposed : 1;
    const piOrder = Math.max(0, (edge.order || 1) - 1) + (edge.cyclic ? 0.45 : 0);
    const coupling = -PI_RESONANCE_EV
      * Math.sqrt(Math.max(0.1, piOrder))
      * (0.25 + 0.75 * (edge.covalentFit || 0))
      * (1 - 0.36 * (edge.bondStrain || 0))
      * (1 + (edge.cyclic ? 0.18 : 0))
      * boundaryCoupling;
    const left = basisIndex.get(edge.a);
    const right = basisIndex.get(edge.b);
    hamiltonian[left][right] += coupling;
    hamiltonian[right][left] += coupling;
  }

  const orbitals = symmetricEigen(hamiltonian);
  const formalCharge = nodes.reduce((sum, node) => sum + (node.formalCharge || 0), 0);
  const occupiedCount = Math.max(1, Math.min(size - 1, Math.ceil((size - formalCharge) / 2)));
  const meanStrain = mean(edges.map((edge) => edge.bondStrain || 0));
  const meanAccessibility = mean(nodes.map((node) => node.accessibility || 0));
  const broadening = 0.08 + 0.22 * meanStrain + (boundary ? 0.10 * meanAccessibility : 0);
  const transitions = [];
  for (let occupied = 0; occupied < occupiedCount; occupied++) {
    for (let empty = occupiedCount; empty < size; empty++) {
      const gap = orbitals[empty].energy - orbitals[occupied].energy;
      if (gap <= 0.05 || gap > 8) continue;
      let nodeMoment = 0;
      for (const property of ['enN', 'charge', 'accessibility', 'cycle', 'free']) {
        const propertyMean = mean(nodes.map((node) => node[property] || 0));
        const moment = nodes.reduce((sum, node) => (
          sum
          + orbitals[occupied].vector[basisIndex.get(node.index)]
          * orbitals[empty].vector[basisIndex.get(node.index)]
          * ((node[property] || 0) - propertyMean)
        ), 0);
        nodeMoment += moment * moment;
      }
      let bondMoment = 0;
      for (const edge of edges) {
        const left = basisIndex.get(edge.a);
        const right = basisIndex.get(edge.b);
        const cross = orbitals[occupied].vector[left] * orbitals[empty].vector[right]
          - orbitals[occupied].vector[right] * orbitals[empty].vector[left];
        bondMoment += cross * cross * Math.max(1, edge.order || 1) * (0.25 + 0.75 * (edge.covalentFit || 0));
      }
      const oscillatorStrength = gap * (nodeMoment + bondMoment / Math.max(1, edges.length));
      if (oscillatorStrength <= 1e-8) continue;
      transitions.push({ gap, oscillatorStrength });
    }
  }
  const oscillatorBudget = occupiedCount * 2;
  const oscillatorTotal = transitions.reduce((sum, transition) => sum + transition.oscillatorStrength, 0);
  if (oscillatorTotal > oscillatorBudget) {
    const normalization = oscillatorBudget / oscillatorTotal;
    for (const transition of transitions) transition.oscillatorStrength *= normalization;
  }

  const absorption = VISIBLE_WAVELENGTHS.map((wavelength) => {
    const photonEnergy = PHOTON_ENERGY_EV_NM / wavelength;
    return OSCILLATOR_AREA_FACTOR * transitions.reduce((sum, transition) => (
      sum + transition.oscillatorStrength * gaussian(photonEnergy, transition.gap, broadening)
    ), 0);
  });
  return {
    absorption,
    scattering,
    transitions,
    orbitalEnergies: orbitals.map((orbital) => orbital.energy),
    occupiedCount,
    broadening,
  };
}

export function mixSpectralCoefficients(components) {
  const valid = (components || []).filter((component) => (
    Number.isFinite(component?.weight)
    && component.weight > 0
    && component.absorption?.length === SPECTRAL_SAMPLE_COUNT
    && component.scattering?.length === SPECTRAL_SAMPLE_COUNT
  ));
  const totalWeight = valid.reduce((sum, component) => sum + component.weight, 0);
  if (totalWeight <= 0) {
    return {
      absorption: VISIBLE_WAVELENGTHS.map(() => 0),
      scattering: VISIBLE_WAVELENGTHS.map(() => 0),
    };
  }
  return {
    absorption: VISIBLE_WAVELENGTHS.map((_, index) => valid.reduce((sum, component) => (
      sum + Math.max(0, component.absorption[index] || 0) * component.weight
    ), 0) / totalWeight),
    scattering: VISIBLE_WAVELENGTHS.map((_, index) => valid.reduce((sum, component) => (
      sum + clamp01(component.scattering[index] || 0) * component.weight
    ), 0) / totalWeight),
  };
}

export function summarizeSpectrumBands(spectrum, bandCount = 6) {
  return Array.from({ length: bandCount }, (_, band) => {
    const start = Math.floor(band * spectrum.length / bandCount);
    const end = Math.floor((band + 1) * spectrum.length / bandCount);
    return mean(spectrum.slice(start, Math.max(start + 1, end)));
  });
}
