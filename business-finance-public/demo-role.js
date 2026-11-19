export const PREVIEW_ONLY = true;

const STUDENT_PROFILE = Object.freeze({
  mode: 'student',
  memberRole: 'member',
  memberId: 'DEMO-STUDENT-001',
  displayName: 'Jordan Sample',
  roleLabel: 'Student preview',
  canOpenAdmin: false
});

const ADMIN_PROFILE = Object.freeze({
  mode: 'admin',
  memberRole: 'admin',
  memberId: 'DEMO-ADMIN-001',
  displayName: 'Avery Sample',
  roleLabel: 'Admin preview',
  canOpenAdmin: true
});

export function resolveDemoRole(requestedRole) {
  const profile = requestedRole === 'admin' ? ADMIN_PROFILE : STUDENT_PROFILE;
  return { ...profile };
}

export function getDemoAdminRoster() {
  return [
    { member_id: 'DEMO-ADMIN-001', display_name: 'Avery Sample', member_role: 'admin', created_at: '2026-01-14T15:00:00.000Z' },
    { member_id: 'DEMO-STUDENT-001', display_name: 'Jordan Sample', member_role: 'member', created_at: '2026-02-03T15:00:00.000Z' },
    { member_id: 'DEMO-MEMBER-002', display_name: 'Taylor Sample', member_role: 'member', created_at: '2026-02-12T15:00:00.000Z' },
    { member_id: 'DEMO-OFFICER-003', display_name: 'Riley Example', member_role: 'officer', created_at: '2026-02-19T15:00:00.000Z' },
    { member_id: 'DEMO-TREASURER-004', display_name: 'Casey Demo', member_role: 'treasurer', created_at: '2026-03-02T15:00:00.000Z' }
  ];
}
