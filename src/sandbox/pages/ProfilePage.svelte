<script>
  import PageHeading from '../components/PageHeading.svelte';

  let { identity } = $props();
</script>

<section class="portal-page" aria-labelledby="profile-heading">
  <PageHeading
    id="profile-heading"
    kicker="Account · MHS ORBS"
    title="My Profile"
    subtitle="Your member identity and current school-economy membership."
    status={identity.role}
  />

  <section class="panel" aria-label="Member identity">
    <dl class="snapshot-grid">
      <dt>Alias</dt>
      <dd>{identity.alias}</dd>
      <dt>Role</dt>
      <dd>{identity.role}</dd>
      <dt>Membership</dt>
      <dd>{identity.membershipStatus ?? 'active'}</dd>
    </dl>
  </section>

  <p class="status-box">
    Your personal financial records are private. School access and business permissions are managed separately from this profile.
  </p>
</section>
