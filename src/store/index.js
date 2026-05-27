import { defineStore } from "pinia";
import { ref } from "vue";
import { retrieveLaunchParams } from '@telegram-apps/sdk-vue';

export const useStore = defineStore("main", () => {
  const level = ref(2);
  const stars = ref(50);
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

  const dnaItems = ref([]);

  const fetchJson = async (url, options) => {
    const { headers = {}, ...rest } = options || {};
    const response = await fetch(url, {
      ...rest,
      headers: { Accept: 'application/json', ...headers },
    });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.includes('application/json')) return null;
    return response.json();
  };

  const syncData = async () => {
    try {
      const { initDataRaw, startParam } = retrieveLaunchParams();
      if (!initDataRaw) return;

      const data = await fetchJson('/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': initDataRaw
        },
        body: JSON.stringify({
          stats: {
            level: level.value,
            dnaPoints: dnaPoints.value
          },
          referralCode: startParam
        })
      });

      if (data) {
        level.value = data.level;
        dnaPoints.value = data.dnaPoints;
        referralCode.value = data.referralCode;
        referrals.value = data.referralCount || 0;
      }
    } catch (e) {
      console.warn('Sync failed or not in Telegram environment', e);
    }
  };

  const fetchLeaderboard = async () => {
    try {
      const data = await fetchJson('/api/leaderboard');
      if (Array.isArray(data)) topBreeders.value = data;
    } catch (e) {
      console.warn('Leaderboard unavailable; using local defaults.', e);
    }
  };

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
    syncData,
    fetchLeaderboard
  };
});
