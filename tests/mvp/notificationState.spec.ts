import { describe, expect, it } from 'vitest';
import notificationApiSource from '../../api/notifications.ts?raw';

describe('notification state contract', () => {
  it('reports actual changes and revisions visible rollover state', () => {
    expect(notificationApiSource).toMatch(/let marked = 0[\s\S]*marked \+= 1/);
    expect(notificationApiSource).toMatch(/previousSyncAt = Number\(userDoc\.data\(\)\?\.lastSync\) \|\| now[\s\S]*previousSnapshot = userSnapshot\(userDoc\.data\(\) \|\| \{\}, previousSyncAt\)[\s\S]*sameUserSnapshotContent\(previousSnapshot, userSnapshot\(user, now\)\)[\s\S]*bumpUserRevision\(user\)/);
    expect(notificationApiSource).toMatch(/return \{ marked, user \}[\s\S]*marked: updated\.marked/);
    expect(notificationApiSource).not.toMatch(/marked: ids\.length/);
  });
});
