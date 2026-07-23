import * as THREE from 'three';

export function createSharedMutationRenderSurface({ onStateChange } = {}) {
  let canvas = null;
  let renderer = null;
  let frameId = 0;
  let lossCount = 0;
  let disposed = false;
  let surfaceStatus = 'idle';
  const entries = new Map();

  const publishState = (status, error = '') => {
    surfaceStatus = status;
    onStateChange?.({ status, error, lossCount });
  };

  const handleContextLost = (event) => {
    event.preventDefault();
    lossCount += 1;
    publishState(lossCount >= 2 ? 'failed' : 'recovering', 'The graphics context was interrupted.');
  };

  const handleContextRestored = () => {
    publishState(lossCount >= 2 ? 'failed' : 'ready', lossCount >= 2 ? 'Graphics recovery failed twice.' : '');
  };

  const disposeRenderer = () => {
    if (!renderer) return;
    try {
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      renderer.dispose();
      renderer.forceContextLoss?.();
    } catch {
      // A lost browser context may reject cleanup; dropping the reference is enough.
    } finally {
      renderer = null;
    }
  };

  const ensureRenderer = () => {
    if (renderer) return renderer;
    if (!canvas) return null;
    if (surfaceStatus === 'failed') return null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: true,
        powerPreference: 'low-power',
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1;
      renderer.shadowMap.enabled = false;
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored, false);
    } catch (error) {
      try { renderer?.dispose?.(); } catch {}
      renderer = null;
      publishState('failed', error instanceof Error ? error.message : 'Graphics could not be initialized.');
      return null;
    }
    publishState('ready');
    return renderer;
  };

  const render = () => {
    frameId = requestAnimationFrame(render);
    if (!renderer || !canvas || disposed || surfaceStatus === 'failed') return;
    try {
      if (renderer.getContext().isContextLost()) return;
      const canvasRect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.round(canvasRect.width));
      const height = Math.max(1, Math.round(canvasRect.height));
      const size = renderer.getSize(new THREE.Vector2());
      if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);

      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
      renderer.clear(true, true, true);
      renderer.setScissorTest(true);

      for (const entry of entries.values()) {
        if (!entry.scene || !entry.camera || !entry.element?.isConnected) continue;
        const rect = entry.element.getBoundingClientRect();
        const left = Math.max(0, rect.left - canvasRect.left);
        const right = Math.min(canvasRect.width, rect.right - canvasRect.left);
        const top = Math.max(0, rect.top - canvasRect.top);
        const bottom = Math.min(canvasRect.height, rect.bottom - canvasRect.top);
        const viewportWidth = Math.max(0, right - left);
        const viewportHeight = Math.max(0, bottom - top);
        if (viewportWidth < 1 || viewportHeight < 1) continue;
        const viewportBottom = canvasRect.height - bottom;
        entry.camera.aspect = viewportWidth / viewportHeight;
        entry.camera.updateProjectionMatrix();
        renderer.setViewport(left, viewportBottom, viewportWidth, viewportHeight);
        renderer.setScissor(left, viewportBottom, viewportWidth, viewportHeight);
        renderer.clear(true, true, true);
        renderer.render(entry.scene, entry.camera);
      }
      renderer.setScissorTest(false);
    } catch (error) {
      publishState('failed', error instanceof Error ? error.message : 'Mutation graphics failed.');
    }
  };

  const attachCanvas = (nextCanvas) => {
    if (canvas === nextCanvas) return;
    disposeRenderer();
    canvas = nextCanvas || null;
    if (!canvas) {
      publishState('idle');
      return;
    }
    disposed = false;
    ensureRenderer();
    if (!frameId) frameId = requestAnimationFrame(render);
  };

  const register = (id, entry) => {
    entries.set(String(id), entry);
    ensureRenderer();
    return () => {
      entries.delete(String(id));
      renderer?.renderLists?.dispose?.();
    };
  };

  const captureTiles = () => {
    if (!renderer || !canvas || surfaceStatus !== 'ready' || renderer.getContext().isContextLost()) return {};
    const canvasRect = canvas.getBoundingClientRect();
    const pixelRatio = renderer.getPixelRatio();
    const captures = {};
    for (const [id, entry] of entries) {
      const rect = entry.element?.getBoundingClientRect?.();
      if (!rect?.width || !rect?.height) continue;
      const left = Math.max(0, rect.left - canvasRect.left);
      const top = Math.max(0, rect.top - canvasRect.top);
      const width = Math.min(rect.width, canvasRect.width - left);
      const height = Math.min(rect.height, canvasRect.height - top);
      if (width < 1 || height < 1) continue;
      const target = document.createElement('canvas');
      target.width = Math.max(1, Math.round(width * pixelRatio));
      target.height = Math.max(1, Math.round(height * pixelRatio));
      const context = target.getContext('2d');
      try {
        context?.drawImage(
          canvas,
          Math.round(left * pixelRatio),
          Math.round(top * pixelRatio),
          target.width,
          target.height,
          0,
          0,
          target.width,
          target.height,
        );
        captures[id] = target.toDataURL('image/webp', 0.72);
      } catch {
        // Fallback captures are optional and never replace canonical specimen data.
      }
    }
    return captures;
  };

  const dispose = () => {
    disposed = true;
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    entries.clear();
    disposeRenderer();
    canvas = null;
    publishState('idle');
  };

  return {
    attachCanvas,
    getRenderer: ensureRenderer,
    register,
    requestRender: () => {},
    captureTiles,
    resetFailures: () => {
      lossCount = 0;
      publishState('idle');
    },
    dispose,
  };
}
