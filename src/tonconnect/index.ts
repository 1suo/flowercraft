import { TonConnectUI, type TonConnectUiCreateOptions, type TonConnectUiOptions } from '@tonconnect/ui';
import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  type InjectionKey,
  type PropType,
} from 'vue';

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
    const tonConnectUI = new TonConnectUI(props.options);
    provide(tonConnectUiKey, tonConnectUI);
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
