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
    DictionaryValue
} from '@ton/core';

export type DataSize = {
    $$type: 'DataSize';
    cells: bigint;
    bits: bigint;
    refs: bigint;
}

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
    return { $$type: 'DataSize' as const, cells: _cells, bits: _bits, refs: _refs };
}

export function loadTupleDataSize(source: TupleReader) {
    const _cells = source.readBigNumber();
    const _bits = source.readBigNumber();
    const _refs = source.readBigNumber();
    return { $$type: 'DataSize' as const, cells: _cells, bits: _bits, refs: _refs };
}

export function loadGetterTupleDataSize(source: TupleReader) {
    const _cells = source.readBigNumber();
    const _bits = source.readBigNumber();
    const _refs = source.readBigNumber();
    return { $$type: 'DataSize' as const, cells: _cells, bits: _bits, refs: _refs };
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
        }
    }
}

export type SignedBundle = {
    $$type: 'SignedBundle';
    signature: Buffer;
    signedData: Slice;
}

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
    return { $$type: 'SignedBundle' as const, signature: _signature, signedData: _signedData };
}

export function loadTupleSignedBundle(source: TupleReader) {
    const _signature = source.readBuffer();
    const _signedData = source.readCell().asSlice();
    return { $$type: 'SignedBundle' as const, signature: _signature, signedData: _signedData };
}

export function loadGetterTupleSignedBundle(source: TupleReader) {
    const _signature = source.readBuffer();
    const _signedData = source.readCell().asSlice();
    return { $$type: 'SignedBundle' as const, signature: _signature, signedData: _signedData };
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
        }
    }
}

export type StateInit = {
    $$type: 'StateInit';
    code: Cell;
    data: Cell;
}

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
    return { $$type: 'StateInit' as const, code: _code, data: _data };
}

export function loadTupleStateInit(source: TupleReader) {
    const _code = source.readCell();
    const _data = source.readCell();
    return { $$type: 'StateInit' as const, code: _code, data: _data };
}

export function loadGetterTupleStateInit(source: TupleReader) {
    const _code = source.readCell();
    const _data = source.readCell();
    return { $$type: 'StateInit' as const, code: _code, data: _data };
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
        }
    }
}

export type Context = {
    $$type: 'Context';
    bounceable: boolean;
    sender: Address;
    value: bigint;
    raw: Slice;
}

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
    return { $$type: 'Context' as const, bounceable: _bounceable, sender: _sender, value: _value, raw: _raw };
}

export function loadTupleContext(source: TupleReader) {
    const _bounceable = source.readBoolean();
    const _sender = source.readAddress();
    const _value = source.readBigNumber();
    const _raw = source.readCell().asSlice();
    return { $$type: 'Context' as const, bounceable: _bounceable, sender: _sender, value: _value, raw: _raw };
}

export function loadGetterTupleContext(source: TupleReader) {
    const _bounceable = source.readBoolean();
    const _sender = source.readAddress();
    const _value = source.readBigNumber();
    const _raw = source.readCell().asSlice();
    return { $$type: 'Context' as const, bounceable: _bounceable, sender: _sender, value: _value, raw: _raw };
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
        }
    }
}

export type SendParameters = {
    $$type: 'SendParameters';
    mode: bigint;
    body: Cell | null;
    code: Cell | null;
    data: Cell | null;
    value: bigint;
    to: Address;
    bounce: boolean;
}

export function storeSendParameters(src: SendParameters) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.mode, 257);
        if (src.body !== null && src.body !== undefined) { b_0.storeBit(true).storeRef(src.body); } else { b_0.storeBit(false); }
        if (src.code !== null && src.code !== undefined) { b_0.storeBit(true).storeRef(src.code); } else { b_0.storeBit(false); }
        if (src.data !== null && src.data !== undefined) { b_0.storeBit(true).storeRef(src.data); } else { b_0.storeBit(false); }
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
    return { $$type: 'SendParameters' as const, mode: _mode, body: _body, code: _code, data: _data, value: _value, to: _to, bounce: _bounce };
}

export function loadTupleSendParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _code = source.readCellOpt();
    const _data = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'SendParameters' as const, mode: _mode, body: _body, code: _code, data: _data, value: _value, to: _to, bounce: _bounce };
}

