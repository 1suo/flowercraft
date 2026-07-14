import { describe, expect, it } from 'vitest';
import appSource from '../../src/App.vue?raw';
import headerSource from '../../src/components/layout/AppHeader.vue?raw';

describe('application header state copy', () => {
  it('labels account-wide notification and resource state truthfully', () => {
    expect(headerSource).toMatch(/snapshot\?\.unreadNotifications[\s\S]*unread notifications/);
    expect(headerSource).toMatch(/title: 'Resources'[\s\S]*growth\.remaining[\s\S]*seeds\.remaining[\s\S]*pollen/);
    expect(headerSource).not.toMatch(/unread garden notifications|title: 'Garden resources'/);
  });

  it('labels Chain data at its actual wallet scope', () => {
    expect(appSource).toMatch(/case 'chain':[\s\S]*Wallet-scoped on-chain lineage graph/);
    expect(appSource).not.toMatch(/Global on-chain lineage graph/);
  });
});
