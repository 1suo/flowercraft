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

const tonConnectUiKey: InjectionKey<TonConnectUI> = Symbol('tonConnectUI');

export const useTonConnectUI = () => {
  const tonConnectUI = inject(tonConnectUiKey);
  if (!tonConnectUI) throw new Error('TonConnectUIProvider is not mounted.');
  const setOptions = (options: TonConnectUiOptions) => {
    tonConnectUI.uiOptions = options;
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
    const tonConnectUI = new TonConnectUI(props.options);
    const expectedChain = (String(import.meta.env.VITE_TON_NETWORK || '').toLowerCase() === 'mainnet' ? '-239' : '-3') as any;
    tonConnectUI.setConnectionNetwork(expectedChain);
    tonConnectUI.setConnectRequestParameters({ state: 'loading' });
    let currentWallet: Wallet | null = null;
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
      tonConnectUI.setConnectRequestParameters({ state: 'loading' });
      try {
        const challenge = await mainStore.requestTonProofChallenge();
        if (revision !== challengeRevision || tonConnectUI.connected) return;
        tonConnectUI.setConnectRequestParameters({
          state: 'ready',
          value: { tonProof: challenge.payload },
        });
      } catch {
        // Keep the connection request unavailable until an authenticated challenge can be loaded.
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
          // A restored connection can contain an already-consumed proof; try its cached server session.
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
    });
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
    return () => h('div', slots.default?.());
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
    onMounted(() => setOptions({ buttonRootId: props.buttonRootId }));
    onBeforeUnmount(() => setOptions({ buttonRootId: null }));
    return () => h('div', {
      ...attrs,
      id: props.buttonRootId,
      style: [{ width: 'fit-content' }, attrs.style],
    });
  },
});