export function loadGetterTupleSendParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _code = source.readCellOpt();
    const _data = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'SendParameters' as const, mode: _mode, body: _body, code: _code, data: _data, value: _value, to: _to, bounce: _bounce };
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
        }
    }
}

export type MessageParameters = {
    $$type: 'MessageParameters';
    mode: bigint;
    body: Cell | null;
    value: bigint;
    to: Address;
    bounce: boolean;
}

export function storeMessageParameters(src: MessageParameters) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.mode, 257);
        if (src.body !== null && src.body !== undefined) { b_0.storeBit(true).storeRef(src.body); } else { b_0.storeBit(false); }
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
    return { $$type: 'MessageParameters' as const, mode: _mode, body: _body, value: _value, to: _to, bounce: _bounce };
}

export function loadTupleMessageParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'MessageParameters' as const, mode: _mode, body: _body, value: _value, to: _to, bounce: _bounce };
}

export function loadGetterTupleMessageParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'MessageParameters' as const, mode: _mode, body: _body, value: _value, to: _to, bounce: _bounce };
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
            builder.storeRef(beginCell().store(storeMessageParameters(src)).endCell());
        },
        parse: (src) => {
            return loadMessageParameters(src.loadRef().beginParse());
        }
    }
}

export type DeployParameters = {
    $$type: 'DeployParameters';
    mode: bigint;
    body: Cell | null;
    value: bigint;
    bounce: boolean;
    init: StateInit;
}

export function storeDeployParameters(src: DeployParameters) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.mode, 257);
        if (src.body !== null && src.body !== undefined) { b_0.storeBit(true).storeRef(src.body); } else { b_0.storeBit(false); }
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
    return { $$type: 'DeployParameters' as const, mode: _mode, body: _body, value: _value, bounce: _bounce, init: _init };
}

export function loadTupleDeployParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _bounce = source.readBoolean();
    const _init = loadTupleStateInit(source);
    return { $$type: 'DeployParameters' as const, mode: _mode, body: _body, value: _value, bounce: _bounce, init: _init };
}

export function loadGetterTupleDeployParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _bounce = source.readBoolean();
    const _init = loadGetterTupleStateInit(source);
    return { $$type: 'DeployParameters' as const, mode: _mode, body: _body, value: _value, bounce: _bounce, init: _init };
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
        }
    }
}

export type StdAddress = {
    $$type: 'StdAddress';
    workchain: bigint;
    address: bigint;
}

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
    return { $$type: 'StdAddress' as const, workchain: _workchain, address: _address };
}

export function loadTupleStdAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readBigNumber();
    return { $$type: 'StdAddress' as const, workchain: _workchain, address: _address };
}

export function loadGetterTupleStdAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readBigNumber();
    return { $$type: 'StdAddress' as const, workchain: _workchain, address: _address };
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
        }
    }
}

export type VarAddress = {
    $$type: 'VarAddress';
    workchain: bigint;
    address: Slice;
}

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
    return { $$type: 'VarAddress' as const, workchain: _workchain, address: _address };
}

export function loadTupleVarAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readCell().asSlice();
    return { $$type: 'VarAddress' as const, workchain: _workchain, address: _address };
}

export function loadGetterTupleVarAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readCell().asSlice();
    return { $$type: 'VarAddress' as const, workchain: _workchain, address: _address };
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
        }
    }
}

export type BasechainAddress = {
    $$type: 'BasechainAddress';
    hash: bigint | null;
}

export function storeBasechainAddress(src: BasechainAddress) {
    return (builder: Builder) => {
        const b_0 = builder;
        if (src.hash !== null && src.hash !== undefined) { b_0.storeBit(true).storeInt(src.hash, 257); } else { b_0.storeBit(false); }
    };
}

export function loadBasechainAddress(slice: Slice) {
    const sc_0 = slice;
    const _hash = sc_0.loadBit() ? sc_0.loadIntBig(257) : null;
    return { $$type: 'BasechainAddress' as const, hash: _hash };
}

export function loadTupleBasechainAddress(source: TupleReader) {
    const _hash = source.readBigNumberOpt();
    return { $$type: 'BasechainAddress' as const, hash: _hash };
}

