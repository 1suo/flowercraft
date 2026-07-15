<template>
  <div class="chemistry-tab">
    <div class="flex-1 overflow-hidden relative">
      <ChemicalRenderer />
      <section v-if="showMotifPreview && selectedExample" class="motif-dev-preview" aria-label="Chemical motif fingerprint 3D development preview">
        <div class="motif-dev-header">
          <div>
            <p class="motif-dev-kicker">Dev motif preview</p>
            <h2>3D molecule vectors</h2>
          </div>
          <span class="motif-dev-version">{{ motifVersion }}</span>
        </div>

        <div class="motif-example-list" role="list" aria-label="Preview molecule examples">
          <button
            v-for="(example, index) in motifExamples"
            :key="example.id"
            type="button"
            class="motif-example-button"
            :class="{ active: index === selectedIndex }"
            @click="selectedIndex = index"
          >
            <span>{{ example.name }}</span>
            <small>{{ example.atoms }} atoms · {{ example.bonds }} bonds · {{ example.featureCount }} sparse features</small>
          </button>
        </div>

        <div class="motif-viewer-shell">
          <Chemical3DPreview
            :key="selectedExample.id"
            :chemical="selectedExample.chemical"
            :enable-physics="false"
            :enable-controls="true"
            :show-labels="1"
            :camera-distance="42"
          />
        </div>

        <div class="motif-readout">
          <div>
            <h3>Strong live signals</h3>
            <ul>
              <li v-for="feature in selectedHighlights" :key="`${feature.kind}:${feature.description}`">
                <span>{{ feature.kind }}</span>
                <small>{{ feature.weight }} · {{ feature.description }}</small>
              </li>
            </ul>
          </div>

          <div>
            <h3>Distance from selected</h3>
            <ul>
              <li v-for="item in distanceRows" :key="item.id">
                <span>{{ item.name }}</span>
                <small>{{ item.distance }}</small>
              </li>
            </ul>
          </div>

          <div v-if="contrastTarget">
            <h3>Largest contrast: {{ contrastTarget.name }}</h3>
            <ul>
              <li v-for="item in contrastRows" :key="`${item.kind}:${item.description}`">
                <span>{{ item.direction }} {{ item.kind }}</span>
                <small>Δ{{ item.magnitude }} · {{ item.description }}</small>
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import ChemicalRenderer from './ChemicalRenderer.vue';
import Chemical3DPreview from './lab/Chemical3DPreview.vue';
import {
  buildMotifPreviewExamples,
} from '../../scripts/preview-chemical-motifs.mjs';
import {
  CHEMICAL_MOTIF_FINGERPRINT_VERSION,
  chemicalMotifFingerprintDistance,
  explainChemicalMotifDifference,
} from '../flower/chemicalMotifFingerprint.js';

const showMotifPreview = import.meta.env.DEV;
const motifVersion = CHEMICAL_MOTIF_FINGERPRINT_VERSION;
const motifExamples = showMotifPreview ? buildMotifPreviewExamples({ resetRegistry: false }) : [];
const selectedIndex = ref(0);

const selectedExample = computed(() => motifExamples[selectedIndex.value] || null);

const distanceRows = computed(() => {
  if (!selectedExample.value) return [];
  return motifExamples
    .filter((example) => example.id !== selectedExample.value.id)
    .map((example) => ({
      id: example.id,
      name: example.name,
      distance: chemicalMotifFingerprintDistance(selectedExample.value.fingerprint, example.fingerprint).toFixed(4),
      example,
    }))
    .sort((left, right) => Number(right.distance) - Number(left.distance));
});

const contrastTarget = computed(() => distanceRows.value[0]?.example || null);

const selectedHighlights = computed(() => selectedExample.value?.highlights.slice(0, 6) || []);

const contrastRows = computed(() => {
  if (!selectedExample.value || !contrastTarget.value) return [];
  return explainChemicalMotifDifference(selectedExample.value.fingerprint, contrastTarget.value.fingerprint, { limit: 5 })
    .map((item) => ({
      kind: item.kind,
      direction: item.direction,
      magnitude: item.magnitude.toFixed(5),
      description: item.description,
    }));
});
</script>

<style scoped>
.chemistry-tab {
  @apply flex h-full flex-col overflow-hidden bg-transparent;
}

.motif-dev-preview {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  bottom: 0.75rem;
  z-index: 20;
  display: flex;
  width: min(26rem, calc(100vw - 1.5rem));
  flex-direction: column;
  gap: 0.75rem;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 1rem;
  background: rgba(8, 12, 18, 0.88);
  padding: 0.75rem;
  color: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(18px);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35);
}

.motif-dev-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}

.motif-dev-header h2 {
  margin: 0;
  font-size: 1rem;
  line-height: 1.2;
}

.motif-dev-kicker,
.motif-dev-version {
  margin: 0;
  color: rgba(255, 255, 255, 0.52);
  font-size: 0.68rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.motif-dev-version {
  white-space: nowrap;
}

.motif-example-list {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.4rem;
}

.motif-example-button {
  display: flex;
  min-height: 3.6rem;
  flex-direction: column;
  justify-content: center;
  gap: 0.2rem;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 0.7rem;
  background: rgba(255, 255, 255, 0.04);
  padding: 0.5rem;
  text-align: left;
}

.motif-example-button.active {
  border-color: rgba(99, 255, 178, 0.55);
  background: rgba(99, 255, 178, 0.1);
}

.motif-example-button span,
.motif-readout span {
  color: rgba(255, 255, 255, 0.92);
  font-size: 0.76rem;
  line-height: 1.2;
}

.motif-example-button small,
.motif-readout small {
  color: rgba(255, 255, 255, 0.55);
  font-size: 0.66rem;
  line-height: 1.25;
}

.motif-viewer-shell {
  min-height: 15rem;
  flex: 0 0 15rem;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 0.9rem;
  background:
    radial-gradient(circle at 35% 20%, rgba(99, 255, 178, 0.12), transparent 32%),
    radial-gradient(circle at 70% 70%, rgba(255, 80, 190, 0.1), transparent 30%),
    rgba(0, 0, 0, 0.24);
}

.motif-readout {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.65rem;
  overflow: auto;
  padding-right: 0.2rem;
}

.motif-readout h3 {
  margin: 0 0 0.35rem;
  color: rgba(255, 255, 255, 0.78);
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.motif-readout ul {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.motif-readout li {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
  border-left: 2px solid rgba(99, 255, 178, 0.35);
  padding-left: 0.45rem;
}

@media (max-width: 700px) {
  .motif-dev-preview {
    left: 0.5rem;
    right: 0.5rem;
    bottom: 0.5rem;
    width: auto;
  }

  .motif-viewer-shell {
    min-height: 12rem;
    flex-basis: 12rem;
  }
}
</style>
