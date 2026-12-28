import { clamp01, DeterministicRng } from '../flower/determinism.js';

export const BEES_PER_HIVE = 3;
const MAX_FLIGHT_HOPS = 2;

export function createHiveState(tileIndex) {
  return {
    tileIndex,
    preference: [0.5, 0.5, 0.5], // neutral start; spectral preference emerges purely from reward
    pollenDelivered: 0,
    crossPollinations: 0,
  };
}

function spectralMatch(rgb, pref) {
  if (!rgb || !pref) return 1;
  const dr = rgb[0] - pref[0];
  const dg = rgb[1] - pref[1];
  const db = rgb[2] - pref[2];
  return Math.max(0.18, 1.15 - Math.sqrt(dr * dr + dg * dg + db * db));
}

function blendColor(entries) {
  let w = 0, r = 0, g = 0, b = 0;
  for (const { chemical, amount } of entries) {
    const rgb = chemical.optics?.rgb;
    if (!rgb || !(amount > 0)) continue;
    w += amount;
    r += rgb[0] * amount;
    g += rgb[1] * amount;
    b += rgb[2] * amount;
  }
  return w > 1e-4 ? [r / w, g / w, b / w] : [0.92, 0.72, 0.22];
}

// Ensures every unlocked apiary tile has a hive state entry and drops removed ones.
export function syncHives(eco) {
  if (!eco.hives) eco.hives = new Map();
  const active = new Set();
  for (const t of eco.tiles) {
    if (t.unlocked && t.blockType === 'apiary') {
      active.add(t.index);
      if (!eco.hives.has(t.index)) eco.hives.set(t.index, createHiveState(t.index));
    }
  }
  for (const idx of [...eco.hives.keys()]) {
    if (!active.has(idx)) eco.hives.delete(idx);
  }
  return eco.hives;
}

/**
 * Steps deterministic bee foraging, chemical transfer, cross-pollination and
 * pollen delivery for one season.
 * Returns { pollenGain, flights, crossSeeds, totalVisits }.
 */