export function loadGetterTupleBasechainAddress(source: TupleReader) {
    const _hash = source.readBigNumberOpt();
    return { $$type: 'BasechainAddress' as const, hash: _hash };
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
        }
    }
}

export type Deploy = {
    $$type: 'Deploy';
    queryId: bigint;
}

export function storeDeploy(src: Deploy) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2490013878, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadDeploy(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2490013878) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'Deploy' as const, queryId: _queryId };
}

export function loadTupleDeploy(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'Deploy' as const, queryId: _queryId };
}

export function loadGetterTupleDeploy(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'Deploy' as const, queryId: _queryId };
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
        }
    }
}

export type DeployOk = {
    $$type: 'DeployOk';
    queryId: bigint;
}

export function storeDeployOk(src: DeployOk) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2952335191, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadDeployOk(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2952335191) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'DeployOk' as const, queryId: _queryId };
}

export function loadTupleDeployOk(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DeployOk' as const, queryId: _queryId };
}

export function loadGetterTupleDeployOk(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DeployOk' as const, queryId: _queryId };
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
        }
    }
}

export type FactoryDeploy = {
    $$type: 'FactoryDeploy';
    queryId: bigint;
    cashback: Address;
}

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
    if (sc_0.loadUint(32) !== 1829761339) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _cashback = sc_0.loadAddress();
    return { $$type: 'FactoryDeploy' as const, queryId: _queryId, cashback: _cashback };
}

export function loadTupleFactoryDeploy(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _cashback = source.readAddress();
    return { $$type: 'FactoryDeploy' as const, queryId: _queryId, cashback: _cashback };
}

export function loadGetterTupleFactoryDeploy(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _cashback = source.readAddress();
    return { $$type: 'FactoryDeploy' as const, queryId: _queryId, cashback: _cashback };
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
        }
    }
}

export type DnaEntry = {
    $$type: 'DnaEntry';
    id: bigint;
    owner: Address;
    dnaData: string;
    parentDnaIds: Dictionary<bigint, boolean>;
    price: bigint;
    isForSale: boolean;
}

export function storeDnaEntry(src: DnaEntry) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.id, 257);
        b_0.storeAddress(src.owner);
        b_0.storeStringRefTail(src.dnaData);
        b_0.storeDict(src.parentDnaIds, Dictionary.Keys.BigInt(257), Dictionary.Values.Bool());
        b_0.storeInt(src.price, 257);
        b_0.storeBit(src.isForSale);
    };
}

export function loadDnaEntry(slice: Slice) {
    const sc_0 = slice;
    const _id = sc_0.loadIntBig(257);
    const _owner = sc_0.loadAddress();
    const _dnaData = sc_0.loadStringRefTail();
    const _parentDnaIds = Dictionary.load(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool(), sc_0);
    const _price = sc_0.loadIntBig(257);
    const _isForSale = sc_0.loadBit();
    return { $$type: 'DnaEntry' as const, id: _id, owner: _owner, dnaData: _dnaData, parentDnaIds: _parentDnaIds, price: _price, isForSale: _isForSale };
}

export function loadTupleDnaEntry(source: TupleReader) {
    const _id = source.readBigNumber();
    const _owner = source.readAddress();
    const _dnaData = source.readString();
    const _parentDnaIds = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool(), source.readCellOpt());
    const _price = source.readBigNumber();
    const _isForSale = source.readBoolean();
    return { $$type: 'DnaEntry' as const, id: _id, owner: _owner, dnaData: _dnaData, parentDnaIds: _parentDnaIds, price: _price, isForSale: _isForSale };
}

export function loadGetterTupleDnaEntry(source: TupleReader) {
    const _id = source.readBigNumber();
    const _owner = source.readAddress();
    const _dnaData = source.readString();
    const _parentDnaIds = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool(), source.readCellOpt());
    const _price = source.readBigNumber();
    const _isForSale = source.readBoolean();
    return { $$type: 'DnaEntry' as const, id: _id, owner: _owner, dnaData: _dnaData, parentDnaIds: _parentDnaIds, price: _price, isForSale: _isForSale };
}

