import {
  Cell,
  Slice,
  Address,
  Builder,
  beginCell,
  ComputeError,
  TupleItem,
  TupleReader,
  Dictionary,
  contractAddress,
  address,
  ContractProvider,
  Sender,
  Contract,
  ContractABI,
  ABIType,
  ABIGetter,
  ABIReceiver,
  TupleBuilder,
  DictionaryValue,
} from "@ton/core";

export type DataSize = {
  $$type: "DataSize";
  cells: bigint;
  bits: bigint;
  refs: bigint;
};

export function storeDataSize(src: DataSize) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.cells, 257);
    b_0.storeInt(src.bits, 257);
    b_0.storeInt(src.refs, 257);
  };
}

export function loadDataSize(slice: Slice) {
  const sc_0 = slice;
  const _cells = sc_0.loadIntBig(257);
  const _bits = sc_0.loadIntBig(257);
  const _refs = sc_0.loadIntBig(257);
  return {
    $$type: "DataSize" as const,
    cells: _cells,
    bits: _bits,
    refs: _refs,
  };
}

export function loadTupleDataSize(source: TupleReader) {
  const _cells = source.readBigNumber();
  const _bits = source.readBigNumber();
  const _refs = source.readBigNumber();
  return {
    $$type: "DataSize" as const,
    cells: _cells,
    bits: _bits,
    refs: _refs,
  };
}

export function loadGetterTupleDataSize(source: TupleReader) {
  const _cells = source.readBigNumber();
  const _bits = source.readBigNumber();
  const _refs = source.readBigNumber();
  return {
    $$type: "DataSize" as const,
    cells: _cells,
    bits: _bits,
    refs: _refs,
  };
}

export function storeTupleDataSize(source: DataSize) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.cells);
  builder.writeNumber(source.bits);
  builder.writeNumber(source.refs);
  return builder.build();
}

export function dictValueParserDataSize(): DictionaryValue<DataSize> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDataSize(src)).endCell());
    },
    parse: (src) => {
      return loadDataSize(src.loadRef().beginParse());
    },
  };
}

export type SignedBundle = {
  $$type: "SignedBundle";
  signature: Buffer;
  signedData: Slice;
};

export function storeSignedBundle(src: SignedBundle) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeBuffer(src.signature);
    b_0.storeBuilder(src.signedData.asBuilder());
  };
}

export function loadSignedBundle(slice: Slice) {
  const sc_0 = slice;
  const _signature = sc_0.loadBuffer(64);
  const _signedData = sc_0;
  return {
    $$type: "SignedBundle" as const,
    signature: _signature,
    signedData: _signedData,
  };
}

export function loadTupleSignedBundle(source: TupleReader) {
  const _signature = source.readBuffer();
  const _signedData = source.readCell().asSlice();
  return {
    $$type: "SignedBundle" as const,
    signature: _signature,
    signedData: _signedData,
  };
}

export function loadGetterTupleSignedBundle(source: TupleReader) {
  const _signature = source.readBuffer();
  const _signedData = source.readCell().asSlice();
  return {
    $$type: "SignedBundle" as const,
    signature: _signature,
    signedData: _signedData,
  };
}

export function storeTupleSignedBundle(source: SignedBundle) {
  const builder = new TupleBuilder();
  builder.writeBuffer(source.signature);
  builder.writeSlice(source.signedData.asCell());
  return builder.build();
}

export function dictValueParserSignedBundle(): DictionaryValue<SignedBundle> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeSignedBundle(src)).endCell());
    },
    parse: (src) => {
      return loadSignedBundle(src.loadRef().beginParse());
    },
  };
}

export type StateInit = {
  $$type: "StateInit";
  code: Cell;
  data: Cell;
};

export function storeStateInit(src: StateInit) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeRef(src.code);
    b_0.storeRef(src.data);
  };
}

export function loadStateInit(slice: Slice) {
  const sc_0 = slice;
  const _code = sc_0.loadRef();
  const _data = sc_0.loadRef();
  return { $$type: "StateInit" as const, code: _code, data: _data };
}

export function loadTupleStateInit(source: TupleReader) {
  const _code = source.readCell();
  const _data = source.readCell();
  return { $$type: "StateInit" as const, code: _code, data: _data };
}

export function loadGetterTupleStateInit(source: TupleReader) {
  const _code = source.readCell();
  const _data = source.readCell();
  return { $$type: "StateInit" as const, code: _code, data: _data };
}

export function storeTupleStateInit(source: StateInit) {
  const builder = new TupleBuilder();
  builder.writeCell(source.code);
  builder.writeCell(source.data);
  return builder.build();
}

export function dictValueParserStateInit(): DictionaryValue<StateInit> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeStateInit(src)).endCell());
    },
    parse: (src) => {
      return loadStateInit(src.loadRef().beginParse());
    },
  };
}

export type Context = {
  $$type: "Context";
  bounceable: boolean;
  sender: Address;
  value: bigint;
  raw: Slice;
};

export function storeContext(src: Context) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeBit(src.bounceable);
    b_0.storeAddress(src.sender);
    b_0.storeInt(src.value, 257);
    b_0.storeRef(src.raw.asCell());
  };
}

export function loadContext(slice: Slice) {
  const sc_0 = slice;
  const _bounceable = sc_0.loadBit();
  const _sender = sc_0.loadAddress();
  const _value = sc_0.loadIntBig(257);
  const _raw = sc_0.loadRef().asSlice();
  return {
    $$type: "Context" as const,
    bounceable: _bounceable,
    sender: _sender,
    value: _value,
    raw: _raw,
  };
}

export function loadTupleContext(source: TupleReader) {
  const _bounceable = source.readBoolean();
  const _sender = source.readAddress();
  const _value = source.readBigNumber();
  const _raw = source.readCell().asSlice();
  return {
    $$type: "Context" as const,
    bounceable: _bounceable,
    sender: _sender,
    value: _value,
    raw: _raw,
  };
}

export function loadGetterTupleContext(source: TupleReader) {
  const _bounceable = source.readBoolean();
  const _sender = source.readAddress();
  const _value = source.readBigNumber();
  const _raw = source.readCell().asSlice();
  return {
    $$type: "Context" as const,
    bounceable: _bounceable,
    sender: _sender,
    value: _value,
    raw: _raw,
  };
}

export function storeTupleContext(source: Context) {
  const builder = new TupleBuilder();
  builder.writeBoolean(source.bounceable);
  builder.writeAddress(source.sender);
  builder.writeNumber(source.value);
  builder.writeSlice(source.raw.asCell());
  return builder.build();
}

export function dictValueParserContext(): DictionaryValue<Context> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeContext(src)).endCell());
    },
    parse: (src) => {
      return loadContext(src.loadRef().beginParse());
    },
  };
}

export type SendParameters = {
  $$type: "SendParameters";
  mode: bigint;
  body: Cell | null;
  code: Cell | null;
  data: Cell | null;
  value: bigint;
  to: Address;
  bounce: boolean;
};

export function storeSendParameters(src: SendParameters) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.mode, 257);
    if (src.body !== null && src.body !== undefined) {
      b_0.storeBit(true).storeRef(src.body);
    } else {
      b_0.storeBit(false);
    }
    if (src.code !== null && src.code !== undefined) {
      b_0.storeBit(true).storeRef(src.code);
    } else {
      b_0.storeBit(false);
    }
    if (src.data !== null && src.data !== undefined) {
      b_0.storeBit(true).storeRef(src.data);
    } else {
      b_0.storeBit(false);
    }
    b_0.storeInt(src.value, 257);
    b_0.storeAddress(src.to);
    b_0.storeBit(src.bounce);
  };
}

export function loadSendParameters(slice: Slice) {
  const sc_0 = slice;
  const _mode = sc_0.loadIntBig(257);
  const _body = sc_0.loadBit() ? sc_0.loadRef() : null;
  const _code = sc_0.loadBit() ? sc_0.loadRef() : null;
  const _data = sc_0.loadBit() ? sc_0.loadRef() : null;
  const _value = sc_0.loadIntBig(257);
  const _to = sc_0.loadAddress();
  const _bounce = sc_0.loadBit();
  return {
    $$type: "SendParameters" as const,
    mode: _mode,
    body: _body,
    code: _code,
    data: _data,
    value: _value,
    to: _to,
    bounce: _bounce,
  };
}

export function loadTupleSendParameters(source: TupleReader) {
  const _mode = source.readBigNumber();
  const _body = source.readCellOpt();
  const _code = source.readCellOpt();
  const _data = source.readCellOpt();
  const _value = source.readBigNumber();
  const _to = source.readAddress();
  const _bounce = source.readBoolean();
  return {
    $$type: "SendParameters" as const,
    mode: _mode,
    body: _body,
    code: _code,
    data: _data,
    value: _value,
    to: _to,
    bounce: _bounce,
  };
}