export function stepPollinators(eco) {
  const hives = syncHives(eco);
  const flights = [];
  let pollenGain = 0;
  let crossSeeds = 0;
  let totalVisits = 0;

  if (hives.size === 0) {
    eco.pollinatorFlights = flights;
    return { pollenGain: 0, flights, crossSeeds: 0, totalVisits: 0 };
  }

  // Gather candidate plants with emergent surface pollen.
  const candidates = [];
  for (const slot of eco.specimensByTile.values()) {
    if (!slot?.flower) continue;
    const sites = slot.flower.getPollenSites(4);
    if (!sites.length) continue;
    const tile = eco.tiles[slot.tileIndex];
    candidates.push({ slot, tile, sites });
  }

  for (const hive of hives.values()) {
    const hTile = eco.tiles[hive.tileIndex];
    if (!hTile) continue;

    for (let b = 0; b < BEES_PER_HIVE; b++) {
      if (!candidates.length) break;
      const rng = new DeterministicRng(`bee:${eco.seed}:${eco.season}:${hive.tileIndex}:${b}`);

      // Score candidates by attraction * spectral match / distance.
      const scored = candidates.map((cand) => {
        const dist = Math.hypot(cand.tile.x - hTile.x, cand.tile.z - hTile.z);
        const top = cand.sites[0];
        const rgb = top.appearance ? [top.appearance.r, top.appearance.g, top.appearance.b] : [0.5, 0.5, 0.5];
        const match = spectralMatch(rgb, hive.preference);
        const weight = top.attraction * match / (1 + dist * 0.35);
        return { cand, weight };
      });
      scored.sort((x, y) => y.weight - x.weight);

      // Deterministic weighted pick for the first stop, then a distinct plant for cross-pollination.
      const topPool = scored.slice(0, Math.min(4, scored.length));
      const sumW = topPool.reduce((s, x) => s + Math.max(0.01, x.weight), 0);
      let pick = rng.range(0, sumW);
      let first = topPool[0].cand;
      for (const item of topPool) {
        pick -= Math.max(0.01, item.weight);
        if (pick <= 0) { first = item.cand; break; }
      }

      const stops = [];
      let carried = [];
      let donorHex = null;
      let donorNodeId = null;

      // Stop 1: collect emergent surface pollen molecules from plant A.
      const siteA = first.sites[0];
      const withdrawn = first.slot.flower.collectSurfacePollen(siteA.vertexId, 0.45);
      if (withdrawn.length) {
        carried = withdrawn.map(e => ({ chemical: e.chemical, amount: e.amount }));
        donorHex = first.slot.flower.genotype.toHexString();
        donorNodeId = first.slot.nodeId || first.slot.flower.id;
        stops.push({
          tileIndex: first.slot.tileIndex,
          vertexId: siteA.vertexId,
          rgb: blendColor(carried),
        });
        totalVisits++;
      } else {
        continue;
      }

      // Stop 2: fly to another plant, offer part of the carried chemicals through
      // normal competitive membrane uptake, and condense a cross-pollinated seed.
      const others = scored.filter(x => x.cand.slot.tileIndex !== first.slot.tileIndex);
      if (MAX_FLIGHT_HOPS >= 2 && others.length > 0 && carried.length > 0) {
        const second = others[Math.min(others.length - 1, Math.floor(rng.next() * Math.min(3, others.length)))].cand;
        const siteB = second.sites[0];
        const share = carried.map(e => ({ chemical: e.chemical, amount: e.amount * 0.45 }));
        const shareBefore = share.map(e => e.amount);
        const accepted = second.slot.flower.offerChemicals(share, { maxDose: 0.25, debitEntries: true });
        if (accepted > 0) {
          for (let k = 0; k < carried.length; k++) {
            const taken = Math.max(0, shareBefore[k] - share[k].amount);
            carried[k].amount = Math.max(0, carried[k].amount - taken);
          }
          if (accepted > 0.005 && donorHex && donorHex !== second.slot.flower.genotype.toHexString()) {
            const xseed = second.slot.flower.condenseCrossSeed(donorHex, donorNodeId);
            if (xseed) {
              crossSeeds++;
              hive.crossPollinations++;
            }
          }
        }
        // Top up from plant B's surface pool too.
        const more = second.slot.flower.collectSurfacePollen(siteB.vertexId, 0.25);
        for (const e of more) carried.push(e);
        stops.push({
          tileIndex: second.slot.tileIndex,
          vertexId: siteB.vertexId,
          rgb: blendColor(carried),
        });
        totalVisits++;
      }

      // Return to hive: convert delivered load into pollen currency by chemical energyDensity.
      let value = 0;
      let mass = 0;
      for (const { chemical, amount } of carried) {
        if (amount <= 0) continue;
        mass += amount;
        value += amount * (10 + (chemical.traits?.energyDensity || 0.3) * 20);
      }
      if (mass > 1e-4) {
        pollenGain += value;
        hive.pollenDelivered += value;
        // Learn preference toward the optics of energy-rich pollen.
        const rgb = blendColor(carried);
        const lr = clamp01(value / 40) * 0.25;
        hive.preference = [
          clamp01(hive.preference[0] * (1 - lr) + rgb[0] * lr),
          clamp01(hive.preference[1] * (1 - lr) + rgb[1] * lr),
          clamp01(hive.preference[2] * (1 - lr) + rgb[2] * lr),
        ];
        flights.push({
          hiveTile: hive.tileIndex,
          beeIndex: b,
          stops,
          color: rgb,
        });
      }
    }
  }

  eco.pollinatorFlights = flights;
  return { pollenGain, flights, crossSeeds, totalVisits };
}

export function serializeHives(eco) {
  if (!eco.hives || eco.hives.size === 0) return [];
  return [...eco.hives.values()].map(h => ({
    tileIndex: h.tileIndex,
    preference: h.preference.map(v => Number(v.toFixed(4))),
    pollenDelivered: Number(h.pollenDelivered.toFixed(2)),
    crossPollinations: h.crossPollinations || 0,
  }));
}

export function hydrateHives(eco, data) {
  eco.hives = new Map();
  if (Array.isArray(data)) {
    for (const h of data) {
      const idx = Number(h?.tileIndex);
      if (!Number.isInteger(idx)) continue;
      eco.hives.set(idx, {
        tileIndex: idx,
        preference: Array.isArray(h.preference) && h.preference.length === 3
          ? h.preference.map(v => clamp01(Number(v) || 0.5))
          : [0.5, 0.5, 0.5],
        pollenDelivered: Number(h.pollenDelivered) || 0,
        crossPollinations: Number(h.crossPollinations) || 0,
      });
    }
  }
  syncHives(eco);
}
