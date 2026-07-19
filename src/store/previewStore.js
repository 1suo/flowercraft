import { ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';

export const usePreviewStore = defineStore('previews', () => {
  const mainStore = useStore();
  const urls = ref({});
  const queues = new Map();

  const compositionKey = (nodeId, contextId) => `${nodeId}~${contextId}`;

  const urlFor = (nodeId, contextId) => (
    nodeId && contextId ? urls.value[compositionKey(nodeId, contextId)] || null : null
  );

  const clearUrl = (nodeId, contextId) => {
    if (!nodeId || !contextId) return null;
    const key = compositionKey(nodeId, contextId);
    const previous = urls.value[key];
    if (!previous) return null;
    if (previous.startsWith?.('blob:')) URL.revokeObjectURL(previous);
    const next = { ...urls.value };
    delete next[key];
    urls.value = next;
    return null;
  };

  const setUrl = (nodeId, contextId, url) => {
    const key = compositionKey(nodeId, contextId);
    if (url) {
      const previous = urls.value[key];
      urls.value = { ...urls.value, [key]: url };
      if (previous?.startsWith?.('blob:') && previous !== url) URL.revokeObjectURL(previous);
    }
    return url || null;
  };

  const captureAndUpload = (nodeId, contextId, renderer, revision = String(Date.now()), { required = false } = {}) => {
    if (!nodeId || !contextId || !renderer?.captureThumbnail) {
      const error = new Error('Flower preview capture is unavailable.');
      return required ? Promise.reject(error) : Promise.resolve(null);
    }
    const key = compositionKey(nodeId, contextId);
    const previous = queues.get(key) || Promise.resolve();
    const queued = previous.catch(() => {}).then(async () => {
      const blob = await renderer.captureThumbnail();
      if (!blob) {
        if (required) throw new Error('Flower preview capture returned no image.');
        return null;
      }
      const localUrl = setUrl(nodeId, contextId, URL.createObjectURL(blob));
      try {
        const result = await mainStore.uploadPreview(nodeId, contextId, revision, blob);
        if (required && !result?.preview) throw new Error('Flower preview upload did not persist the captured image.');
        return {
          ...result,
          remoteThumbnailUrl: result.thumbnailUrl || null,
          thumbnailUrl: localUrl,
        };
      } catch (error) {
        if (required) throw error;
        return { preview: null, thumbnailUrl: localUrl, persisted: false };
      }
    });
    queues.set(key, queued);
    return queued.finally(() => { if (queues.get(key) === queued) queues.delete(key); });
  };

  return { urls, urlFor, setUrl, clearUrl, captureAndUpload };
});
