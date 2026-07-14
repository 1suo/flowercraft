import { describe, expect, it } from 'vitest';
import mainStoreSource from '../../src/store/index.js?raw';

describe('user state contract wiring', () => {
  it('keeps session metadata outside revisioned economy replacement', () => {
    expect(mainStoreSource).toMatch(/userSnapshotParts\(incoming\)[\s\S]*isCompleteUserSnapshot\(user\)[\s\S]*Server returned incomplete user state/);
    expect(mainStoreSource).toMatch(/const acquiredNodeIds = ref[\s\S]*const referralLink = ref/);
    expect(mainStoreSource).toMatch(/userSnapshotParts\(incoming\)[\s\S]*acceptUserSnapshot/);
    expect(mainStoreSource).toMatch(/if \(accepted === user\)[\s\S]*acquiredNodeIds\.value[\s\S]*referralLink\.value/);
    expect(mainStoreSource).toMatch(/const referral = computed[\s\S]*link: referralLink\.value/);
    expect(mainStoreSource).toMatch(/lineageAction[\s\S]*data\?\.user[\s\S]*applySnapshot\(data\.user\)/);
    expect(mainStoreSource).toMatch(/data\?\.acquiredNodeId[\s\S]*new Set\(\[\.\.\.acquiredNodeIds\.value/);
    expect(mainStoreSource).toMatch(/const clearSessionState[\s\S]*leaderboardReadRevision \+= 1[\s\S]*notificationReadRevision \+= 1[\s\S]*snapshot\.value = null[\s\S]*acquiredNodeIds\.value = \[\][\s\S]*referralLink\.value = null[\s\S]*gardenPlacementRevision\.value = 0[\s\S]*leaderboard\.value = \{ league: null[\s\S]*notifications\.value = \[\]/);
    expect(mainStoreSource).toMatch(/snapshot\.value\.id[\s\S]*user\.id[\s\S]*clearSessionState\(\)/);
    expect(mainStoreSource.match(/clearSessionState\(\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(mainStoreSource).toMatch(/league = computed[\s\S]*POLLEN_LEAGUES\[0\]/);
    expect(mainStoreSource).toMatch(/licenseTarget: ECONOMY\.licenseReferralCount/);
    expect(mainStoreSource).toMatch(/usingDevelopmentSession\.value[\s\S]*developmentSession\.gameAction[\s\S]*applySnapshot\(developmentSession\.userSnapshot\(\)\)/);
    expect(mainStoreSource).toMatch(/developmentSession\.gameAction\(action, payload, id\)/);
    expect(mainStoreSource).toMatch(/usingDevelopmentSession\.value[\s\S]*developmentSession\.lineageAction[\s\S]*applySnapshot\(developmentSession\.userSnapshot\(\)\)/);
    expect(mainStoreSource).toMatch(/const accountId = \(\) => String\(profile\.value\?\.id \|\| ''\)[\s\S]*assertActionAccount[\s\S]*authenticated account changed/);
    for (const action of ['gameAction', 'lineageAction', 'marketAction', 'uploadPreview', 'markNotificationsRead', 'purchaseProduct']) {
      expect(mainStoreSource, `${action} should reject completion under another account`).toMatch(new RegExp(`const ${action} = async[\\s\\S]*?const actionAccountId = accountId\\(\\)[\\s\\S]*?assertActionAccount\\(actionAccountId\\)`));
    }
    expect(mainStoreSource).not.toMatch(/snapshot\.value = developmentSession\.snapshot/);
    expect(mainStoreSource).toMatch(/fetchLeaderboard[\s\S]*\+\+leaderboardReadRevision[\s\S]*revision === leaderboardReadRevision/);
    expect(mainStoreSource).toMatch(/fetchLeaderboard[\s\S]*leaderboardLoading\.value = true[\s\S]*leaderboardError\.value[\s\S]*revision === leaderboardReadRevision[\s\S]*leaderboardLoading\.value = false/);
    expect(mainStoreSource).toMatch(/fetchNotifications[\s\S]*\+\+notificationReadRevision[\s\S]*revision !== notificationReadRevision[\s\S]*new Map/);
    expect(mainStoreSource).toMatch(/fetchNotifications[\s\S]*notificationsLoading\.value = true[\s\S]*notificationsError\.value[\s\S]*revision === notificationReadRevision[\s\S]*notificationsLoading\.value = false/);
    expect(mainStoreSource).toMatch(/markNotificationsRead[\s\S]*notificationReadRevision \+= 1[\s\S]*notificationsLoading\.value = false[\s\S]*apiFetch\('\/api\/notifications'[\s\S]*notificationReadRevision \+= 1[\s\S]*notificationsLoading\.value = false[\s\S]*notificationsError\.value = ''/);
  });
});