export function storeTupleDnaEntry(source: DnaEntry) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.id);
    builder.writeAddress(source.owner);
    builder.writeString(source.dnaData);
    builder.writeCell(source.parentDnaIds.size > 0 ? beginCell().storeDictDirect(source.parentDnaIds, Dictionary.Keys.BigInt(257), Dictionary.Values.Bool()).endCell() : null);
    builder.writeNumber(source.price);
    builder.writeBoolean(source.isForSale);
    return builder.build();
}

export function dictValueParserDnaEntry(): DictionaryValue<DnaEntry> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDnaEntry(src)).endCell());
        },
        parse: (src) => {
            return loadDnaEntry(src.loadRef().beginParse());
        }
    }
}

export type DeployDna = {
    $$type: 'DeployDna';
    queryId: bigint;
    dnaData: string;
    parentDnaIds: Dictionary<bigint, boolean>;
}

export function storeDeployDna(src: DeployDna) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(16439539, 32);
        b_0.storeUint(src.queryId, 66);
        b_0.storeStringRefTail(src.dnaData);
        b_0.storeDict(src.parentDnaIds, Dictionary.Keys.BigInt(257), Dictionary.Values.Bool());
    };
}

export function loadDeployDna(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 16439539) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(66);
    const _dnaData = sc_0.loadStringRefTail();
    const _parentDnaIds = Dictionary.load(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool(), sc_0);
    return { $$type: 'DeployDna' as const, queryId: _queryId, dnaData: _dnaData, parentDnaIds: _parentDnaIds };
}

export function loadTupleDeployDna(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaData = source.readString();
    const _parentDnaIds = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool(), source.readCellOpt());
    return { $$type: 'DeployDna' as const, queryId: _queryId, dnaData: _dnaData, parentDnaIds: _parentDnaIds };
}

export function loadGetterTupleDeployDna(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaData = source.readString();
    const _parentDnaIds = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool(), source.readCellOpt());
    return { $$type: 'DeployDna' as const, queryId: _queryId, dnaData: _dnaData, parentDnaIds: _parentDnaIds };
}

export function storeTupleDeployDna(source: DeployDna) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeString(source.dnaData);
    builder.writeCell(source.parentDnaIds.size > 0 ? beginCell().storeDictDirect(source.parentDnaIds, Dictionary.Keys.BigInt(257), Dictionary.Values.Bool()).endCell() : null);
    return builder.build();
}

export function dictValueParserDeployDna(): DictionaryValue<DeployDna> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDeployDna(src)).endCell());
        },
        parse: (src) => {
            return loadDeployDna(src.loadRef().beginParse());
        }
    }
}

export type BuyDna = {
    $$type: 'BuyDna';
    queryId: bigint;
    dnaId: bigint;
}

export function storeBuyDna(src: BuyDna) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(3645363015, 32);
        b_0.storeUint(src.queryId, 66);
        b_0.storeInt(src.dnaId, 257);
    };
}

export function loadBuyDna(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 3645363015) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(66);
    const _dnaId = sc_0.loadIntBig(257);
    return { $$type: 'BuyDna' as const, queryId: _queryId, dnaId: _dnaId };
}

export function loadTupleBuyDna(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaId = source.readBigNumber();
    return { $$type: 'BuyDna' as const, queryId: _queryId, dnaId: _dnaId };
}

export function loadGetterTupleBuyDna(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaId = source.readBigNumber();
    return { $$type: 'BuyDna' as const, queryId: _queryId, dnaId: _dnaId };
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
        }
    }
}

export type SetDnaPrice = {
    $$type: 'SetDnaPrice';
    queryId: bigint;
    dnaId: bigint;
    newPrice: bigint;
}

export function storeSetDnaPrice(src: SetDnaPrice) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(590440159, 32);
        b_0.storeUint(src.queryId, 66);
        b_0.storeInt(src.dnaId, 257);
        b_0.storeInt(src.newPrice, 257);
    };
}

export function loadSetDnaPrice(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 590440159) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(66);
    const _dnaId = sc_0.loadIntBig(257);
    const _newPrice = sc_0.loadIntBig(257);
    return { $$type: 'SetDnaPrice' as const, queryId: _queryId, dnaId: _dnaId, newPrice: _newPrice };
}

