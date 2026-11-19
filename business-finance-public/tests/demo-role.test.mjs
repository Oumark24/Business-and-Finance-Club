import assert from 'node:assert/strict';
import { test } from 'node:test';

let roleApi = {};
try {
  roleApi = await import('../demo-role.js');
} catch {
  // Missing implementation is reported by the behavior assertions below.
}

const { PREVIEW_ONLY, resolveDemoRole } = roleApi;

test('admin mode resolves to a fictional admin profile and enables only the preview admin surface', () => {
  assert.equal(typeof resolveDemoRole, 'function', 'demo-role.js must export resolveDemoRole');
  assert.deepEqual(resolveDemoRole('admin'), {
    mode: 'admin',
    memberRole: 'admin',
    memberId: 'DEMO-ADMIN-001',
    displayName: 'Avery Sample',
    roleLabel: 'Admin preview',
    canOpenAdmin: true
  });
});

test('student mode resolves to a fictional member without admin access', () => {
  assert.equal(typeof resolveDemoRole, 'function', 'demo-role.js must export resolveDemoRole');
  assert.deepEqual(resolveDemoRole('student'), {
    mode: 'student',
    memberRole: 'member',
    memberId: 'DEMO-STUDENT-001',
    displayName: 'Jordan Sample',
    roleLabel: 'Student preview',
    canOpenAdmin: false
  });
});

test('unknown role requests fail closed to the fictional student preview', () => {
  assert.equal(typeof resolveDemoRole, 'function', 'demo-role.js must export resolveDemoRole');
  assert.deepEqual(resolveDemoRole('owner'), {
    mode: 'student',
    memberRole: 'member',
    memberId: 'DEMO-STUDENT-001',
    displayName: 'Jordan Sample',
    roleLabel: 'Student preview',
    canOpenAdmin: false
  });
});

test('the public-preview build is explicitly marked local-only with no backend access', () => {
  assert.equal(PREVIEW_ONLY, true, 'demo-role.js must mark this bundle as a standalone local preview');
});
