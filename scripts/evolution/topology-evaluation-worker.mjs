import { parentPort, workerData } from 'node:worker_threads';

import { Genotype } from '../../src/flower/genotype.js';
import { evaluateGenotype, withSeed } from '../evaluate-topology.mjs';

try {
  const genotype = Genotype.fromHexString(workerData.genotypeHex);
  const entry = await withSeed(
    workerData.evaluationSeed,
    () => evaluateGenotype(
      genotype,
      workerData.options,
      workerData.id,
      workerData.contextSource,
      null,
      { full: workerData.full === true },
    ),
  );
  const { genotype: _genotype, ...serializedEntry } = entry;
  parentPort.postMessage({ entry: serializedEntry });
} catch (error) {
  parentPort.postMessage({
    error: {
      name: error?.name || 'Error',
      message: error?.message || String(error),
      stack: error?.stack,
    },
  });
}
