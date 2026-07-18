import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import marketApiSource from '../../api/market.ts?raw';
import tonProofApiSource from '../../api/tonconnect-proof.ts?raw';
import mainStoreSource from '../../src/store/index.js?raw';
import flowerStoreSource from '../../src/store/flowerStore.js?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import marketSectionSource from '../../src/components/market/DnaMarketSection.vue?raw';
import tonConnectSource from '../../src/tonconnect/index.ts?raw';

describe('TON wallet proof wiring', () => {
  it('derives every wallet-sensitive lineage address from the proved server session', () => {
    for (const action of [
      'prepareMint',
      'markMintPending',
      'clearMintPending',
      'attachTon',
      'recoverTon',
      'acquireTon',
    ]) {
      expect(lineageApiSource).toContain(`'${action}'`);
    }
    expect(lineageApiSource).toMatch(/TON_WALLET_ACTIONS\.has\(action\)[\s\S]*requireProvedWallet\(req, userId\)/);
    expect(lineageApiSource).not.toMatch(/payload\.walletAddress/);
  });

  it('keeps the opaque proof token out of Pinia state and sends it as an API header', () => {
    expect(mainStoreSource).toMatch(/let tonWalletSessionToken = ''/);
    expect(mainStoreSource).toMatch(/X-Edenica-Wallet-Session/);
    expect(mainStoreSource).toMatch(/edenica:ton-proof:/);
    expect(mainStoreSource).toMatch(/requireProvedTonWallet/);
    const publicStoreReturn = mainStoreSource.slice(mainStoreSource.lastIndexOf('\n  return {'));
    expect(publicStoreReturn).not.toContain('tonWalletSessionToken');
  });

  it('binds asynchronous proof results to the captured user, wallet, and session epoch', () => {
    expect(mainStoreSource).toMatch(/let tonWalletSessionEpoch = 0;[\s\S]*beginTonWalletSessionContext[\s\S]*isCurrentTonWalletSession/);
    expect(mainStoreSource).toMatch(/clearTonWalletMemory[\s\S]*localStorage\.getItem\(tonProofStorageKey\(targetUserId\)\) === targetToken[\s\S]*tonWalletSessionToken !== targetToken \|\| tonWalletSessionUserId !== targetUserId/);
    expect(mainStoreSource).toMatch(/verifyTonWalletProof[\s\S]*const userId = accountId\(\);[\s\S]*!isCurrentTonWalletSession\(epoch, userId\)[\s\S]*revokeTonWalletToken\(result\?\.sessionToken, authorization\)/);
    expect(mainStoreSource).toMatch(/restoreTonWalletSession[\s\S]*const memoryToken = tonWalletSessionUserId === userId \? tonWalletSessionToken : '';[\s\S]*headers: \{ \[tonWalletSessionHeader\]: token \}[\s\S]*removeStoredOnFailure = false[\s\S]*const currentMemoryToken = tonWalletSessionUserId === userId \? tonWalletSessionToken : '';[\s\S]*memoryToken && currentMemoryToken !== token[\s\S]*!memoryToken && currentMemoryToken && currentMemoryToken !== token[\s\S]*persistToken = !storedToken \|\| storedToken === token[\s\S]*clearTonWalletMemory\(removeStoredOnFailure, \{ token, userId \}\)/);
    expect(mainStoreSource).toMatch(/revokeTonWalletSession[\s\S]*const userId = accountId\(\);[\s\S]*finally \{[\s\S]*clearTonWalletMemory\(true, \{ token, userId \}\)[\s\S]*isCurrentTonWalletSession\(epoch, userId\)/);
    expect(mainStoreSource).toMatch(/revokeTonWalletSession[\s\S]*const token = tonWalletSessionUserId === userId \? tonWalletSessionToken : ''/);
    expect(mainStoreSource).toMatch(/requireProvedTonWallet[\s\S]*const session = await restoreTonWalletSession\(account, epoch\)/);
    expect(tonProofApiSource).toMatch(/storedSessions[\s\S]*TON_PROOF_MAX_SESSIONS/);
    expect(tonProofApiSource).toMatch(/sessions\.push\(session\)[\s\S]*proofRecord\(source, userId, challenges, now, sessions\)/);
    expect(tonProofApiSource).toMatch(/filter\(\(session\) => !tonProofSecretMatches\(session\.sessionHash, token\)\)/);
  });

  it('prevents stale TonConnect callbacks from resetting a newer wallet lifecycle', () => {
    expect(tonConnectSource).toMatch(/const sessionEpoch = mainStore\.beginTonWalletSessionContext\(nextKey\)/);
    expect(tonConnectSource).toMatch(/revokeTonWalletSession\(sessionEpoch\)[\s\S]*revision !== statusRevision \|\| currentWallet !== null[\s\S]*previousWalletKey = ''/);
    expect(tonConnectSource).toMatch(/verifyTonWalletProof\(wallet\.account, reply\.proof, sessionEpoch\)/);
    expect(tonConnectSource).toMatch(/restoreTonWalletSession\(wallet\.account, sessionEpoch\)[\s\S]*revision !== statusRevision \|\| walletKey\(currentWallet\) !== nextKey/);
    expect(tonConnectSource).toMatch(/setTonWalletProofStatus\('loading'\)[\s\S]*setTonWalletProofStatus\([\s\S]*'error'/);
  });

  it('clears a mint marker with the session that created it when submission never starts', () => {
    expect(mainStoreSource).toMatch(/action === 'markMintPending'[\s\S]*data\.cancelPending[\s\S]*headers: \{ \[tonWalletSessionHeader\]: actionWalletToken \}/);
    expect(flowerStoreSource).toMatch(/const preparedResult = await options\.onPrepared[\s\S]*cancelPrepared[\s\S]*let transactionRequested = false/);
    expect(flowerStoreSource).toMatch(/requireTon\(tonConnectUI, wallet\.toRawString\(\)\);[\s\S]*transactionRequested = true;[\s\S]*sendContractMessage/);
    expect(flowerStoreSource).toMatch(/!transactionRequested \|\| error instanceof UserRejectsError[\s\S]*cancelPrepared/);
  });

  it('requests ton_proof before connecting and removes caller-supplied wallet addresses', () => {
    expect(tonConnectSource).toMatch(/setConnectionNetwork/);
    expect(tonConnectSource).toMatch(/setConnectRequestParameters\([\s\S]*tonProof/);
    expect(tonConnectSource).toMatch(/onStatusChange/);
    expect(lineageStoreSource).toMatch(/requireProvedTonWallet/);
    expect(lineageStoreSource).not.toMatch(/walletAddress,/);
    expect(marketSectionSource).toMatch(/requireProvedTonWallet/);
    expect(marketSectionSource).not.toMatch(/walletAddress:/);
  });

  it('resolves the Chain mine filter from wallet proof on the server', () => {
    expect(marketApiSource).toMatch(/mineValue === '1'[\s\S]*requireProvedWallet\(req, userId\)/);
    expect(marketApiSource).not.toMatch(/req\.query\.ownerAddress/);
  });

  it('does not expose Chain data or wallet actions before proof readiness settles', () => {
    expect(marketSectionSource).toMatch(/walletProofReady[\s\S]*tonWalletProofStatus === 'ready'[\s\S]*sameTonAddress\(proof\?\.walletAddress, account\?\.address\)/);
    expect(marketSectionSource).toMatch(/currentWalletAccount[\s\S]*void main\.tonWalletProofStatus;[\s\S]*tonConnectUI\.account/);
    expect(marketSectionSource).toMatch(/chainProofPending[\s\S]*Verifying TON wallet ownership/);
    expect(marketSectionSource).toMatch(/:wallet-ready="walletActionReady"[\s\S]*:wallet-reason="walletActionReason"/);
    expect(marketSectionSource).toMatch(/onMounted\(async[\s\S]*!walletProofReady\.value[\s\S]*fetchPageSafely/);
    expect(marketSectionSource).toMatch(/watch\(walletConnectionKey[\s\S]*!walletProofReady\.value[\s\S]*fetchPageSafely/);
    expect(marketSectionSource).toMatch(/fetchPageSafely[\s\S]*try \{ return await fetchPage\(page\); \} catch \{ return null; \}/);
  });
});