export function loadGetterTupleSendParameters(source: TupleReader) {
  const _mode = source.readBigNumber();
  const _body = source.readCellOpt();
  const _code = source.readCellOpt();
  const _data = source.readCellOpt();
  const _value = source.readBigNumber();
  const _to = source.readAddress();
  const _bounce = source.readBoolean();
  return {
    $$type: "SendParameters" as const,
    mode: _mode,
    body: _body,
    code: _code,
    data: _data,
    value: _value,
    to: _to,
    bounce: _bounce,
  };
}

export function storeTupleSendParameters(source: SendParameters) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.mode);
  builder.writeCell(source.body);
  builder.writeCell(source.code);
  builder.writeCell(source.data);
  builder.writeNumber(source.value);
  builder.writeAddress(source.to);
  builder.writeBoolean(source.bounce);
  return builder.build();
}

export function dictValueParserSendParameters(): DictionaryValue<SendParameters> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeSendParameters(src)).endCell());
    },
    parse: (src) => {
      return loadSendParameters(src.loadRef().beginParse());
    },
  };
}

export type MessageParameters = {
  $$type: "MessageParameters";
  mode: bigint;
  body: Cell | null;
  value: bigint;
  to: Address;
  bounce: boolean;
};

export function storeMessageParameters(src: MessageParameters) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.mode, 257);
    if (src.body !== null && src.body !== undefined) {
      b_0.storeBit(true).storeRef(src.body);
    } else {
      b_0.storeBit(false);
    }
    b_0.storeInt(src.value, 257);
    b_0.storeAddress(src.to);
    b_0.storeBit(src.bounce);
  };
}

export function loadMessageParameters(slice: Slice) {
  const sc_0 = slice;
  const _mode = sc_0.loadIntBig(257);
  const _body = sc_0.loadBit() ? sc_0.loadRef() : null;
  const _value = sc_0.loadIntBig(257);
  const _to = sc_0.loadAddress();
  const _bounce = sc_0.loadBit();
  return {
    $$type: "MessageParameters" as const,
    mode: _mode,
    body: _body,
    value: _value,
    to: _to,
    bounce: _bounce,
  };
}

export function loadTupleMessageParameters(source: TupleReader) {
  const _mode = source.readBigNumber();
  const _body = source.readCellOpt();
  const _value = source.readBigNumber();
  const _to = source.readAddress();
  const _bounce = source.readBoolean();
  return {
    $$type: "MessageParameters" as const,
    mode: _mode,
    body: _body,
    value: _value,
    to: _to,
    bounce: _bounce,
  };
}

export function loadGetterTupleMessageParameters(source: TupleReader) {
  const _mode = source.readBigNumber();
  const _body = source.readCellOpt();
  const _value = source.readBigNumber();
  const _to = source.readAddress();
  const _bounce = source.readBoolean();
  return {
    $$type: "MessageParameters" as const,
    mode: _mode,
    body: _body,
    value: _value,
    to: _to,
    bounce: _bounce,
  };
}

export function storeTupleMessageParameters(source: MessageParameters) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.mode);
  builder.writeCell(source.body);
  builder.writeNumber(source.value);
  builder.writeAddress(source.to);
  builder.writeBoolean(source.bounce);
  return builder.build();
}

export function dictValueParserMessageParameters(): DictionaryValue<MessageParameters> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(
        beginCell().store(storeMessageParameters(src)).endCell()
      );
    },
    parse: (src) => {
      return loadMessageParameters(src.loadRef().beginParse());
    },
  };
}

export type DeployParameters = {
  $$type: "DeployParameters";
  mode: bigint;
  body: Cell | null;
  value: bigint;
  bounce: boolean;
  init: StateInit;
};

export function storeDeployParameters(src: DeployParameters) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.mode, 257);
    if (src.body !== null && src.body !== undefined) {
      b_0.storeBit(true).storeRef(src.body);
    } else {
      b_0.storeBit(false);
    }
    b_0.storeInt(src.value, 257);
    b_0.storeBit(src.bounce);
    b_0.store(storeStateInit(src.init));
  };
}

export function loadDeployParameters(slice: Slice) {
  const sc_0 = slice;
  const _mode = sc_0.loadIntBig(257);
  const _body = sc_0.loadBit() ? sc_0.loadRef() : null;
  const _value = sc_0.loadIntBig(257);
  const _bounce = sc_0.loadBit();
  const _init = loadStateInit(sc_0);
  return {
    $$type: "DeployParameters" as const,
    mode: _mode,
    body: _body,
    value: _value,
    bounce: _bounce,
    init: _init,
  };
}

export function loadTupleDeployParameters(source: TupleReader) {
  const _mode = source.readBigNumber();
  const _body = source.readCellOpt();
  const _value = source.readBigNumber();
  const _bounce = source.readBoolean();
  const _init = loadTupleStateInit(source);
  return {
    $$type: "DeployParameters" as const,
    mode: _mode,
    body: _body,
    value: _value,
    bounce: _bounce,
    init: _init,
  };
}

export function loadGetterTupleDeployParameters(source: TupleReader) {
  const _mode = source.readBigNumber();
  const _body = source.readCellOpt();
  const _value = source.readBigNumber();
  const _bounce = source.readBoolean();
  const _init = loadGetterTupleStateInit(source);
  return {
    $$type: "DeployParameters" as const,
    mode: _mode,
    body: _body,
    value: _value,
    bounce: _bounce,
    init: _init,
  };
}

export function storeTupleDeployParameters(source: DeployParameters) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.mode);
  builder.writeCell(source.body);
  builder.writeNumber(source.value);
  builder.writeBoolean(source.bounce);
  builder.writeTuple(storeTupleStateInit(source.init));
  return builder.build();
}

export function dictValueParserDeployParameters(): DictionaryValue<DeployParameters> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDeployParameters(src)).endCell());
    },
    parse: (src) => {
      return loadDeployParameters(src.loadRef().beginParse());
    },
  };
}

export type StdAddress = {
  $$type: "StdAddress";
  workchain: bigint;
  address: bigint;
};

export function storeStdAddress(src: StdAddress) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.workchain, 8);
    b_0.storeUint(src.address, 256);
  };
}

export function loadStdAddress(slice: Slice) {
  const sc_0 = slice;
  const _workchain = sc_0.loadIntBig(8);
  const _address = sc_0.loadUintBig(256);
  return {
    $$type: "StdAddress" as const,
    workchain: _workchain,
    address: _address,
  };
}

export function loadTupleStdAddress(source: TupleReader) {
  const _workchain = source.readBigNumber();
  const _address = source.readBigNumber();
  return {
    $$type: "StdAddress" as const,
    workchain: _workchain,
    address: _address,
  };
}

export function loadGetterTupleStdAddress(source: TupleReader) {
  const _workchain = source.readBigNumber();
  const _address = source.readBigNumber();
  return {
    $$type: "StdAddress" as const,
    workchain: _workchain,
    address: _address,
  };
}

export function storeTupleStdAddress(source: StdAddress) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.workchain);
  builder.writeNumber(source.address);
  return builder.build();
}

export function dictValueParserStdAddress(): DictionaryValue<StdAddress> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeStdAddress(src)).endCell());
    },
    parse: (src) => {
      return loadStdAddress(src.loadRef().beginParse());
    },
  };
}

export type VarAddress = {
  $$type: "VarAddress";
  workchain: bigint;
  address: Slice;
};

export function storeVarAddress(src: VarAddress) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.workchain, 32);
    b_0.storeRef(src.address.asCell());
  };
}

export function loadVarAddress(slice: Slice) {
  const sc_0 = slice;
  const _workchain = sc_0.loadIntBig(32);
  const _address = sc_0.loadRef().asSlice();
  return {
    $$type: "VarAddress" as const,
    workchain: _workchain,
    address: _address,
  };
}

export function loadTupleVarAddress(source: TupleReader) {
  const _workchain = source.readBigNumber();
  const _address = source.readCell().asSlice();
  return {
    $$type: "VarAddress" as const,
    workchain: _workchain,
    address: _address,
  };
}

export function loadGetterTupleVarAddress(source: TupleReader) {
  const _workchain = source.readBigNumber();
  const _address = source.readCell().asSlice();
  return {
    $$type: "VarAddress" as const,
    workchain: _workchain,
    address: _address,
  };
}

export function storeTupleVarAddress(source: VarAddress) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.workchain);
  builder.writeSlice(source.address.asCell());
  return builder.build();
}

export function dictValueParserVarAddress(): DictionaryValue<VarAddress> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeVarAddress(src)).endCell());
    },
    parse: (src) => {
      return loadVarAddress(src.loadRef().beginParse());
    },
  };
}

