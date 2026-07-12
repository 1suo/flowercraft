const SPECTRAL_MIN_NM = 400;
const SPECTRAL_STEP_NM = 10;
const SPECTRAL_SAMPLE_COUNT = 31;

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
  const delta = (wavelength - center) / Math.max(1, width);
  return Math.exp(-0.5 * delta * delta);
}

function transitionStrength(contrast) {
  const oscillator = clamp01(0.5 + 0.5 * Math.tanh(contrast * 12));
  return 0.05 + 3 * Math.pow(oscillator, 1.5);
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

export function reflectanceFromCoefficients(absorption, scattering, opticalDepth = 1) {
  const depth = Math.max(0, Number(opticalDepth) || 0);
  return VISIBLE_WAVELENGTHS.map((_, index) => {
    const extinction = Math.max(0, absorption?.[index] || 0) * depth;
    const scatter = clamp01(scattering?.[index] || 0);
    const transmission = Math.exp(-extinction);
    const backscatter = scatter * (1 - transmission) / (1 + extinction);
    return clamp01(transmission + backscatter * 0.42);
  });
}

export function projectMolecularSpectrum(traits, { boundary = false } = {}) {
  const t = Array.from({ length: 16 }, (_, index) => clamp01(traits?.[index] || 0));
  const reactive = mean([t[3], t[5], t[8], t[9], t[14]]);
  const polar = mean([t[4], t[6], t[12], 1 - t[13]]);
  const cohesive = mean([t[0], t[1], t[7], t[11], t[15]]);
  const disorder = mean([t[2], t[8], t[9], t[10]]);
  const surface = mean([t[4], t[5], t[6], t[8], t[9], t[12], t[14]]);
  const neutrality = mean([t[0], t[7], t[11], t[13], t[15]]);

  const shortContrast = boundary
    ? mean([t[5], t[8], t[9], t[14]]) - mean([t[1], t[7], t[13], t[15]])
    : mean([t[3], t[5], t[8], t[9], t[14]]) - mean([t[0], t[1], t[4], t[11], t[15]]);
  const middleContrast = boundary
    ? mean([t[4], t[6], t[12], t[2]]) - mean([t[0], t[7], t[11], t[15]])
    : mean([t[4], t[12], t[9], t[5]]) - mean([t[0], t[1], t[8], t[14]]);
  const longContrast = boundary
    ? mean([t[9], t[10], t[14]]) - mean([t[1], t[7], t[11]])
    : mean([t[10], t[2], t[6]]) - mean([t[7], t[13], t[11]]);
  const centers = boundary ? [625, 445, 535] : [445, 535, 625];
  const transitions = [
    { center: centers[0], width: 12 + 30 * mean([t[9], t[10], t[14]]), strength: transitionStrength(shortContrast) },
    { center: centers[1], width: 14 + 34 * mean([t[6], t[10], t[12]]), strength: transitionStrength(middleContrast) },
    { center: centers[2], width: 12 + 32 * mean([t[0], t[1], t[10], t[15]]), strength: transitionStrength(longContrast) },
  ];

  const absorption = VISIBLE_WAVELENGTHS.map((wavelength) => Math.max(0,
    transitions.reduce((sum, transition) => (
      sum + transition.strength * gaussian(wavelength, transition.center, transition.width)
    ), 0) + t[15] * 0.04,
  ));
  const scattering = VISIBLE_WAVELENGTHS.map((wavelength) => clamp01(
    (0.12 * t[0] + 0.18 * t[1] + 0.16 * t[7] + 0.10 * t[11])
    * (boundary ? 0.65 + 0.35 * surface : 1)
    * Math.pow(550 / wavelength, 1.35 + 1.65 * t[2]),
  ));
  const differentiation = surface + neutrality > 1e-9
    ? clamp01(0.5 + 0.5 * Math.tanh((surface - neutrality) * 5))
    : 0;
  return {
    absorption,
    scattering,
    differentiation,
    parameters: {
      transitionCenters: transitions.map((transition) => transition.center),
      transitionWidths: transitions.map((transition) => transition.width),
      transitionStrengths: transitions.map((transition) => transition.strength),
      reactive,
      polar,
      cohesive,
      disorder,
      surface,
      neutrality,
    },
  };
}

export function blendSpectralCoefficients(face, boundary, amount) {
  const blend = clamp01(amount);
  return {
    absorption: VISIBLE_WAVELENGTHS.map((_, index) => (
      (face.absorption[index] || 0) * (1 - blend) + (boundary.absorption[index] || 0) * blend
    )),
    scattering: VISIBLE_WAVELENGTHS.map((_, index) => (
      (face.scattering[index] || 0) * (1 - blend) + (boundary.scattering[index] || 0) * blend
    )),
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