export function loadTupleSetDnaPrice(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaId = source.readBigNumber();
    const _newPrice = source.readBigNumber();
    return { $$type: 'SetDnaPrice' as const, queryId: _queryId, dnaId: _dnaId, newPrice: _newPrice };
}

export function loadGetterTupleSetDnaPrice(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaId = source.readBigNumber();
    const _newPrice = source.readBigNumber();
    return { $$type: 'SetDnaPrice' as const, queryId: _queryId, dnaId: _dnaId, newPrice: _newPrice };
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
        }
    }
}

export type ToggleDnaSale = {
    $$type: 'ToggleDnaSale';
    queryId: bigint;
    dnaId: bigint;
    onSale: boolean;
}

export function storeToggleDnaSale(src: ToggleDnaSale) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(1717284578, 32);
        b_0.storeUint(src.queryId, 66);
        b_0.storeInt(src.dnaId, 257);
        b_0.storeBit(src.onSale);
    };
}

export function loadToggleDnaSale(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 1717284578) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(66);
    const _dnaId = sc_0.loadIntBig(257);
    const _onSale = sc_0.loadBit();
    return { $$type: 'ToggleDnaSale' as const, queryId: _queryId, dnaId: _dnaId, onSale: _onSale };
}

export function loadTupleToggleDnaSale(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaId = source.readBigNumber();
    const _onSale = source.readBoolean();
    return { $$type: 'ToggleDnaSale' as const, queryId: _queryId, dnaId: _dnaId, onSale: _onSale };
}

export function loadGetterTupleToggleDnaSale(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _dnaId = source.readBigNumber();
    const _onSale = source.readBoolean();
    return { $$type: 'ToggleDnaSale' as const, queryId: _queryId, dnaId: _dnaId, onSale: _onSale };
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
        }
    }
}

export type DnaStore$Data = {
    $$type: 'DnaStore$Data';
    id: bigint;
    nextDnaId: bigint;
    dnas: Dictionary<bigint, DnaEntry>;
}

export function storeDnaStore$Data(src: DnaStore$Data) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(src.id, 32);
        b_0.storeInt(src.nextDnaId, 257);
        b_0.storeDict(src.dnas, Dictionary.Keys.BigInt(257), dictValueParserDnaEntry());
    };
}

export function loadDnaStore$Data(slice: Slice) {
    const sc_0 = slice;
    const _id = sc_0.loadUintBig(32);
    const _nextDnaId = sc_0.loadIntBig(257);
    const _dnas = Dictionary.load(Dictionary.Keys.BigInt(257), dictValueParserDnaEntry(), sc_0);
    return { $$type: 'DnaStore$Data' as const, id: _id, nextDnaId: _nextDnaId, dnas: _dnas };
}

export function loadTupleDnaStore$Data(source: TupleReader) {
    const _id = source.readBigNumber();
    const _nextDnaId = source.readBigNumber();
    const _dnas = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), dictValueParserDnaEntry(), source.readCellOpt());
    return { $$type: 'DnaStore$Data' as const, id: _id, nextDnaId: _nextDnaId, dnas: _dnas };
}

export function loadGetterTupleDnaStore$Data(source: TupleReader) {
    const _id = source.readBigNumber();
    const _nextDnaId = source.readBigNumber();
    const _dnas = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), dictValueParserDnaEntry(), source.readCellOpt());
    return { $$type: 'DnaStore$Data' as const, id: _id, nextDnaId: _nextDnaId, dnas: _dnas };
}

export function storeTupleDnaStore$Data(source: DnaStore$Data) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.id);
    builder.writeNumber(source.nextDnaId);
    builder.writeCell(source.dnas.size > 0 ? beginCell().storeDictDirect(source.dnas, Dictionary.Keys.BigInt(257), dictValueParserDnaEntry()).endCell() : null);
    return builder.build();
}

export function dictValueParserDnaStore$Data(): DictionaryValue<DnaStore$Data> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDnaStore$Data(src)).endCell());
        },
        parse: (src) => {
            return loadDnaStore$Data(src.loadRef().beginParse());
        }
    }
}

 type DnaStore_init_args = {
    $$type: 'DnaStore_init_args';
    id: bigint;
}