export type BasechainAddress = {
  $$type: "BasechainAddress";
  hash: bigint | null;
};

export function storeBasechainAddress(src: BasechainAddress) {
  return (builder: Builder) => {
    const b_0 = builder;
    if (src.hash !== null && src.hash !== undefined) {
      b_0.storeBit(true).storeInt(src.hash, 257);
    } else {
      b_0.storeBit(false);
    }
  };
}

export function loadBasechainAddress(slice: Slice) {
  const sc_0 = slice;
  const _hash = sc_0.loadBit() ? sc_0.loadIntBig(257) : null;
  return { $$type: "BasechainAddress" as const, hash: _hash };
}

export function loadTupleBasechainAddress(source: TupleReader) {
  const _hash = source.readBigNumberOpt();
  return { $$type: "BasechainAddress" as const, hash: _hash };
}

export function loadGetterTupleBasechainAddress(source: TupleReader) {
  const _hash = source.readBigNumberOpt();
  return { $$type: "BasechainAddress" as const, hash: _hash };
}

export function storeTupleBasechainAddress(source: BasechainAddress) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.hash);
  return builder.build();
}

export function dictValueParserBasechainAddress(): DictionaryValue<BasechainAddress> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeBasechainAddress(src)).endCell());
    },
    parse: (src) => {
      return loadBasechainAddress(src.loadRef().beginParse());
    },
  };
}

export type Deploy = {
  $$type: "Deploy";
  queryId: bigint;
};

export function storeDeploy(src: Deploy) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(2490013878, 32);
    b_0.storeUint(src.queryId, 64);
  };
}

export function loadDeploy(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 2490013878) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  return { $$type: "Deploy" as const, queryId: _queryId };
}

export function loadTupleDeploy(source: TupleReader) {
  const _queryId = source.readBigNumber();
  return { $$type: "Deploy" as const, queryId: _queryId };
}

export function loadGetterTupleDeploy(source: TupleReader) {
  const _queryId = source.readBigNumber();
  return { $$type: "Deploy" as const, queryId: _queryId };
}

export function storeTupleDeploy(source: Deploy) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  return builder.build();
}

export function dictValueParserDeploy(): DictionaryValue<Deploy> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDeploy(src)).endCell());
    },
    parse: (src) => {
      return loadDeploy(src.loadRef().beginParse());
    },
  };
}

export type DeployOk = {
  $$type: "DeployOk";
  queryId: bigint;
};

export function storeDeployOk(src: DeployOk) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(2952335191, 32);
    b_0.storeUint(src.queryId, 64);
  };
}

export function loadDeployOk(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 2952335191) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  return { $$type: "DeployOk" as const, queryId: _queryId };
}

export function loadTupleDeployOk(source: TupleReader) {
  const _queryId = source.readBigNumber();
  return { $$type: "DeployOk" as const, queryId: _queryId };
}

export function loadGetterTupleDeployOk(source: TupleReader) {
  const _queryId = source.readBigNumber();
  return { $$type: "DeployOk" as const, queryId: _queryId };
}

export function storeTupleDeployOk(source: DeployOk) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  return builder.build();
}

export function dictValueParserDeployOk(): DictionaryValue<DeployOk> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDeployOk(src)).endCell());
    },
    parse: (src) => {
      return loadDeployOk(src.loadRef().beginParse());
    },
  };
}

export type FactoryDeploy = {
  $$type: "FactoryDeploy";
  queryId: bigint;
  cashback: Address;
};

export function storeFactoryDeploy(src: FactoryDeploy) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(1829761339, 32);
    b_0.storeUint(src.queryId, 64);
    b_0.storeAddress(src.cashback);
  };
}

export function loadFactoryDeploy(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 1829761339) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  const _cashback = sc_0.loadAddress();
  return {
    $$type: "FactoryDeploy" as const,
    queryId: _queryId,
    cashback: _cashback,
  };
}

export function loadTupleFactoryDeploy(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _cashback = source.readAddress();
  return {
    $$type: "FactoryDeploy" as const,
    queryId: _queryId,
    cashback: _cashback,
  };
}

export function loadGetterTupleFactoryDeploy(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _cashback = source.readAddress();
  return {
    $$type: "FactoryDeploy" as const,
    queryId: _queryId,
    cashback: _cashback,
  };
}

export function storeTupleFactoryDeploy(source: FactoryDeploy) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  builder.writeAddress(source.cashback);
  return builder.build();
}

export function dictValueParserFactoryDeploy(): DictionaryValue<FactoryDeploy> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeFactoryDeploy(src)).endCell());
    },
    parse: (src) => {
      return loadFactoryDeploy(src.loadRef().beginParse());
    },
  };
}

export type DnaEntry = {
  $$type: "DnaEntry";
  id: bigint;
  owner: Address;
  creator: Address;
  dnaData: string;
  parentDnaIds: Dictionary<bigint, boolean>;
  primaryParentDnaId: bigint | null;
  contextOverrideHash: bigint | null;
  effectiveContextHash: bigint;
  price: bigint;
  isForSale: boolean;
  purchaseCount: bigint;
  mintedAt: bigint;
};

export function storeDnaEntry(src: DnaEntry) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(src.id, 64);
    b_0.storeAddress(src.owner);
    b_0.storeAddress(src.creator);
    b_0.storeStringRefTail(src.dnaData);
    b_0.storeDict(
      src.parentDnaIds,
      Dictionary.Keys.BigInt(257),
      Dictionary.Values.Bool()
    );
    if (
      src.primaryParentDnaId !== null &&
      src.primaryParentDnaId !== undefined
    ) {
      b_0.storeBit(true).storeUint(src.primaryParentDnaId, 64);
    } else {
      b_0.storeBit(false);
    }
    if (
      src.contextOverrideHash !== null &&
      src.contextOverrideHash !== undefined
    ) {
      b_0.storeBit(true).storeUint(src.contextOverrideHash, 256);
    } else {
      b_0.storeBit(false);
    }
    const b_1 = new Builder();
    b_1.storeUint(src.effectiveContextHash, 256);
    b_1.storeCoins(src.price);
    b_1.storeBit(src.isForSale);
    b_1.storeUint(src.purchaseCount, 32);
    b_1.storeUint(src.mintedAt, 32);
    b_0.storeRef(b_1.endCell());
  };
}

export function loadDnaEntry(slice: Slice) {
  const sc_0 = slice;
  const _id = sc_0.loadUintBig(64);
  const _owner = sc_0.loadAddress();
  const _creator = sc_0.loadAddress();
  const _dnaData = sc_0.loadStringRefTail();
  const _parentDnaIds = Dictionary.load(
    Dictionary.Keys.BigInt(257),
    Dictionary.Values.Bool(),
    sc_0
  );
  const _primaryParentDnaId = sc_0.loadBit() ? sc_0.loadUintBig(64) : null;
  const _contextOverrideHash = sc_0.loadBit() ? sc_0.loadUintBig(256) : null;
  const sc_1 = sc_0.loadRef().beginParse();
  const _effectiveContextHash = sc_1.loadUintBig(256);
  const _price = sc_1.loadCoins();
  const _isForSale = sc_1.loadBit();
  const _purchaseCount = sc_1.loadUintBig(32);
  const _mintedAt = sc_1.loadUintBig(32);
  return {
    $$type: "DnaEntry" as const,
    id: _id,
    owner: _owner,
    creator: _creator,
    dnaData: _dnaData,
    parentDnaIds: _parentDnaIds,
    primaryParentDnaId: _primaryParentDnaId,
    contextOverrideHash: _contextOverrideHash,
    effectiveContextHash: _effectiveContextHash,
    price: _price,
    isForSale: _isForSale,
    purchaseCount: _purchaseCount,
    mintedAt: _mintedAt,
  };
}

export function loadTupleDnaEntry(source: TupleReader) {
  const _id = source.readBigNumber();
  const _owner = source.readAddress();
  const _creator = source.readAddress();
  const _dnaData = source.readString();
  const _parentDnaIds = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    Dictionary.Values.Bool(),
    source.readCellOpt()
  );
  const _primaryParentDnaId = source.readBigNumberOpt();
  const _contextOverrideHash = source.readBigNumberOpt();
  const _effectiveContextHash = source.readBigNumber();
  const _price = source.readBigNumber();
  const _isForSale = source.readBoolean();
  const _purchaseCount = source.readBigNumber();
  const _mintedAt = source.readBigNumber();
  return {
    $$type: "DnaEntry" as const,
    id: _id,
    owner: _owner,
    creator: _creator,
    dnaData: _dnaData,
    parentDnaIds: _parentDnaIds,
    primaryParentDnaId: _primaryParentDnaId,
    contextOverrideHash: _contextOverrideHash,
    effectiveContextHash: _effectiveContextHash,
    price: _price,
    isForSale: _isForSale,
    purchaseCount: _purchaseCount,
    mintedAt: _mintedAt,
  };
}

