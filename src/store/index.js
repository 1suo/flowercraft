import { defineStore } from "pinia";
import { ref, computed } from "vue";

export const useStore = defineStore("main", () => {
  const level = ref(8);
  const stars = ref(150);
  const ton = ref(3.42);
  const flowers = ref(5);
  const dnaPoints = ref(1247);
  const referrals = ref(12);
  const referralCode = ref('PHYTO_DNA_X7K9');

  const topBreeders = ref([
    { id: '1', name: 'PhytoMaster', level: 15, dnaPoints: 15420 },
    { id: '2', name: 'GeneHacker', level: 12, dnaPoints: 12890 },
    { id: '3', name: 'PlantWhisperer', level: 11, dnaPoints: 11250 },
    { id: '4', name: 'You', level: 8, dnaPoints: 8940, isCurrentUser: true },
  ]);

  const dailyTasks = ref([
    {
      id: '1',
      name: 'Daily Breeding',
      reward: 50,
      completed: true
    },
    {
      id: '2',
      name: 'Mutate 3 times',
      reward: 100,
      completed: false,
      progress: { current: 1, total: 3 }
    },
    {
      id: '3',
      name: 'Trade in Market',
      reward: 75,
      completed: false,
      claimable: true
    }
  ]);

  const dnaItems = ref([
    {
      id: 'dna-1',
      name: 'Luminous Petals DNA',
      rarity: 'epic',
      description: 'Permanent genetic trait adding bioluminescent properties',
      traits: ['Bioluminescence', 'Enhanced Growth', 'Energy Efficiency'],
      starPrice: 890,
      tonPrice: 12.5
    },
    {
      id: 'dna-2',
      name: 'Crystalline Stem DNA',
      rarity: 'legendary',
      description: 'Ultra-rare genetic modification for crystal-based structure',
      traits: ['Crystal Formation', 'Durability+', 'Rare Appearance'],
      starPrice: 1200,
      tonPrice: 18.9
    },
    {
      id: 'dna-3',
      name: 'Aurora Bloom DNA',
      rarity: 'rare',
      description: 'Color-shifting genetic sequence for dynamic appearance',
      traits: ['Color Shift', 'Attraction+', 'Mood Response'],
      starPrice: 450,
      tonPrice: 6.8
    }
  ]);

  return {
    level,
    stars,
    ton,
    flowers,
    dnaPoints,
    referrals,
    referralCode,
    topBreeders,
    dailyTasks,
    dnaItems,
  };
});