import { describe, expect, it } from 'vitest';
import mainStoreSource from '../../src/store/index.js?raw';

describe('user state contract wiring', () => {
  it('keeps session metadata outside revisioned economy replacement', () => {
    expect(mainStoreSource).toMatch(/isCompleteUserSnapshot\(incoming\)[\s\S]*Server returned incomplete user state/);
    expect(mainStoreSource).toMatch(/const acquiredNodeIds = ref[\s\S]*const referralLink = ref/);
    expect(mainStoreSource).toMatch(/userSnapshotParts\(incoming\)[\s\S]*acceptUserSnapshot/);
    expect(mainStoreSource).toMatch(/if \(accepted === user\)[\s\S]*acquiredNodeIds\.value[\s\S]*referralLink\.value/);
    expect(mainStoreSource).toMatch(/const referral = computed[\s\S]*link: referralLink\.value/);
    expect(mainStoreSource).toMatch(/lineageAction[\s\S]*data\?\.user[\s\S]*applySnapshot\(data\.user\)/);
    expect(mainStoreSource).toMatch(/data\?\.acquiredNodeId[\s\S]*new Set\(\[\.\.\.acquiredNodeIds\.value/);
  });
});