export function loadGetterTupleDnaEntry(source: TupleReader) {
  const _id = source.readBigNumber();
  const _owner = source.readAddress();
  const _creator = source.readAddress();
  const _dnaData = source.readString();
  const _parentDnaIds = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    Dictionary.Values.Bool(),
    source.readCellOpt()
  );
  const _primaryParentDnaId = source.readBigNumberOpt();
  const _contextOverrideHash = source.readBigNumberOpt();
  const _effectiveContextHash = source.readBigNumber();
  const _price = source.readBigNumber();
  const _isForSale = source.readBoolean();
  const _purchaseCount = source.readBigNumber();
  const _mintedAt = source.readBigNumber();
  return {
    $$type: "DnaEntry" as const,
    id: _id,
    owner: _owner,
    creator: _creator,
    dnaData: _dnaData,
    parentDnaIds: _parentDnaIds,
    primaryParentDnaId: _primaryParentDnaId,
    contextOverrideHash: _contextOverrideHash,
    effectiveContextHash: _effectiveContextHash,
    price: _price,
    isForSale: _isForSale,
    purchaseCount: _purchaseCount,
    mintedAt: _mintedAt,
  };
}

export function storeTupleDnaEntry(source: DnaEntry) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.id);
  builder.writeAddress(source.owner);
  builder.writeAddress(source.creator);
  builder.writeString(source.dnaData);
  builder.writeCell(
    source.parentDnaIds.size > 0
      ? beginCell()
          .storeDictDirect(
            source.parentDnaIds,
            Dictionary.Keys.BigInt(257),
            Dictionary.Values.Bool()
          )
          .endCell()
      : null
  );
  builder.writeNumber(source.primaryParentDnaId);
  builder.writeNumber(source.contextOverrideHash);
  builder.writeNumber(source.effectiveContextHash);
  builder.writeNumber(source.price);
  builder.writeBoolean(source.isForSale);
  builder.writeNumber(source.purchaseCount);
  builder.writeNumber(source.mintedAt);
  return builder.build();
}

export function dictValueParserDnaEntry(): DictionaryValue<DnaEntry> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDnaEntry(src)).endCell());
    },
    parse: (src) => {
      return loadDnaEntry(src.loadRef().beginParse());
    },
  };
}

export type ContextEntry = {
  $$type: "ContextEntry";
  hash: bigint;
  firstMinter: Address;
  referenceCount: bigint;
  firstMintedAt: bigint;
};

export function storeContextEntry(src: ContextEntry) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(src.hash, 256);
    b_0.storeAddress(src.firstMinter);
    b_0.storeUint(src.referenceCount, 32);
    b_0.storeUint(src.firstMintedAt, 32);
  };
}

export function loadContextEntry(slice: Slice) {
  const sc_0 = slice;
  const _hash = sc_0.loadUintBig(256);
  const _firstMinter = sc_0.loadAddress();
  const _referenceCount = sc_0.loadUintBig(32);
  const _firstMintedAt = sc_0.loadUintBig(32);
  return {
    $$type: "ContextEntry" as const,
    hash: _hash,
    firstMinter: _firstMinter,
    referenceCount: _referenceCount,
    firstMintedAt: _firstMintedAt,
  };
}

export function loadTupleContextEntry(source: TupleReader) {
  const _hash = source.readBigNumber();
  const _firstMinter = source.readAddress();
  const _referenceCount = source.readBigNumber();
  const _firstMintedAt = source.readBigNumber();
  return {
    $$type: "ContextEntry" as const,
    hash: _hash,
    firstMinter: _firstMinter,
    referenceCount: _referenceCount,
    firstMintedAt: _firstMintedAt,
  };
}

export function loadGetterTupleContextEntry(source: TupleReader) {
  const _hash = source.readBigNumber();
  const _firstMinter = source.readAddress();
  const _referenceCount = source.readBigNumber();
  const _firstMintedAt = source.readBigNumber();
  return {
    $$type: "ContextEntry" as const,
    hash: _hash,
    firstMinter: _firstMinter,
    referenceCount: _referenceCount,
    firstMintedAt: _firstMintedAt,
  };
}

export function storeTupleContextEntry(source: ContextEntry) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.hash);
  builder.writeAddress(source.firstMinter);
  builder.writeNumber(source.referenceCount);
  builder.writeNumber(source.firstMintedAt);
  return builder.build();
}

export function dictValueParserContextEntry(): DictionaryValue<ContextEntry> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeContextEntry(src)).endCell());
    },
    parse: (src) => {
      return loadContextEntry(src.loadRef().beginParse());
    },
  };
}

export type DeployDna = {
  $$type: "DeployDna";
  queryId: bigint;
  dnaData: string;
  parentDnaIds: Dictionary<bigint, boolean>;
  primaryParentDnaId: bigint | null;
  contextOverrideHash: bigint | null;
};

export function storeDeployDna(src: DeployDna) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(2841181480, 32);
    b_0.storeUint(src.queryId, 64);
    b_0.storeStringRefTail(src.dnaData);
    b_0.storeDict(
      src.parentDnaIds,
      Dictionary.Keys.BigInt(257),
      Dictionary.Values.Bool()
    );
    if (
      src.primaryParentDnaId !== null &&
      src.primaryParentDnaId !== undefined
    ) {
      b_0.storeBit(true).storeUint(src.primaryParentDnaId, 64);
    } else {
      b_0.storeBit(false);
    }
    if (
      src.contextOverrideHash !== null &&
      src.contextOverrideHash !== undefined
    ) {
      b_0.storeBit(true).storeUint(src.contextOverrideHash, 256);
    } else {
      b_0.storeBit(false);
    }
  };
}

export function loadDeployDna(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 2841181480) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  const _dnaData = sc_0.loadStringRefTail();
  const _parentDnaIds = Dictionary.load(
    Dictionary.Keys.BigInt(257),
    Dictionary.Values.Bool(),
    sc_0
  );
  const _primaryParentDnaId = sc_0.loadBit() ? sc_0.loadUintBig(64) : null;
  const _contextOverrideHash = sc_0.loadBit() ? sc_0.loadUintBig(256) : null;
  return {
    $$type: "DeployDna" as const,
    queryId: _queryId,
    dnaData: _dnaData,
    parentDnaIds: _parentDnaIds,
    primaryParentDnaId: _primaryParentDnaId,
    contextOverrideHash: _contextOverrideHash,
  };
}

export function loadTupleDeployDna(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaData = source.readString();
  const _parentDnaIds = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    Dictionary.Values.Bool(),
    source.readCellOpt()
  );
  const _primaryParentDnaId = source.readBigNumberOpt();
  const _contextOverrideHash = source.readBigNumberOpt();
  return {
    $$type: "DeployDna" as const,
    queryId: _queryId,
    dnaData: _dnaData,
    parentDnaIds: _parentDnaIds,
    primaryParentDnaId: _primaryParentDnaId,
    contextOverrideHash: _contextOverrideHash,
  };
}

export function loadGetterTupleDeployDna(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaData = source.readString();
  const _parentDnaIds = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    Dictionary.Values.Bool(),
    source.readCellOpt()
  );
  const _primaryParentDnaId = source.readBigNumberOpt();
  const _contextOverrideHash = source.readBigNumberOpt();
  return {
    $$type: "DeployDna" as const,
    queryId: _queryId,
    dnaData: _dnaData,
    parentDnaIds: _parentDnaIds,
    primaryParentDnaId: _primaryParentDnaId,
    contextOverrideHash: _contextOverrideHash,
  };
}

export function storeTupleDeployDna(source: DeployDna) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  builder.writeString(source.dnaData);
  builder.writeCell(
    source.parentDnaIds.size > 0
      ? beginCell()
          .storeDictDirect(
            source.parentDnaIds,
            Dictionary.Keys.BigInt(257),
            Dictionary.Values.Bool()
          )
          .endCell()
      : null
  );
  builder.writeNumber(source.primaryParentDnaId);
  builder.writeNumber(source.contextOverrideHash);
  return builder.build();
}

export function dictValueParserDeployDna(): DictionaryValue<DeployDna> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDeployDna(src)).endCell());
    },
    parse: (src) => {
      return loadDeployDna(src.loadRef().beginParse());
    },
  };
}

export type BuyDna = {
  $$type: "BuyDna";
  queryId: bigint;
  dnaId: bigint;
};

export function storeBuyDna(src: BuyDna) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(4294811119, 32);
    b_0.storeUint(src.queryId, 64);
    b_0.storeUint(src.dnaId, 64);
  };
}

