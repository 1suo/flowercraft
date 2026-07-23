<template>
  <Teleport to="body">
    <div v-if="activeTip && targetRect" class="onboarding-layer">
      <span class="onboarding-spotlight" :style="spotlightStyle" aria-hidden="true" />
      <section
        ref="cardRef"
        class="onboarding-card"
        :style="cardStyle"
        role="dialog"
        aria-live="polite"
        :aria-label="activeTip.title"
      >
        <span class="onboarding-step">{{ activeTip.step }}</span>
        <strong>{{ activeTip.title }}</strong>
        <p>{{ activeTip.body }}</p>
        <div class="onboarding-actions">
          <template v-if="replayIndex >= 0">
            <button type="button" class="fc-control" @click="finishReplay">Done</button>
            <button type="button" class="fc-control fc-control-primary" @click="nextReplay">
              {{ replayIndex === replayTips.length - 1 ? 'Finish' : 'Next' }}
            </button>
          </template>
          <template v-else>
            <button
              v-if="onboarding.status === 'active' && onboarding.stage !== 'complete'"
              type="button"
              class="fc-control"
              :disabled="updating"
              @click="skip"
            >
              Skip tour
            </button>
            <button type="button" class="fc-control fc-control-primary" :disabled="updating" @click="dismiss">
              Got it
            </button>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore';

type OnboardingState = {
  version: number
  status: 'active' | 'skipped' | 'complete'
  stage: 'grow' | 'mutate' | 'generation-2' | 'generation-3' | 'complete'
  dismissedTipIds: string[]
}

type CoachTip = {
  id: string
  target: string
  step: string
  title: string
  body: string
}

const props = defineProps<{
  onboarding: OnboardingState
  currentPage: string
}>();

const emit = defineEmits<{ navigate: [page: string] }>();
const store = useStore();
const ui = useUiStore();
const activeTip = ref<CoachTip | null>(null);
const targetElement = ref<HTMLElement | null>(null);
const targetRect = ref<DOMRect | null>(null);
const cardRef = ref<HTMLElement | null>(null);
const replayIndex = ref(-1);
const updating = ref(false);
const trackedTips = new Set<string>();
let mutationObserver: MutationObserver | null = null;
let resizeObserver: ResizeObserver | null = null;
let refreshFrame = 0;

const replayTips: CoachTip[] = [
  { id: 'grow-first', target: 'grow-first', step: '1 of 3', title: 'Grow the flower', body: 'Use growth to express the current genotype.' },
  { id: 'mutate-first', target: 'mutate-first', step: '2 of 3', title: 'Open mutation', body: 'Compare a parent with eight new variants.' },
  { id: 'garden-next', target: 'garden-next', step: '3 of 3', title: 'Place a favorite', body: 'Garden keeps chosen lineage compositions on display.' },
];

const stageTip = (): CoachTip | null => {
  const dismissed = new Set(props.onboarding.dismissedTipIds || []);
  if (props.onboarding.status === 'skipped') return null;
  if (props.onboarding.stage === 'grow') {
    return dismissed.has('grow-first')
      ? null
      : { id: 'grow-first', target: 'grow-first', step: 'First step', title: 'Grow the flower', body: 'Grow ten steps to reveal how this genotype develops.' };
  }
  if (props.onboarding.stage === 'mutate') {
    const choice = visibleTarget('choose-child');
    if (choice && !dismissed.has('choose-child')) {
      return { id: 'choose-child', target: 'choose-child', step: 'Choose a branch', title: 'Pick the next parent', body: 'Tap any child when all nine flowers are ready.' };
    }
    return dismissed.has('mutate-first')
      ? null
      : { id: 'mutate-first', target: 'mutate-first', step: 'Next step', title: 'Create variants', body: 'Open mutation to grow a parent and eight children together.' };
  }
  if (props.onboarding.stage === 'generation-2' || props.onboarding.stage === 'generation-3') {
    if (dismissed.has('generation-progress')) return null;
    const selected = props.onboarding.stage === 'generation-2' ? 1 : 2;
    return {
      id: 'generation-progress',
      target: visibleTarget('choose-child') ? 'choose-child' : 'mutate-first',
      step: `${selected} of 3 selected`,
      title: `Choose generation ${selected + 1}`,
      body: 'Continue from the chosen child until three generations are accepted.',
    };
  }
  return dismissed.has('garden-next')
    ? null
    : { id: 'garden-next', target: 'garden-next', step: 'Core loop complete', title: 'Open the Garden', body: 'Place a retained flower, then explore the rest at your own pace.' };
};

function visibleTarget(id: string) {
  const elements = document.querySelectorAll<HTMLElement>(`[data-onboarding-target="${id}"]`);
  return Array.from(elements).find((element) => {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  }) || null;
}

function updateRect() {
  if (!targetElement.value) {
    targetRect.value = null;
    return;
  }
  const rect = targetElement.value.getBoundingClientRect();
  targetRect.value = rect.width > 0 && rect.height > 0 ? rect : null;
}

