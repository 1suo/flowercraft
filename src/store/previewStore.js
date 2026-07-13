import { ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';

export const usePreviewStore = defineStore('previews', () => {
  const mainStore = useStore();
  const urls = ref({});
  const queues = new Map();

  const setUrl = (nodeId, url) => {
    if (url) urls.value = { ...urls.value, [nodeId]: url };
    return url || null;
  };

  const captureAndUpload = (nodeId, renderer, revision = String(Date.now())) => {
    if (!nodeId || !renderer?.captureThumbnail) return Promise.resolve(null);
    const previous = queues.get(nodeId) || Promise.resolve();
    const queued = previous.catch(() => {}).then(async () => {
      const blob = await renderer.captureThumbnail();
      if (!blob) return null;
      const result = await mainStore.uploadPreview(nodeId, revision, blob);
      setUrl(nodeId, result.thumbnailUrl);
      return result;
    });
    queues.set(nodeId, queued);
    return queued.finally(() => { if (queues.get(nodeId) === queued) queues.delete(nodeId); });
  };

  return { urls, setUrl, captureAndUpload };
});