export function loadBuyDna(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 4294811119) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  const _dnaId = sc_0.loadUintBig(64);
  return { $$type: "BuyDna" as const, queryId: _queryId, dnaId: _dnaId };
}

export function loadTupleBuyDna(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaId = source.readBigNumber();
  return { $$type: "BuyDna" as const, queryId: _queryId, dnaId: _dnaId };
}

export function loadGetterTupleBuyDna(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaId = source.readBigNumber();
  return { $$type: "BuyDna" as const, queryId: _queryId, dnaId: _dnaId };
}

export function storeTupleBuyDna(source: BuyDna) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  builder.writeNumber(source.dnaId);
  return builder.build();
}

export function dictValueParserBuyDna(): DictionaryValue<BuyDna> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeBuyDna(src)).endCell());
    },
    parse: (src) => {
      return loadBuyDna(src.loadRef().beginParse());
    },
  };
}

export type SetDnaPrice = {
  $$type: "SetDnaPrice";
  queryId: bigint;
  dnaId: bigint;
  newPrice: bigint;
};

export function storeSetDnaPrice(src: SetDnaPrice) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(1310686352, 32);
    b_0.storeUint(src.queryId, 64);
    b_0.storeUint(src.dnaId, 64);
    b_0.storeCoins(src.newPrice);
  };
}

export function loadSetDnaPrice(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 1310686352) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  const _dnaId = sc_0.loadUintBig(64);
  const _newPrice = sc_0.loadCoins();
  return {
    $$type: "SetDnaPrice" as const,
    queryId: _queryId,
    dnaId: _dnaId,
    newPrice: _newPrice,
  };
}

export function loadTupleSetDnaPrice(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaId = source.readBigNumber();
  const _newPrice = source.readBigNumber();
  return {
    $$type: "SetDnaPrice" as const,
    queryId: _queryId,
    dnaId: _dnaId,
    newPrice: _newPrice,
  };
}

export function loadGetterTupleSetDnaPrice(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaId = source.readBigNumber();
  const _newPrice = source.readBigNumber();
  return {
    $$type: "SetDnaPrice" as const,
    queryId: _queryId,
    dnaId: _dnaId,
    newPrice: _newPrice,
  };
}

export function storeTupleSetDnaPrice(source: SetDnaPrice) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  builder.writeNumber(source.dnaId);
  builder.writeNumber(source.newPrice);
  return builder.build();
}

export function dictValueParserSetDnaPrice(): DictionaryValue<SetDnaPrice> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeSetDnaPrice(src)).endCell());
    },
    parse: (src) => {
      return loadSetDnaPrice(src.loadRef().beginParse());
    },
  };
}

export type ToggleDnaSale = {
  $$type: "ToggleDnaSale";
  queryId: bigint;
  dnaId: bigint;
  onSale: boolean;
};

export function storeToggleDnaSale(src: ToggleDnaSale) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(3703763084, 32);
    b_0.storeUint(src.queryId, 64);
    b_0.storeUint(src.dnaId, 64);
    b_0.storeBit(src.onSale);
  };
}

export function loadToggleDnaSale(slice: Slice) {
  const sc_0 = slice;
  if (sc_0.loadUint(32) !== 3703763084) {
    throw Error("Invalid prefix");
  }
  const _queryId = sc_0.loadUintBig(64);
  const _dnaId = sc_0.loadUintBig(64);
  const _onSale = sc_0.loadBit();
  return {
    $$type: "ToggleDnaSale" as const,
    queryId: _queryId,
    dnaId: _dnaId,
    onSale: _onSale,
  };
}

export function loadTupleToggleDnaSale(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaId = source.readBigNumber();
  const _onSale = source.readBoolean();
  return {
    $$type: "ToggleDnaSale" as const,
    queryId: _queryId,
    dnaId: _dnaId,
    onSale: _onSale,
  };
}

export function loadGetterTupleToggleDnaSale(source: TupleReader) {
  const _queryId = source.readBigNumber();
  const _dnaId = source.readBigNumber();
  const _onSale = source.readBoolean();
  return {
    $$type: "ToggleDnaSale" as const,
    queryId: _queryId,
    dnaId: _dnaId,
    onSale: _onSale,
  };
}

export function storeTupleToggleDnaSale(source: ToggleDnaSale) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.queryId);
  builder.writeNumber(source.dnaId);
  builder.writeBoolean(source.onSale);
  return builder.build();
}

export function dictValueParserToggleDnaSale(): DictionaryValue<ToggleDnaSale> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeToggleDnaSale(src)).endCell());
    },
    parse: (src) => {
      return loadToggleDnaSale(src.loadRef().beginParse());
    },
  };
}

export type ProtocolConfig = {
  $$type: "ProtocolConfig";
  treasury: Address;
  feeBps: bigint;
  version: bigint;
};

export function storeProtocolConfig(src: ProtocolConfig) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeAddress(src.treasury);
    b_0.storeUint(src.feeBps, 16);
    b_0.storeUint(src.version, 16);
  };
}

export function loadProtocolConfig(slice: Slice) {
  const sc_0 = slice;
  const _treasury = sc_0.loadAddress();
  const _feeBps = sc_0.loadUintBig(16);
  const _version = sc_0.loadUintBig(16);
  return {
    $$type: "ProtocolConfig" as const,
    treasury: _treasury,
    feeBps: _feeBps,
    version: _version,
  };
}

export function loadTupleProtocolConfig(source: TupleReader) {
  const _treasury = source.readAddress();
  const _feeBps = source.readBigNumber();
  const _version = source.readBigNumber();
  return {
    $$type: "ProtocolConfig" as const,
    treasury: _treasury,
    feeBps: _feeBps,
    version: _version,
  };
}

export function loadGetterTupleProtocolConfig(source: TupleReader) {
  const _treasury = source.readAddress();
  const _feeBps = source.readBigNumber();
  const _version = source.readBigNumber();
  return {
    $$type: "ProtocolConfig" as const,
    treasury: _treasury,
    feeBps: _feeBps,
    version: _version,
  };
}

export function storeTupleProtocolConfig(source: ProtocolConfig) {
  const builder = new TupleBuilder();
  builder.writeAddress(source.treasury);
  builder.writeNumber(source.feeBps);
  builder.writeNumber(source.version);
  return builder.build();
}

export function dictValueParserProtocolConfig(): DictionaryValue<ProtocolConfig> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeProtocolConfig(src)).endCell());
    },
    parse: (src) => {
      return loadProtocolConfig(src.loadRef().beginParse());
    },
  };
}

export type DnaStore$Data = {
  $$type: "DnaStore$Data";
  id: bigint;
  treasury: Address;
  nextDnaId: bigint;
  dnas: Dictionary<bigint, DnaEntry>;
  contexts: Dictionary<bigint, ContextEntry>;
};

export function storeDnaStore$Data(src: DnaStore$Data) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeUint(src.id, 32);
    b_0.storeAddress(src.treasury);
    b_0.storeUint(src.nextDnaId, 64);
    b_0.storeDict(
      src.dnas,
      Dictionary.Keys.BigInt(257),
      dictValueParserDnaEntry()
    );
    b_0.storeDict(
      src.contexts,
      Dictionary.Keys.BigInt(257),
      dictValueParserContextEntry()
    );
  };
}

export function loadDnaStore$Data(slice: Slice) {
  const sc_0 = slice;
  const _id = sc_0.loadUintBig(32);
  const _treasury = sc_0.loadAddress();
  const _nextDnaId = sc_0.loadUintBig(64);
  const _dnas = Dictionary.load(
    Dictionary.Keys.BigInt(257),
    dictValueParserDnaEntry(),
    sc_0
  );
  const _contexts = Dictionary.load(
    Dictionary.Keys.BigInt(257),
    dictValueParserContextEntry(),
    sc_0
  );
  return {
    $$type: "DnaStore$Data" as const,
    id: _id,
    treasury: _treasury,
    nextDnaId: _nextDnaId,
    dnas: _dnas,
    contexts: _contexts,
  };
}

export function loadTupleDnaStore$Data(source: TupleReader) {
  const _id = source.readBigNumber();
  const _treasury = source.readAddress();
  const _nextDnaId = source.readBigNumber();
  const _dnas = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    dictValueParserDnaEntry(),
    source.readCellOpt()
  );
  const _contexts = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    dictValueParserContextEntry(),
    source.readCellOpt()
  );
  return {
    $$type: "DnaStore$Data" as const,
    id: _id,
    treasury: _treasury,
    nextDnaId: _nextDnaId,
    dnas: _dnas,
    contexts: _contexts,
  };
}

