import { TonConnectUI, type TonConnectUiCreateOptions, type TonConnectUiOptions } from '@tonconnect/ui';
import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  watch,
  type InjectionKey,
  type PropType,
} from 'vue';
import type { Wallet } from '@tonconnect/sdk';
import { useStore } from '../store/index.js';

const tonConnectUiKey: InjectionKey<TonConnectUI | null> = Symbol('tonConnectUI');

function getOrCreateTonConnectSingleton(options: TonConnectUiCreateOptions): TonConnectUI | null {
  const g = globalThis as any;
  if (g.__babylonTonConnectUI) return g.__babylonTonConnectUI as TonConnectUI;
  if (typeof window === 'undefined') return null;
  try {
    const instance = new TonConnectUI(options);
    g.__babylonTonConnectUI = instance;
    return instance;
  } catch (err) {
    console.warn('TonConnectUI unavailable in current environment:', err);
    return g.__babylonTonConnectUI || null;
  }
}

export const useTonConnectUI = () => {
  const tonConnectUI = inject(tonConnectUiKey, null);
  const setOptions = (options: TonConnectUiOptions) => {
    if (!tonConnectUI) return;
    try {
      tonConnectUI.uiOptions = options;
    } catch {
      // Ignore transient unmount / absent root element
    }
  };
  return [tonConnectUI, setOptions] as const;
};

export const TonConnectUIProvider = defineComponent({
  name: 'TonConnectUIProvider',
  props: {
    options: {
      type: Object as PropType<TonConnectUiCreateOptions>,
      required: true,
    },
  },
  setup(props, { slots }) {
    const mainStore = useStore();
    const tonConnectUI = getOrCreateTonConnectSingleton(props.options);

    if (!tonConnectUI) {
      provide(tonConnectUiKey, null);
      return () => h('div', { class: 'h-full w-full' }, slots.default?.());
    }

    const expectedChain = (String(import.meta.env.VITE_TON_NETWORK || '').toLowerCase() === 'mainnet' ? '-239' : '-3') as any;
    try {
      tonConnectUI.setConnectionNetwork(expectedChain);
      tonConnectUI.setConnectRequestParameters({ state: 'loading' });
    } catch {
      // Ignore duplicate network setup during HMR
    }

    let currentWallet: Wallet | null = tonConnectUI.wallet || null;
    let previousWalletKey = '';
    let challengeRevision = 0;
    let statusRevision = 0;
    let challengeTimer: ReturnType<typeof setInterval> | null = null;
    let challengeRetryTimer: ReturnType<typeof setTimeout> | null = null;

    const walletKey = (wallet: Wallet | null) => wallet
      ? `${wallet.account.address}|${wallet.account.chain}`
      : '';

    const configureProofRequest = async () => {
      const revision = ++challengeRevision;
      if (challengeRetryTimer) {
        clearTimeout(challengeRetryTimer);
        challengeRetryTimer = null;
      }
      if (tonConnectUI.connected || !mainStore.authenticated || mainStore.usingDevelopmentSession) return;
      try {
        tonConnectUI.setConnectRequestParameters({ state: 'loading' });
        const challenge = await mainStore.requestTonProofChallenge();
        if (revision !== challengeRevision || tonConnectUI.connected) return;
        tonConnectUI.setConnectRequestParameters({
          state: 'ready',
          value: { tonProof: challenge.payload },
        });
      } catch {
        if (revision === challengeRevision && !tonConnectUI.connected) {
          challengeRetryTimer = setTimeout(() => { void configureProofRequest(); }, 5_000);
        }
      }
    };

    const authenticateWallet = async (wallet: Wallet | null) => {
      const revision = ++statusRevision;
      currentWallet = wallet;
      const nextKey = walletKey(wallet);
      const sessionEpoch = mainStore.beginTonWalletSessionContext(nextKey);
      if (!wallet) {
        mainStore.setTonWalletProofStatus('idle');
        if (previousWalletKey) await mainStore.revokeTonWalletSession(sessionEpoch).catch(() => {});
        if (revision !== statusRevision || currentWallet !== null) return;
        previousWalletKey = '';
        await configureProofRequest();
        return;
      }
      previousWalletKey = nextKey;
      if (!mainStore.authenticated || mainStore.usingDevelopmentSession) {
        mainStore.setTonWalletProofStatus('idle');
        return;
      }
      mainStore.setTonWalletProofStatus('loading');
      let proofError = '';
      const reply = wallet.connectItems?.tonProof;
      if (reply && 'proof' in reply) {
        try {
          const verified = await mainStore.verifyTonWalletProof(wallet.account, reply.proof, sessionEpoch);
          if (revision !== statusRevision || walletKey(currentWallet) !== nextKey) return;
          if (verified) return;
        } catch (cause) {
          proofError = cause instanceof Error ? cause.message : 'TON wallet ownership verification failed.';
        }
      } else if (reply && 'error' in reply) {
        proofError = `TON wallet proof failed: ${String(reply.error || 'the wallet rejected the proof request')}.`;
      }
      if (revision !== statusRevision || walletKey(currentWallet) !== nextKey) return;
      const restored = await mainStore.restoreTonWalletSession(wallet.account, sessionEpoch);
      if (revision !== statusRevision || walletKey(currentWallet) !== nextKey) return;
      if (restored) return;
      if (!mainStore.authenticated || mainStore.usingDevelopmentSession) {
        mainStore.setTonWalletProofStatus('idle');
        return;
      }
      mainStore.setTonWalletProofStatus(
        'error',
        proofError || 'Disconnect and reconnect the TON wallet to verify ownership.',
      );
    };

    const unsubscribe = tonConnectUI.onStatusChange((wallet) => {
      void authenticateWallet(wallet);
    });
    const stopSessionWatch = watch(
      () => `${mainStore.authenticated}|${mainStore.profile?.id || ''}|${mainStore.usingDevelopmentSession}`,
      () => {
        if (currentWallet) void authenticateWallet(currentWallet);
        else void configureProofRequest();
      },
      { immediate: true },
    );
    void tonConnectUI.connectionRestored.then(() => {
      if (currentWallet) return authenticateWallet(currentWallet);
      return configureProofRequest();
    }).catch(() => {});

    challengeTimer = setInterval(() => { void configureProofRequest(); }, 8 * 60 * 1_000);
    provide(tonConnectUiKey, tonConnectUI);

    onBeforeUnmount(() => {
      challengeRevision += 1;
      statusRevision += 1;
      currentWallet = null;
      mainStore.beginTonWalletSessionContext('__provider_unmounted__');
      unsubscribe();
      stopSessionWatch();
      if (challengeTimer) clearInterval(challengeTimer);
      if (challengeRetryTimer) clearTimeout(challengeRetryTimer);
    });

    return () => h('div', { class: 'h-full w-full' }, slots.default?.());
  },
});

export const TonConnectButton = defineComponent({
  name: 'TonConnectButton',
  inheritAttrs: false,
  props: {
    buttonRootId: {
      type: String,
      default: 'ton-connect-button',
    },
  },
  setup(props, { attrs }) {
    const [, setOptions] = useTonConnectUI();
    onMounted(() => {
      if (typeof document !== 'undefined' && document.getElementById(props.buttonRootId)) {
        setOptions({ buttonRootId: props.buttonRootId });
      }
    });
    onBeforeUnmount(() => setOptions({ buttonRootId: null }));
    return () => h('div', {
      ...attrs,
      id: props.buttonRootId,
      style: [{ width: 'fit-content' }, attrs.style],
    });
  },
});