function initDnaStore_init_args(src: DnaStore_init_args) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.id, 257);
    };
}

async function DnaStore_init(id: bigint) {
    const __code = Cell.fromHex('b5ee9c72410218010005d700022cff008e88f4a413f4bcf2c80bed53208e8130e1ed43d9010902027102070202740305014daf9676a268690000cee98fc08080eb807a022a903609cd408080eb800080e8b836f16d9e3618c0040002210151acb176a268690000cee98fc08080eb807a022a903609cd408080eb800080e8b836f12a816d9e361b40060080810101220259f40d6fa192306ddf206e92306d8e1bd0810101d700fa40d401d001f404810101d700d20055506c166f06e28161d8216eb3f2f4206ef2d0806f26014dbcb0676a268690000cee98fc08080eb807a022a903609cd408080eb800080e8b836f16d9e3618c0800022004ee01d072d721d200d200fa4021103450666f04f86102f862ed44d0d200019dd31f810101d700f40455206c139a810101d7000101d1706de2048e173202c87f01ca0055205023cb1f810101cf00f400c9ed54e002d70d1ff2e082218208fad8f3bae302218210d947d347bae302218210233166dfbae302210a0d111402fe31d34131d401d001f4043023a4f8422541437070050443138101015026c855505056810101cf0013ce01c8cecdf400810101cf00ca00c910354140206e953059f45a30944133f415e2f842708040885a6d6d40037fc8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e20b0c002000000000446e614465706c6f796564210036f400c901fb00c87f01ca0055205023cb1f810101cf00f400c9ed5401fa31d34131810101d70030238101012259f40d6fa192306ddf206e92306d8e1bd0810101d700fa40d401d001f404810101d700d20055506c166f06e28161d8216eb3f2f4206ef2d0806f268161d85367baf2f48200951401f2f48200f186f8416f24135f0322bef2f482009721f8425250c705b3f2f4f8424500705414640e02fe81010108c855505056810101cf0013ce01c8cecdf400810101cf00ca00c910374740206e953059f45a30944133f415e25044726d5a6d6d40037fc8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00f842708040885a6d6d40037fc8cf8580ca00cf84400f10002200000000446e6150757263686173656421007ace01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb0002c87f01ca0055205023cb1f810101cf00f400c9ed5401d231d34131810101d700810101d70030248101012359f40d6fa192306ddf206e92306d8e1bd0810101d700fa40d401d001f404810101d700d20055506c166f06e28161d8216eb3f2f4206ef2d0806f26318161d85357baf2f48152fbf8425250c705f2f48101015066c81201f655505056810101cf0013ce01c8cecdf400810101cf00ca00c9103512206e953059f45a30944133f415e2f842708040885a6d6d40037fc8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00c87f01ca0055205023cb1f810101cf00f400c9ed5413002800000000446e615072696365557064617465642101c68210665baee2bae302018210946a98b6ba8e4ad33f30c8018210aff90f5758cb1fcb3fc913f84270705003804201503304c8cf8580ca00cf8440ce01fa02806acf40f400c901fb00c87f01ca0055205023cb1f810101cf00f400c9ed54e05f04f2c0821501fc31d34131810101d700d20030248101012359f40d6fa192306ddf206e92306d8e1bd0810101d700fa40d401d001f404810101d700d20055506c166f06e28161d8216eb3f2f4206ef2d0806f26308161d85357baf2f48165c4f8425250c705f2f481010106c855505056810101cf0013ce01c8cecdf400810101cf00ca00c91601c4103512206e953059f45a30944133f415e2f842708040885a6d6d40037fc8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00c87f01ca0055205023cb1f810101cf00f400c9ed5417003200000000446e6153616c6553746174757355706461746564211ee362a8');
    const builder = beginCell();
    builder.storeUint(0, 1);
    initDnaStore_init_args({ $$type: 'DnaStore_init_args', id })(builder);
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
    43: { message: "Exceeded maximum number of cells in the library or the maximum depth of the Merkle tree" },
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
    21243: { message: "Only owner can set price." },
    25048: { message: "DNA not found." },
    26052: { message: "Only owner can toggle sale status." },
    38164: { message: "DNA not for sale." },
    38689: { message: "Cannot buy your own DNA." },
    61830: { message: "Insufficient funds to buy DNA." },
} as const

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
    "Only owner can set price.": 21243,
    "DNA not found.": 25048,
    "Only owner can toggle sale status.": 26052,
    "DNA not for sale.": 38164,
    "Cannot buy your own DNA.": 38689,
    "Insufficient funds to buy DNA.": 61830,
} as const