export function loadGetterTupleDnaStore$Data(source: TupleReader) {
  const _id = source.readBigNumber();
  const _treasury = source.readAddress();
  const _nextDnaId = source.readBigNumber();
  const _dnas = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    dictValueParserDnaEntry(),
    source.readCellOpt()
  );
  const _contexts = Dictionary.loadDirect(
    Dictionary.Keys.BigInt(257),
    dictValueParserContextEntry(),
    source.readCellOpt()
  );
  return {
    $$type: "DnaStore$Data" as const,
    id: _id,
    treasury: _treasury,
    nextDnaId: _nextDnaId,
    dnas: _dnas,
    contexts: _contexts,
  };
}

export function storeTupleDnaStore$Data(source: DnaStore$Data) {
  const builder = new TupleBuilder();
  builder.writeNumber(source.id);
  builder.writeAddress(source.treasury);
  builder.writeNumber(source.nextDnaId);
  builder.writeCell(
    source.dnas.size > 0
      ? beginCell()
          .storeDictDirect(
            source.dnas,
            Dictionary.Keys.BigInt(257),
            dictValueParserDnaEntry()
          )
          .endCell()
      : null
  );
  builder.writeCell(
    source.contexts.size > 0
      ? beginCell()
          .storeDictDirect(
            source.contexts,
            Dictionary.Keys.BigInt(257),
            dictValueParserContextEntry()
          )
          .endCell()
      : null
  );
  return builder.build();
}

export function dictValueParserDnaStore$Data(): DictionaryValue<DnaStore$Data> {
  return {
    serialize: (src, builder) => {
      builder.storeRef(beginCell().store(storeDnaStore$Data(src)).endCell());
    },
    parse: (src) => {
      return loadDnaStore$Data(src.loadRef().beginParse());
    },
  };
}

type DnaStore_init_args = {
  $$type: "DnaStore_init_args";
  id: bigint;
  treasury: Address;
};

function initDnaStore_init_args(src: DnaStore_init_args) {
  return (builder: Builder) => {
    const b_0 = builder;
    b_0.storeInt(src.id, 257);
    b_0.storeAddress(src.treasury);
  };
}

async function DnaStore_init(id: bigint, treasury: Address) {
  const __code = Cell.fromHex(
    "b5ee9c72410220010007de00022cff008e88f4a413f4bcf2c80bed53208e8130e1ed43d9010f020271020a02012003050157ba0baed44d0d200019ed31ffa40d33ff404f40455406c159e810101d700fa405902d101706d6de2db3c6c53804000a238101f47302016206080157af9676a268690000cf698ffd20699ffa027a022aa0360acf408080eb807d202c816880b836b6f16d9e3628c007000222015bacb176a268690000cf698ffd20699ffa027a022aa0360acf408080eb807d202c816880b836b6f12a826d9e362e40090158810101230259f40d6fa192306ddf206e92306d8e87d0db3c6c1c6f0ce28161d8216eb3f2f4206ef2d0806f2c1d020378a00b0d015aa857ed44d0d200019ed31ffa40d33ff404f40455406c159e810101d700fa405902d101706d6de25504db3c6c540c0068810101220259f40d6fa192306ddf206e92306d9fd0d3fffa40d31fd31f55306c146f04e28200cf3a216eb3f2f4206ef2d0806f240156aa0ced44d0d200019ed31ffa40d33ff404f40455406c159e810101d700fa405902d101706d6de2db3c6c510e00022104dc01d072d721d200d200fa4021103450666f04f86102f862ed44d0d200019ed31ffa40d33ff404f40455406c159e810101d700fa405902d101706d6de206925f06e004d70d1ff2e082218210a958fd28bae302218210fffd9defbae3022182104e1f7c90bae302218210dcc2f08cba1016191b03f831d33f31d401d001f404d2000192d33f926d01e2d2000193d3ff3092306de2820afaf08072fb02706d248101017159f4846fa520965023d7003058966c216d326d01e2908ae85b218e118200b786246eb3f2f4814458216eb3f2f48e108148a6246ef2f482008a4a236eb3f2f4e201c20192216e9170e2e300216eb311121301e28ed202a48200c4a421c103f2f42a8101012459f40d6fa192306ddf206e92306d8e87d0db3c6c1c6f0ce28200ba54216eb3f2f4206ef2d0806f2c104b5f0b256eb39925206ef2d0805240ba9170e291329130e202de8101012602714133f4786fa520965023d7003058966c216d326d01e21d01e6238101017159f4846fa520965023d7003058966c216d326d01e2908ed48eb5298101012259f40d6fa192306ddf206e92306d8e87d0db3c6c1c6f0ce2206ef2d0806f2c104b5f0b81494223206ef2d08012baf2f4de8101012502714133f4786fa520965023d7003058966c216d326d01e2e85b1d02fc973020206ef2d08095206ef2d080e225a42a8101012359f40d6fa192306ddf206e92306d9fd0d3fffa40d31fd31f55306c146f04e2206e8e2f206ef2d0806f2401a410238101014414c855305034cbffcecb1fcb1fc923103d01206e953059f45a30944133f415e2e30d810101f842f842707021f8232d0b106a1059108d1415005630810101f84271f823255520c855305034cbffcecb1fcb1fc923103d01206e953059f45a30944133f415e20188107c5550c855b0db3cc910364160206e953059f45a30944133f415e2f842c8cf8508ce70cf0b6ec98042fb004403c87f01ca0055405045cb1f12cecb3ff400f400c9ed541e02fc31d33f31d33f30248101012259f40d6fa192306ddf206e92306d8e87d0db3c6c1c6f0ce28161d8216eb3f2f4206ef2d0806f2c820095145003f2f481208923c200f2f482009721f84252b0c705b3f2f48200f186f8416f24135f03248209c9c380a0bef2f4228101f4a8812710a9045330a1f8427004a410ae19108c107b1d1702fc106e15104c103b102e8101014d1dc855b0db3cc9103915206e953059f45a30944133f415e2820afaf08072fb0250667170136d6d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb0052207170136d6d50436d03c8cf8580ca00cf8440ce011e18009afa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00f842c8cf8508ce70cf0b6ec98042fb004034c87f01ca0055405045cb1f12cecb3ff400f400c9ed5403fe31d33f31d33ffa0030258101012359f40d6fa192306ddf206e92306d8e87d0db3c6c1c6f0ce28161d8216eb3f2f4206ef2d0806f2c338152fbf84252b0c705f2f4820082772cc2fff2f42b927032df8101010c03c855b0db3cc9103612206e953059f45a30944133f415e2820afaf08072fb02f842c8cf8508ce70cf0b6ec91d1e1a003a8042fb00440302c87f01ca0055405045cb1f12cecb3ff400f400c9ed5401c0e302018210946a98b6ba8e4ed33f30c8018210aff90f5758cb1fcb3fc910354430f84270705003804201503304c8cf8580ca00cf8440ce01fa02806acf40f400c901fb00c87f01ca0055405045cb1f12cecb3ff400f400c9ed54e05f06f2c0821c03fe31d33f31d33fd20030258101012359f40d6fa192306ddf206e92306d8e87d0db3c6c1c6f0ce28161d8216eb3f2f4206ef2d0806f2c328165c4f84252b0c705f2f42b998200f8f323c200f2f4de8101014c1cc855b0db3cc9103612206e953059f45a30944133f415e2820afaf08072fb02f842c8cf8508ce70cf0b6ec980421d1e1f0078d33ffa40fa40d401d001f404d2000192d33f926d01e2d2000192d3ff926d01e2d401d0d3fffa00d200d31fd31f30105c105b105a1059105810571056008250bccb3f19ce17ce05c8ce15cd13f400216eb3967f01ca00cb3f947032ca00e2216eb3967f01ca00cbff947032ca00e201c8cbff58fa0212ca0012cb1f12cb1fcd0036fb00440302c87f01ca0055405045cb1f12cecb3ff400f400c9ed54ba0a9b50"
  );
  const builder = beginCell();
  builder.storeUint(0, 1);
  initDnaStore_init_args({ $$type: "DnaStore_init_args", id, treasury })(
    builder
  );
  const __data = builder.endCell();
  return { code: __code, data: __data };
}

