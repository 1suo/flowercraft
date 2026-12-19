export const DNA_STORE_PROTOCOL = Object.freeze({
  version: 5n,
  thumbnailCodec: 0x55n,
  thumbnailHashFunction: 0x12n,
});

export function isDnaStoreProtocolV5(protocol) {
  return protocol?.version === DNA_STORE_PROTOCOL.version
    && protocol?.thumbnailCodec === DNA_STORE_PROTOCOL.thumbnailCodec
    && protocol?.thumbnailHashFunction === DNA_STORE_PROTOCOL.thumbnailHashFunction;
}

export function dnaStoreProtocolTelemetry(protocol) {
  const finiteNumber = (value) => {
    try {
      const number = Number(value);
      return Number.isSafeInteger(number) ? number : null;
    } catch {
      return null;
    }
  };
  return {
    version: finiteNumber(protocol?.version),
    thumbnailCodec: finiteNumber(protocol?.thumbnailCodec),
    thumbnailHashFunction: finiteNumber(protocol?.thumbnailHashFunction),
  };
}