function refresh() {
  window.cancelAnimationFrame(refreshFrame);
  refreshFrame = window.requestAnimationFrame(async () => {
    const tip = replayIndex.value >= 0 ? replayTips[replayIndex.value] : stageTip();
    const target = tip ? visibleTarget(tip.target) : null;
    activeTip.value = target ? tip : null;
    if (targetElement.value !== target) {
      resizeObserver?.disconnect();
      targetElement.value = target;
      if (target) resizeObserver?.observe(target);
    }
    updateRect();
    await nextTick();
    updateRect();
  });
}

const spotlightStyle = computed(() => {
  const rect = targetRect.value;
  if (!rect) return {};
  return {
    left: `${Math.max(4, rect.left - 5)}px`,
    top: `${Math.max(4, rect.top - 5)}px`,
    width: `${Math.max(1, rect.width + 10)}px`,
    height: `${Math.max(1, rect.height + 10)}px`,
  };
});

const cardStyle = computed(() => {
  const rect = targetRect.value;
  if (!rect) return {};
  const viewportWidth = window.visualViewport?.width || window.innerWidth;
  const viewportHeight = window.visualViewport?.height || window.innerHeight;
  const width = Math.min(280, viewportWidth - 24);
  const height = cardRef.value?.offsetHeight || 154;
  const left = Math.max(12, Math.min(viewportWidth - width - 12, rect.left + rect.width / 2 - width / 2));
  const below = rect.bottom + 12;
  const top = below + height <= viewportHeight - 12
    ? below
    : Math.max(12, rect.top - height - 12);
  return { left: `${left}px`, top: `${top}px`, width: `${width}px` };
});

async function updateOnboarding(payload: Record<string, string>) {
  if (updating.value) return false;
  updating.value = true;
  try {
    await store.gameAction('updateOnboarding', payload);
    return true;
  } catch (error) {
    ui.addToast({
      type: 'error',
      title: 'Guidance unchanged',
      message: error instanceof Error ? error.message : 'Could not update guidance.',
    });
  } finally {
    updating.value = false;
    refresh();
  }
  return false;
}

function dismiss() {
  if (!activeTip.value) return;
  void updateOnboarding({ operation: 'dismiss', tipId: activeTip.value.id });
}

async function skip() {
  if (await updateOnboarding({ operation: 'skip' })) {
    void store.trackProductEvent(
      'onboarding_skipped',
      { stage: props.onboarding.stage },
      `onboarding-skipped-v${props.onboarding.version}`,
    );
  }
}

function finishReplay() {
  replayIndex.value = -1;
  refresh();
}

function nextReplay() {
  if (replayIndex.value >= replayTips.length - 1) {
    finishReplay();
    return;
  }
  replayIndex.value += 1;
  refresh();
}

function beginReplay() {
  emit('navigate', 'lab');
  replayIndex.value = 0;
  nextTick(refresh);
}

watch(
  () => [props.onboarding.status, props.onboarding.stage, ...(props.onboarding.dismissedTipIds || []), props.currentPage],
  refresh,
);

watch(activeTip, (tip) => {
  if (!tip || replayIndex.value >= 0) return;
  const eventId = `onboarding-tip-v${props.onboarding.version}-${tip.id}-${props.onboarding.stage}`;
  if (trackedTips.has(eventId)) return;
  trackedTips.add(eventId);
  void store.trackProductEvent('onboarding_tip_seen', {
    tipId: tip.id,
    stage: props.onboarding.stage,
  }, eventId);
});

onMounted(() => {
  resizeObserver = new ResizeObserver(updateRect);
  mutationObserver = new MutationObserver((mutations) => {
    const externalMutation = mutations.some(({ target }) => (
      !(target instanceof Element) || !target.closest('.onboarding-layer')
    ));
    if (externalMutation) refresh();
  });
  mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  window.addEventListener('resize', refresh);
  window.addEventListener('scroll', refresh, true);
  window.addEventListener('edenica:replay-onboarding', beginReplay);
  window.visualViewport?.addEventListener('resize', refresh);
  refresh();
});

onBeforeUnmount(() => {
  window.cancelAnimationFrame(refreshFrame);
  mutationObserver?.disconnect();
  resizeObserver?.disconnect();
  window.removeEventListener('resize', refresh);
  window.removeEventListener('scroll', refresh, true);
  window.removeEventListener('edenica:replay-onboarding', beginReplay);
  window.visualViewport?.removeEventListener('resize', refresh);
});
</script>

<style scoped>
.onboarding-layer {
  @apply pointer-events-none fixed inset-0 z-[180];
}

.onboarding-spotlight {
  @apply fixed rounded-xl border-2 border-primary-300;
  box-shadow: 0 0 0 9999px rgb(0 0 0 / 0.58), 0 0 0 4px rgb(110 231 183 / 0.16);
}

.onboarding-card {
  @apply pointer-events-auto fixed rounded-lg border border-glass-border bg-dark-950 p-4 text-left shadow-2xl;
}

.onboarding-step {
  @apply block font-mono text-[8px] uppercase text-primary-300;
}

.onboarding-card strong {
  @apply mt-1 block font-mono text-sm text-white;
}

.onboarding-card p {
  @apply mt-2 text-[11px] leading-5 text-dark-300;
}

.onboarding-actions {
  @apply mt-4 flex justify-end gap-2;
}

.onboarding-actions button {
  @apply min-h-9 px-3 text-[10px];
}
</style>