export const DnaStore_errors = {
  2: { message: "Stack underflow" },
  3: { message: "Stack overflow" },
  4: { message: "Integer overflow" },
  5: { message: "Integer out of expected range" },
  6: { message: "Invalid opcode" },
  7: { message: "Type check error" },
  8: { message: "Cell overflow" },
  9: { message: "Cell underflow" },
  10: { message: "Dictionary error" },
  11: { message: "'Unknown' error" },
  12: { message: "Fatal error" },
  13: { message: "Out of gas error" },
  14: { message: "Virtualization error" },
  32: { message: "Action list is invalid" },
  33: { message: "Action list is too long" },
  34: { message: "Action is invalid or not supported" },
  35: { message: "Invalid source address in outbound message" },
  36: { message: "Invalid destination address in outbound message" },
  37: { message: "Not enough Toncoin" },
  38: { message: "Not enough extra currencies" },
  39: { message: "Outbound message does not fit into a cell after rewriting" },
  40: { message: "Cannot process a message" },
  41: { message: "Library reference is null" },
  42: { message: "Library change action error" },
  43: {
    message:
      "Exceeded maximum number of cells in the library or the maximum depth of the Merkle tree",
  },
  50: { message: "Account state size exceeded limits" },
  128: { message: "Null reference exception" },
  129: { message: "Invalid serialization prefix" },
  130: { message: "Invalid incoming message" },
  131: { message: "Constraints error" },
  132: { message: "Access denied" },
  133: { message: "Contract stopped" },
  134: { message: "Invalid argument" },
  135: { message: "Code of a contract was not found" },
  136: { message: "Invalid standard address" },
  138: { message: "Not a basechain address" },
  8329: { message: "DNA price is invalid." },
  17496: { message: "Primary parent must be in the parent set." },
  18598: { message: "Root DNA cannot have a primary parent." },
  18754: { message: "Mixed parent contexts require an override." },
  21243: { message: "Only owner can set price." },
  25048: { message: "DNA not found." },
  26052: { message: "Only owner can toggle sale status." },
  33399: { message: "DNA price cannot be negative." },
  35402: { message: "Root DNA requires a chemical context." },
  38164: { message: "DNA not for sale." },
  38689: { message: "Cannot buy your own DNA." },
  46982: { message: "Descendant DNA requires a primary parent." },
  47700: { message: "Parent DNA not found." },
  50340: { message: "DNA supports at most two parents." },
  53050: { message: "Chemical context not found." },
  61830: { message: "Insufficient funds to buy DNA." },
  63731: { message: "Set a positive DNA price before listing." },
} as const;

export const DnaStore_errors_backward = {
  "Stack underflow": 2,
  "Stack overflow": 3,
  "Integer overflow": 4,
  "Integer out of expected range": 5,
  "Invalid opcode": 6,
  "Type check error": 7,
  "Cell overflow": 8,
  "Cell underflow": 9,
  "Dictionary error": 10,
  "'Unknown' error": 11,
  "Fatal error": 12,
  "Out of gas error": 13,
  "Virtualization error": 14,
  "Action list is invalid": 32,
  "Action list is too long": 33,
  "Action is invalid or not supported": 34,
  "Invalid source address in outbound message": 35,
  "Invalid destination address in outbound message": 36,
  "Not enough Toncoin": 37,
  "Not enough extra currencies": 38,
  "Outbound message does not fit into a cell after rewriting": 39,
  "Cannot process a message": 40,
  "Library reference is null": 41,
  "Library change action error": 42,
  "Exceeded maximum number of cells in the library or the maximum depth of the Merkle tree": 43,
  "Account state size exceeded limits": 50,
  "Null reference exception": 128,
  "Invalid serialization prefix": 129,
  "Invalid incoming message": 130,
  "Constraints error": 131,
  "Access denied": 132,
  "Contract stopped": 133,
  "Invalid argument": 134,
  "Code of a contract was not found": 135,
  "Invalid standard address": 136,
  "Not a basechain address": 138,
  "DNA price is invalid.": 8329,
  "Primary parent must be in the parent set.": 17496,
  "Root DNA cannot have a primary parent.": 18598,
  "Mixed parent contexts require an override.": 18754,
  "Only owner can set price.": 21243,
  "DNA not found.": 25048,
  "Only owner can toggle sale status.": 26052,
  "DNA price cannot be negative.": 33399,
  "Root DNA requires a chemical context.": 35402,
  "DNA not for sale.": 38164,
  "Cannot buy your own DNA.": 38689,
  "Descendant DNA requires a primary parent.": 46982,
  "Parent DNA not found.": 47700,
  "DNA supports at most two parents.": 50340,
  "Chemical context not found.": 53050,
  "Insufficient funds to buy DNA.": 61830,
  "Set a positive DNA price before listing.": 63731,
} as const;