const DnaStore_types: ABIType[] = [
    {"name":"DataSize","header":null,"fields":[{"name":"cells","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"bits","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"refs","type":{"kind":"simple","type":"int","optional":false,"format":257}}]},
    {"name":"SignedBundle","header":null,"fields":[{"name":"signature","type":{"kind":"simple","type":"fixed-bytes","optional":false,"format":64}},{"name":"signedData","type":{"kind":"simple","type":"slice","optional":false,"format":"remainder"}}]},
    {"name":"StateInit","header":null,"fields":[{"name":"code","type":{"kind":"simple","type":"cell","optional":false}},{"name":"data","type":{"kind":"simple","type":"cell","optional":false}}]},
    {"name":"Context","header":null,"fields":[{"name":"bounceable","type":{"kind":"simple","type":"bool","optional":false}},{"name":"sender","type":{"kind":"simple","type":"address","optional":false}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"raw","type":{"kind":"simple","type":"slice","optional":false}}]},
    {"name":"SendParameters","header":null,"fields":[{"name":"mode","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"body","type":{"kind":"simple","type":"cell","optional":true}},{"name":"code","type":{"kind":"simple","type":"cell","optional":true}},{"name":"data","type":{"kind":"simple","type":"cell","optional":true}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}},{"name":"bounce","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"MessageParameters","header":null,"fields":[{"name":"mode","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"body","type":{"kind":"simple","type":"cell","optional":true}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}},{"name":"bounce","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"DeployParameters","header":null,"fields":[{"name":"mode","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"body","type":{"kind":"simple","type":"cell","optional":true}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"bounce","type":{"kind":"simple","type":"bool","optional":false}},{"name":"init","type":{"kind":"simple","type":"StateInit","optional":false}}]},
    {"name":"StdAddress","header":null,"fields":[{"name":"workchain","type":{"kind":"simple","type":"int","optional":false,"format":8}},{"name":"address","type":{"kind":"simple","type":"uint","optional":false,"format":256}}]},
    {"name":"VarAddress","header":null,"fields":[{"name":"workchain","type":{"kind":"simple","type":"int","optional":false,"format":32}},{"name":"address","type":{"kind":"simple","type":"slice","optional":false}}]},
    {"name":"BasechainAddress","header":null,"fields":[{"name":"hash","type":{"kind":"simple","type":"int","optional":true,"format":257}}]},
    {"name":"Deploy","header":2490013878,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"DeployOk","header":2952335191,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"FactoryDeploy","header":1829761339,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cashback","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"DnaEntry","header":null,"fields":[{"name":"id","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"owner","type":{"kind":"simple","type":"address","optional":false}},{"name":"dnaData","type":{"kind":"simple","type":"string","optional":false}},{"name":"parentDnaIds","type":{"kind":"dict","key":"int","value":"bool"}},{"name":"price","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"isForSale","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"DeployDna","header":16439539,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":66}},{"name":"dnaData","type":{"kind":"simple","type":"string","optional":false}},{"name":"parentDnaIds","type":{"kind":"dict","key":"int","value":"bool"}}]},
    {"name":"BuyDna","header":3645363015,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":66}},{"name":"dnaId","type":{"kind":"simple","type":"int","optional":false,"format":257}}]},
    {"name":"SetDnaPrice","header":590440159,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":66}},{"name":"dnaId","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"newPrice","type":{"kind":"simple","type":"int","optional":false,"format":257}}]},
    {"name":"ToggleDnaSale","header":1717284578,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":66}},{"name":"dnaId","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"onSale","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"DnaStore$Data","header":null,"fields":[{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":32}},{"name":"nextDnaId","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"dnas","type":{"kind":"dict","key":"int","value":"DnaEntry","valueFormat":"ref"}}]},
]

const DnaStore_opcodes = {
    "Deploy": 2490013878,
    "DeployOk": 2952335191,
    "FactoryDeploy": 1829761339,
    "DeployDna": 16439539,
    "BuyDna": 3645363015,
    "SetDnaPrice": 590440159,
    "ToggleDnaSale": 1717284578,
}

const DnaStore_getters: ABIGetter[] = [
    {"name":"getDnaById","methodId":84322,"arguments":[{"name":"dnaId","type":{"kind":"simple","type":"int","optional":false,"format":257}}],"returnType":{"kind":"simple","type":"DnaEntry","optional":false}},
    {"name":"getAllDnas","methodId":103948,"arguments":[],"returnType":{"kind":"dict","key":"int","value":"DnaEntry","valueFormat":"ref"}},
    {"name":"getNextDnaId","methodId":83756,"arguments":[],"returnType":{"kind":"simple","type":"int","optional":false,"format":257}},
]

export const DnaStore_getterMapping: { [key: string]: string } = {
    'getDnaById': 'getGetDnaById',
    'getAllDnas': 'getGetAllDnas',
    'getNextDnaId': 'getGetNextDnaId',
}

const DnaStore_receivers: ABIReceiver[] = [
    {"receiver":"internal","message":{"kind":"typed","type":"DeployDna"}},
    {"receiver":"internal","message":{"kind":"typed","type":"BuyDna"}},
    {"receiver":"internal","message":{"kind":"typed","type":"SetDnaPrice"}},
    {"receiver":"internal","message":{"kind":"typed","type":"ToggleDnaSale"}},
    {"receiver":"internal","message":{"kind":"typed","type":"Deploy"}},
]


export class DnaStore implements Contract {
    
    public static readonly storageReserve = 0n;
    public static readonly errors = DnaStore_errors_backward;
    public static readonly opcodes = DnaStore_opcodes;
    
    static async init(id: bigint) {
        return await DnaStore_init(id);
    }
    
    static async fromInit(id: bigint) {
        const __gen_init = await DnaStore_init(id);
        const address = contractAddress(0, __gen_init);
        return new DnaStore(address, __gen_init);
    }
    
    static fromAddress(address: Address) {
        return new DnaStore(address);
    }
    
    readonly address: Address; 
    readonly init?: { code: Cell, data: Cell };
    readonly abi: ContractABI = {
        types:  DnaStore_types,
        getters: DnaStore_getters,
        receivers: DnaStore_receivers,
        errors: DnaStore_errors,
    };
    
    constructor(address: Address, init?: { code: Cell, data: Cell }) {
        this.address = address;
        this.init = init;
    }
    
    async send(provider: ContractProvider, via: Sender, args: { value: bigint, bounce?: boolean| null | undefined }, message: DeployDna | BuyDna | SetDnaPrice | ToggleDnaSale | Deploy) {
        
        let body: Cell | null = null;
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'DeployDna') {
            body = beginCell().store(storeDeployDna(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'BuyDna') {
            body = beginCell().store(storeBuyDna(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'SetDnaPrice') {
            body = beginCell().store(storeSetDnaPrice(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'ToggleDnaSale') {
            body = beginCell().store(storeToggleDnaSale(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'Deploy') {
            body = beginCell().store(storeDeploy(message)).endCell();
        }
        if (body === null) { throw new Error('Invalid message type'); }
        
        await provider.internal(via, { ...args, body: body });
        
    }
    
    async getGetDnaById(provider: ContractProvider, dnaId: bigint) {
        const builder = new TupleBuilder();
        builder.writeNumber(dnaId);
        const source = (await provider.get('getDnaById', builder.build())).stack;
        const result = loadGetterTupleDnaEntry(source);
        return result;
    }
    
    async getGetAllDnas(provider: ContractProvider) {
        const builder = new TupleBuilder();
        const source = (await provider.get('getAllDnas', builder.build())).stack;
        const result = Dictionary.loadDirect(Dictionary.Keys.BigInt(257), dictValueParserDnaEntry(), source.readCellOpt());
        return result;
    }
    
    async getGetNextDnaId(provider: ContractProvider) {
        const builder = new TupleBuilder();
        const source = (await provider.get('getNextDnaId', builder.build())).stack;
        const result = source.readBigNumber();
        return result;
    }
    
}