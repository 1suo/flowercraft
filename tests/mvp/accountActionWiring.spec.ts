import { describe, expect, it } from 'vitest';
import dailyTasksSource from '../../src/components/social/DailyTasks.vue?raw';
import referralSource from '../../src/components/social/ReferralProgram.vue?raw';
import notificationsSource from '../../src/components/social/Notifications.vue?raw';
import leaderboardSource from '../../src/components/social/Leaderboard.vue?raw';
import boostsSource from '../../src/components/market/BoostsSection.vue?raw';
import licenseGateSource from '../../src/components/layout/LicenseGate.vue?raw';
import mainStoreSource from '../../src/store/index.js?raw';
import paymentsSource from '../../api/payments.ts?raw';
import botSource from '../../api/bot.ts?raw';
import leaderboardApiSource from '../../api/leaderboard.ts?raw';

describe('account action contract wiring', () => {
  it('shares projected disabled states with every account action handler', () => {
    expect(dailyTasksSource).toMatch(/projectAccountActions[\s\S]*actions\.value\.claimTask\.enabled/);
    expect(dailyTasksSource).toMatch(/gameAction\('claimTask', \{ taskId: store\.task\.current\.id \}\)/);
    expect(referralSource).toMatch(/projectAccountActions[\s\S]*actions\.value\.claimDaily\.enabled[\s\S]*actions\.value\.shareReferral\.enabled/);
    expect(notificationsSource).toMatch(/projectAccountActions[\s\S]*actions\.value\.markNotifications\.enabled/);
    expect(notificationsSource).toMatch(/actions\.value\.loadNotifications\.enabled/);
    expect(leaderboardSource).toMatch(/projectAccountActions[\s\S]*actions\.value\[action\]\.enabled/);
    expect(leaderboardSource).toMatch(/previousLeaderboard[\s\S]*nextLeaderboard/);
    expect(boostsSource).toMatch(/projectAccountActions[\s\S]*productAction\(id\)\.enabled/);
    expect(boostsSource).toMatch(/import \{ PURCHASE_PRODUCTS \}[\s\S]*const products = PURCHASE_PRODUCTS/);
    expect(licenseGateSource).toMatch(/projectAccountActions[\s\S]*actions\.value\.buyLicense\.enabled/);
    expect(licenseGateSource).toMatch(/PRODUCTS\.license\.stars\.toLocaleString\(\)/);
    expect(licenseGateSource).toMatch(/PRODUCTS\.license\.description/);
    expect(licenseGateSource).toMatch(/ECONOMY\.licenseReferralCount[\s\S]*ECONOMY\.qualifiedReferralGenerations/);
    expect(licenseGateSource).not.toMatch(/invite five growers|accept ten generations/);
    expect(mainStoreSource).toMatch(/paymentsAvailable[\s\S]*openInvoice\.isAvailable/);
    expect(mainStoreSource).toMatch(/sharingAvailable[\s\S]*shareURL\.isAvailable/);
    expect(mainStoreSource).toMatch(/purchaseProduct[\s\S]*if \(!paymentsAvailable\.value\)[\s\S]*apiFetch\('\/api\/payments'/);
    expect(mainStoreSource).toMatch(/shareReferral[\s\S]*if \(!sharingAvailable\.value\)[\s\S]*shareURL\(/);
    expect(paymentsSource).toMatch(/product\.license[\s\S]*rollUserRecord\(userDoc\.data\(\) \|\| \{\}\)\.license\.active[\s\S]*license_active/);
    expect(botSource).toMatch(/pre_checkout_query[\s\S]*licenseAlreadyActive[\s\S]*!licenseAlreadyActive/);
  });

  it('ranks leaderboard pages by authoritative pollen without repeating the highlighted five', () => {
    expect(leaderboardApiSource).toMatch(/orderBy\('pollen', 'desc'\)/);
    expect(leaderboardApiSource).toMatch(/leaderCount = 5[\s\S]*pageOffset = leaderCount \+ \(page - 1\) \* pageSize/);
    expect(leaderboardApiSource).toMatch(/baseQuery\.offset\(pageOffset\)[\s\S]*publicPlayer\(doc, pageOffset \+ index \+ 1/);
  });
});