const DnaStore_types: ABIType[] = [
  {
    name: "DataSize",
    header: null,
    fields: [
      {
        name: "cells",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      {
        name: "bits",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      {
        name: "refs",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
    ],
  },
  {
    name: "SignedBundle",
    header: null,
    fields: [
      {
        name: "signature",
        type: {
          kind: "simple",
          type: "fixed-bytes",
          optional: false,
          format: 64,
        },
      },
      {
        name: "signedData",
        type: {
          kind: "simple",
          type: "slice",
          optional: false,
          format: "remainder",
        },
      },
    ],
  },
  {
    name: "StateInit",
    header: null,
    fields: [
      { name: "code", type: { kind: "simple", type: "cell", optional: false } },
      { name: "data", type: { kind: "simple", type: "cell", optional: false } },
    ],
  },
  {
    name: "Context",
    header: null,
    fields: [
      {
        name: "bounceable",
        type: { kind: "simple", type: "bool", optional: false },
      },
      {
        name: "sender",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "value",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      { name: "raw", type: { kind: "simple", type: "slice", optional: false } },
    ],
  },
  {
    name: "SendParameters",
    header: null,
    fields: [
      {
        name: "mode",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      { name: "body", type: { kind: "simple", type: "cell", optional: true } },
      { name: "code", type: { kind: "simple", type: "cell", optional: true } },
      { name: "data", type: { kind: "simple", type: "cell", optional: true } },
      {
        name: "value",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      {
        name: "to",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "bounce",
        type: { kind: "simple", type: "bool", optional: false },
      },
    ],
  },
  {
    name: "MessageParameters",
    header: null,
    fields: [
      {
        name: "mode",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      { name: "body", type: { kind: "simple", type: "cell", optional: true } },
      {
        name: "value",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      {
        name: "to",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "bounce",
        type: { kind: "simple", type: "bool", optional: false },
      },
    ],
  },
  {
    name: "DeployParameters",
    header: null,
    fields: [
      {
        name: "mode",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      { name: "body", type: { kind: "simple", type: "cell", optional: true } },
      {
        name: "value",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
      {
        name: "bounce",
        type: { kind: "simple", type: "bool", optional: false },
      },
      {
        name: "init",
        type: { kind: "simple", type: "StateInit", optional: false },
      },
    ],
  },
  {
    name: "StdAddress",
    header: null,
    fields: [
      {
        name: "workchain",
        type: { kind: "simple", type: "int", optional: false, format: 8 },
      },
      {
        name: "address",
        type: { kind: "simple", type: "uint", optional: false, format: 256 },
      },
    ],
  },
  {
    name: "VarAddress",
    header: null,
    fields: [
      {
        name: "workchain",
        type: { kind: "simple", type: "int", optional: false, format: 32 },
      },
      {
        name: "address",
        type: { kind: "simple", type: "slice", optional: false },
      },
    ],
  },
  {
    name: "BasechainAddress",
    header: null,
    fields: [
      {
        name: "hash",
        type: { kind: "simple", type: "int", optional: true, format: 257 },
      },
    ],
  },
  {
    name: "Deploy",
    header: 2490013878,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
    ],
  },
  {
    name: "DeployOk",
    header: 2952335191,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
    ],
  },
  {
    name: "FactoryDeploy",
    header: 1829761339,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "cashback",
        type: { kind: "simple", type: "address", optional: false },
      },
    ],
  },
  {
    name: "DnaEntry",
    header: null,
    fields: [
      {
        name: "id",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "owner",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "creator",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "dnaData",
        type: { kind: "simple", type: "string", optional: false },
      },
      {
        name: "parentDnaIds",
        type: { kind: "dict", key: "int", value: "bool" },
      },
      {
        name: "primaryParentDnaId",
        type: { kind: "simple", type: "uint", optional: true, format: 64 },
      },
      {
        name: "contextOverrideHash",
        type: { kind: "simple", type: "uint", optional: true, format: 256 },
      },
      {
        name: "effectiveContextHash",
        type: { kind: "simple", type: "uint", optional: false, format: 256 },
      },
      {
        name: "price",
        type: {
          kind: "simple",
          type: "uint",
          optional: false,
          format: "coins",
        },
      },
      {
        name: "isForSale",
        type: { kind: "simple", type: "bool", optional: false },
      },
      {
        name: "purchaseCount",
        type: { kind: "simple", type: "uint", optional: false, format: 32 },
      },
      {
        name: "mintedAt",
        type: { kind: "simple", type: "uint", optional: false, format: 32 },
      },
    ],
  },
  {
    name: "ContextEntry",
    header: null,
    fields: [
      {
        name: "hash",
        type: { kind: "simple", type: "uint", optional: false, format: 256 },
      },
      {
        name: "firstMinter",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "referenceCount",
        type: { kind: "simple", type: "uint", optional: false, format: 32 },
      },
      {
        name: "firstMintedAt",
        type: { kind: "simple", type: "uint", optional: false, format: 32 },
      },
    ],
  },
  {
    name: "DeployDna",
    header: 2841181480,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "dnaData",
        type: { kind: "simple", type: "string", optional: false },
      },
      {
        name: "parentDnaIds",
        type: { kind: "dict", key: "int", value: "bool" },
      },
      {
        name: "primaryParentDnaId",
        type: { kind: "simple", type: "uint", optional: true, format: 64 },
      },
      {
        name: "contextOverrideHash",
        type: { kind: "simple", type: "uint", optional: true, format: 256 },
      },
    ],
  },
  {
    name: "BuyDna",
    header: 4294811119,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "dnaId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
    ],
  },
  {
    name: "SetDnaPrice",
    header: 1310686352,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "dnaId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "newPrice",
        type: {
          kind: "simple",
          type: "uint",
          optional: false,
          format: "coins",
        },
      },
    ],
  },
  {
    name: "ToggleDnaSale",
    header: 3703763084,
    fields: [
      {
        name: "queryId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "dnaId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "onSale",
        type: { kind: "simple", type: "bool", optional: false },
      },
    ],
  },
  {
    name: "ProtocolConfig",
    header: null,
    fields: [
      {
        name: "treasury",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "feeBps",
        type: { kind: "simple", type: "uint", optional: false, format: 16 },
      },
      {
        name: "version",
        type: { kind: "simple", type: "uint", optional: false, format: 16 },
      },
    ],
  },
  {
    name: "DnaStore$Data",
    header: null,
    fields: [
      {
        name: "id",
        type: { kind: "simple", type: "uint", optional: false, format: 32 },
      },
      {
        name: "treasury",
        type: { kind: "simple", type: "address", optional: false },
      },
      {
        name: "nextDnaId",
        type: { kind: "simple", type: "uint", optional: false, format: 64 },
      },
      {
        name: "dnas",
        type: {
          kind: "dict",
          key: "int",
          value: "DnaEntry",
          valueFormat: "ref",
        },
      },
      {
        name: "contexts",
        type: {
          kind: "dict",
          key: "int",
          value: "ContextEntry",
          valueFormat: "ref",
        },
      },
    ],
  },
];

const DnaStore_opcodes = {
  Deploy: 2490013878,
  DeployOk: 2952335191,
  FactoryDeploy: 1829761339,
  DeployDna: 2841181480,
  BuyDna: 4294811119,
  SetDnaPrice: 1310686352,
  ToggleDnaSale: 3703763084,
};

const DnaStore_getters: ABIGetter[] = [
  {
    name: "getDnaById",
    methodId: 84322,
    arguments: [
      {
        name: "dnaId",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
    ],
    returnType: { kind: "simple", type: "DnaEntry", optional: false },
  },
  {
    name: "getAllDnas",
    methodId: 103948,
    arguments: [],
    returnType: {
      kind: "dict",
      key: "int",
      value: "DnaEntry",
      valueFormat: "ref",
    },
  },
  {
    name: "getNextDnaId",
    methodId: 83756,
    arguments: [],
    returnType: { kind: "simple", type: "int", optional: false, format: 257 },
  },
  {
    name: "getContextByHash",
    methodId: 102487,
    arguments: [
      {
        name: "hash",
        type: { kind: "simple", type: "int", optional: false, format: 257 },
      },
    ],
    returnType: { kind: "simple", type: "ContextEntry", optional: false },
  },
  {
    name: "getProtocolConfig",
    methodId: 73914,
    arguments: [],
    returnType: { kind: "simple", type: "ProtocolConfig", optional: false },
  },
];

export const DnaStore_getterMapping: { [key: string]: string } = {
  getDnaById: "getGetDnaById",
  getAllDnas: "getGetAllDnas",
  getNextDnaId: "getGetNextDnaId",
  getContextByHash: "getGetContextByHash",
  getProtocolConfig: "getGetProtocolConfig",
};

const DnaStore_receivers: ABIReceiver[] = [
  { receiver: "internal", message: { kind: "typed", type: "DeployDna" } },
  { receiver: "internal", message: { kind: "typed", type: "BuyDna" } },
  { receiver: "internal", message: { kind: "typed", type: "SetDnaPrice" } },
  { receiver: "internal", message: { kind: "typed", type: "ToggleDnaSale" } },
  { receiver: "internal", message: { kind: "typed", type: "Deploy" } },
];

export const PROTOCOL_FEE_BPS = 500n;
export const BPS_DENOMINATOR = 10000n;
export const MIN_STORAGE_RESERVE = 50000000n;
export const BUY_OPERATION_VALUE = 30000000n;

export class DnaStore implements Contract {
  public static readonly storageReserve = 0n;
  public static readonly errors = DnaStore_errors_backward;
  public static readonly opcodes = DnaStore_opcodes;

  static async init(id: bigint, treasury: Address) {
    return await DnaStore_init(id, treasury);
  }

  static async fromInit(id: bigint, treasury: Address) {
    const __gen_init = await DnaStore_init(id, treasury);
    const address = contractAddress(0, __gen_init);
    return new DnaStore(address, __gen_init);
  }

  static fromAddress(address: Address) {
    return new DnaStore(address);
  }

  readonly address: Address;
  readonly init?: { code: Cell; data: Cell };
  readonly abi: ContractABI = {
    types: DnaStore_types,
    getters: DnaStore_getters,
    receivers: DnaStore_receivers,
    errors: DnaStore_errors,
  };

  constructor(address: Address, init?: { code: Cell; data: Cell }) {
    this.address = address;
    this.init = init;
  }

  async send(
    provider: ContractProvider,
    via: Sender,
    args: { value: bigint; bounce?: boolean | null | undefined },
    message: DeployDna | BuyDna | SetDnaPrice | ToggleDnaSale | Deploy
  ) {
    let body: Cell | null = null;
    if (
      message &&
      typeof message === "object" &&
      !(message instanceof Slice) &&
      message.$$type === "DeployDna"
    ) {
      body = beginCell().store(storeDeployDna(message)).endCell();
    }
    if (
      message &&
      typeof message === "object" &&
      !(message instanceof Slice) &&
      message.$$type === "BuyDna"
    ) {
      body = beginCell().store(storeBuyDna(message)).endCell();
    }
    if (
      message &&
      typeof message === "object" &&
      !(message instanceof Slice) &&
      message.$$type === "SetDnaPrice"
    ) {
      body = beginCell().store(storeSetDnaPrice(message)).endCell();
    }
    if (
      message &&
      typeof message === "object" &&
      !(message instanceof Slice) &&
      message.$$type === "ToggleDnaSale"
    ) {
      body = beginCell().store(storeToggleDnaSale(message)).endCell();
    }
    if (
      message &&
      typeof message === "object" &&
      !(message instanceof Slice) &&
      message.$$type === "Deploy"
    ) {
      body = beginCell().store(storeDeploy(message)).endCell();
    }
    if (body === null) {
      throw new Error("Invalid message type");
    }

    await provider.internal(via, { ...args, body: body });
  }

  async getGetDnaById(provider: ContractProvider, dnaId: bigint) {
    const builder = new TupleBuilder();
    builder.writeNumber(dnaId);
    const source = (await provider.get("getDnaById", builder.build())).stack;
    const result = loadGetterTupleDnaEntry(source);
    return result;
  }

  async getGetAllDnas(provider: ContractProvider) {
    const builder = new TupleBuilder();
    const source = (await provider.get("getAllDnas", builder.build())).stack;
    const result = Dictionary.loadDirect(
      Dictionary.Keys.BigInt(257),
      dictValueParserDnaEntry(),
      source.readCellOpt()
    );
    return result;
  }

  async getGetNextDnaId(provider: ContractProvider) {
    const builder = new TupleBuilder();
    const source = (await provider.get("getNextDnaId", builder.build())).stack;
    const result = source.readBigNumber();
    return result;
  }

  async getGetContextByHash(provider: ContractProvider, hash: bigint) {
    const builder = new TupleBuilder();
    builder.writeNumber(hash);
    const source = (await provider.get("getContextByHash", builder.build()))
      .stack;
    const result = loadGetterTupleContextEntry(source);
    return result;
  }

  async getGetProtocolConfig(provider: ContractProvider) {
    const builder = new TupleBuilder();
    const source = (await provider.get("getProtocolConfig", builder.build()))
      .stack;
    const result = loadGetterTupleProtocolConfig(source);
    return result;
  }
}
