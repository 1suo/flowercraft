import { describe, expect, it } from 'vitest';
import headerSource from '../../src/components/layout/AppHeader.vue?raw';

describe('application header state copy', () => {
  it('labels account-wide notification and resource state truthfully', () => {
    expect(headerSource).toMatch(/snapshot\?\.unreadNotifications[\s\S]*unread notifications/);
    expect(headerSource).toMatch(/title: 'Resources'[\s\S]*growth\.remaining[\s\S]*seeds\.remaining[\s\S]*pollen/);
    expect(headerSource).not.toMatch(/unread garden notifications|title: 'Garden resources'/);
  });
});
