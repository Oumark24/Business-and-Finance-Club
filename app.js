    import { createClient } from '@supabase/supabase-js';
    import { ArrowLeftRight, ArrowRightLeft, ChartNoAxesCombined, createIcons } from 'lucide';
    import { mountPageRouter, pageFromUrl, urlWithPage } from './src/lib/page-routes.js';
    import { createFinancialRequestIds } from './src/lib/financial-request-ids.js';

    const SUPABASE_URL = 'https://ufmrdfymocbpvqmkhooi.supabase.co';
    // Publishable key: safe for a browser when RLS is configured.
    const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_kMAGzpzTNqKhPZKfiotoUw_lA1uclfA';
    const authRedirectUrl = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    const authHashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const authQueryParams = new URLSearchParams(window.location.search);
    const initialAuthFlow = authHashParams.get('type') || authQueryParams.get('type') || '';
    const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    const $ = (id) => document.getElementById(id);
    const state = {
      session: null, member: null, accounts: [], balances: new Map(), loadId: 0,
      marketAssets: [], quoteBySymbol: new Map(), positions: [], recentTrades: [], tradeFeeBps: 50,
      proposals: [], savingsGoals: [], editingGoalId: null, adminMembers: [], adminActivePanel: 'overview',
      passwordSetupRequired: ['invite', 'recovery'].includes(initialAuthFlow), passwordSetupSubmitting: false,
      adminClaimRequired: false
    };
    let requestStorage = null;
    let browserCrypto = null;
    try { requestStorage = window.sessionStorage; } catch { /* Storage can be blocked by the browser. */ }
    try { browserCrypto = window.crypto; } catch { /* Web Crypto may be unavailable in restricted contexts. */ }
    const financialRequestIds = createFinancialRequestIds({ storage: requestStorage, crypto: browserCrypto });
    const inFlightFinancialOperations = new Set();
    const accountName = { wallet: 'Wallet', savings: 'Savings' };
    const memberRoles = [
      { value: 'member', label: 'Member' },
      { value: 'officer', label: 'Officer' },
      { value: 'treasurer', label: 'Treasurer' },
      { value: 'admin', label: 'Admin' }
    ];
    const roleLabel = Object.fromEntries(memberRoles.map((role) => [role.value, role.label]));
    const portalPageNames = new Set(['overview', 'savings', 'investing', 'business', 'activity', 'profile', 'admin', 'look-studio']);
    let activePortalPage = 'overview';
    let pendingPortalPage = pageFromUrl(window.location.href);
    let portalAccessResolved = false;
    let signupStep = 1;

    function setMobileNav(open, { restoreFocus = false } = {}) {
      const nav = $('portal-nav');
      const toggle = $('nav-toggle');
      const bottomNav = $('mobile-bottom-nav');
      const wasOpen = nav.dataset.open === 'true';
      const isMobile = window.matchMedia('(max-width: 760px)').matches;
      const isOpen = Boolean(open && isMobile && !$('portal-view').hidden);
      nav.dataset.open = String(isOpen);
      toggle.setAttribute('aria-expanded', String(isOpen));
      toggle.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
      $('nav-backdrop').hidden = !isOpen;
      document.body.classList.toggle('menu-open', isOpen);
      if (bottomNav) {
        if (isOpen) {
          bottomNav.setAttribute('inert', '');
          bottomNav.setAttribute('aria-hidden', 'true');
        } else {
          bottomNav.removeAttribute('inert');
          bottomNav.removeAttribute('aria-hidden');
        }
      }
      document.querySelectorAll('#portal-view > .portal-page, #portal-status').forEach((region) => {
        if (isOpen) {
          region.setAttribute('inert', '');
          region.setAttribute('aria-hidden', 'true');
        } else {
          region.removeAttribute('inert');
          region.removeAttribute('aria-hidden');
        }
      });
      if (isMobile && !isOpen) {
        nav.setAttribute('inert', '');
        nav.setAttribute('aria-hidden', 'true');
      } else {
        nav.removeAttribute('inert');
        nav.removeAttribute('aria-hidden');
      }
      if (isOpen && !wasOpen) {
        requestAnimationFrame(() => nav.querySelector('button[data-portal-target]:not([hidden])')?.focus({ preventScroll: true }));
      } else if (!isOpen && wasOpen && restoreFocus && !toggle.hidden) {
        toggle.focus({ preventScroll: true });
      }
    }
    function showPortalPage(page = 'overview', { preservePending = false } = {}) {
      const menuWasOpen = $('portal-nav').dataset.open === 'true';
      const requested = portalPageNames.has(page) ? page : 'overview';
      if (!preservePending) pendingPortalPage = requested;
      const navItems = [...document.querySelectorAll(`[data-portal-target="${requested}"]`)];
      const hasVisibleTarget = navItems.some((button) => !button.hidden);
      const target = !portalAccessResolved ? 'overview' : hasVisibleTarget ? requested : 'overview';
      activePortalPage = target;
      if (portalAccessResolved) {
        pendingPortalPage = target;
        if (pageFromUrl(window.location.href) !== target) {
          window.history.replaceState({ page: target }, '', urlWithPage(window.location.href, target));
        }
      }
      document.querySelectorAll('[data-portal-page]').forEach((view) => {
        view.hidden = view.dataset.portalPage !== target;
      });
      document.querySelectorAll('[data-portal-target]').forEach((button) => {
        if (button.dataset.portalTarget === target) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
      document.documentElement.dataset.currentPage = target;
      window.dispatchEvent(new window.CustomEvent('mh-orbs:page-change', { detail: { page: target } }));
      setMobileNav(false);
      if (menuWasOpen && !$('portal-view').hidden) {
        const destination = document.querySelector(`[data-portal-page="${target}"]`);
        const heading = destination?.querySelector('h1, h2') || destination;
        if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading?.focus();
      }
    }
    function setPortalNavigation(memberActive, isAdmin = false) {
      document.querySelectorAll('[data-member-only]').forEach((button) => { button.hidden = !memberActive; });
      document.querySelectorAll('[data-member-nav-group]').forEach((group) => { group.hidden = !memberActive; });
      const adminNavGroup = $('admin-nav-group');
      if (adminNavGroup) adminNavGroup.hidden = !memberActive || !isAdmin;
      $('admin-nav-tab').hidden = !memberActive || !isAdmin;
      if (portalAccessResolved && ((!memberActive && !['overview', 'profile'].includes(activePortalPage)) || (!isAdmin && activePortalPage === 'admin'))) {
        showPortalPage('overview');
      }
    }
    function setSignupStep(step) {
      signupStep = step === 2 ? 2 : 1;
      $('signup-step-one').hidden = signupStep !== 1;
      $('signup-step-two').hidden = signupStep !== 2;
      $('signup-progress-bar').style.width = signupStep === 1 ? '50%' : '100%';
      $('signup-step-copy').textContent = signupStep === 1 ? 'Step 1 of 2 · Your profile' : 'Step 2 of 2 · Secure access';
    }
    function validateSignupProfile() {
      const name = $('signup-name');
      const email = $('signup-email');
      if (!name.value.trim()) {
        setMessage('signup-message', 'Enter your display name to continue.', 'error');
        name.focus();
        return false;
      }
      for (const field of [name, email, $('signup-role')]) {
        if (!field.checkValidity()) { field.reportValidity(); return false; }
      }
      setMessage('signup-message', '');
      return true;
    }

    function setMessage(id, message, kind = '') {
      const node = $(id);
      node.textContent = message;
      node.className = `form-message${kind ? ` ${kind}` : ''}`;
    }
    function setBusy(button, busy, label) {
      button.disabled = busy;
      button.innerHTML = busy ? `<span class="spin" aria-hidden="true"></span> ${label}` : label;
    }
    function setViews(authenticated) {
      $('auth-view').hidden = authenticated;
      $('portal-view').hidden = !authenticated;
      $('user-area').hidden = !authenticated;
      $('nav-toggle').hidden = !authenticated;
      if (!authenticated) {
        setPortalNavigation(false, false);
        showPortalPage('overview', { preservePending: true });
      } else {
        showPortalPage(activePortalPage, { preservePending: true });
      }
    }
    function showPasswordSetup(session) {
      if (!session) return;
      state.session = session;
      setViews(false);
      $('login-card').hidden = true;
      const wasHidden = $('password-setup-card').hidden;
      $('password-setup-card').hidden = false;
      $('initial-admin-claim-card').hidden = true;
      if (wasHidden) {
        setMessage('password-setup-message', '');
        $('new-password').value = '';
        $('confirm-password').value = '';
        $('new-password').focus();
      }
    }
    function clearAuthCallbackFromUrl() {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.hash = '';
      ['type', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'token_hash'].forEach((key) => cleanUrl.searchParams.delete(key));
      window.history.replaceState({}, document.title, `${cleanUrl.pathname}${cleanUrl.search}`);
    }
    function showInitialAdminClaim(session) {
      if (!session) return;
      state.session = session;
      setViews(false);
      $('login-card').hidden = true;
      $('password-setup-card').hidden = true;
      const wasHidden = $('initial-admin-claim-card').hidden;
      $('initial-admin-claim-card').hidden = false;
      if (wasHidden) {
        setMessage('initial-admin-claim-message', '');
        $('admin-bootstrap-code').value = '';
        $('admin-bootstrap-code').focus();
      }
    }
    function setPortalLabels() {
      $('economy-label').textContent = 'Simulated economy';
      $('signout-button').textContent = 'Sign out';
      $('portal-summary').textContent = 'Your balances and activity come from the club ledger.';
      $('wallet-actions-help').textContent = 'All writes are validated by the database';
      $('wallet-label').textContent = 'Wallet · Available';
      $('wallet-caption').textContent = 'Simulated orbs for sending and spending';
      $('savings-label').textContent = 'Savings';
      $('savings-caption').textContent = 'A separate club-ledger account';
      $('transfer-intro').textContent = 'Transfers are immediate. Confirm the member ID and amount; you cannot send more than your wallet balance.';
      $('recipient-help').textContent = 'Ask the member to copy their ID from Profile, under Member ID, and send it to you. Share IDs only within your club.';
      $('move-intro').textContent = 'A move changes where your orbs are held, not your total balance.';
      $('goal-list-intro').textContent = 'Progress uses your ledger-derived savings balance, not a goal-editable amount. Each member can see and manage only their own goals.';
      $('trade-intro').textContent = "Whole shares only. The database chooses the fixture price, applies your club's fee, and checks your wallet or shares.";
      $('positions-intro').textContent = 'Only your own positions are visible to this account.';
      $('trades-intro').textContent = 'Trade history records the synthetic fixture price and the club-configured fee.';
      $('goal-section-note').textContent = 'Personal targets · Private to you';
      $('membership-title').textContent = 'Your membership';
      $('member-profile-intro').textContent = 'Share your member ID only with club members who need to send you orbs.';
      $('account-access-value').textContent = 'Verified member';
      $('copy-id').textContent = 'Copy';
      $('activity-title').textContent = 'Ledger entries';
      $('transfer-title').textContent = 'Send orbs to a member';
      $('move-title').textContent = 'Move between accounts';
      $('transfer-button').textContent = 'Send orbs now';
      $('move-button').textContent = 'Move orbs';
      $('trade-button').textContent = 'Review and record trade';
      $('proposal-button').textContent = 'Submit for review';
      $('recipient-id').placeholder = 'UUID from the recipient';
      $('market-disclaimer').textContent = 'Classroom simulation only: no real companies, live market data, brokerage, bank connection, cash, or real-money trade is involved. Quotes are fixed synthetic fixtures until changed by a trusted database operator.';
      $('proposal-disclaimer').textContent = 'Proposal intake only: no budgets, payments, inventory, marketplace listings, or business launch are part of this step. A club leader must review proposals separately.';
      $('proposal-intro').textContent = 'Share the customer need, your offering, and first steps. A submission asks for later club-leader review; it does not create a business or spend or move orbs.';
      $('proposal-list-intro').textContent = 'Only your own proposals are shown. Status starts at “Submitted”; review and status changes are not available in this student portal yet.';
    }
    function formatOrbs(value) {
      const cents = Number(value ?? 0);
      if (!Number.isSafeInteger(cents)) return '—';
      const sign = cents < 0 ? '−' : '';
      const abs = Math.abs(cents);
      return `◈${sign}${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
    }
    function parseCents(value) {
      const text = String(value ?? '').trim();
      if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a positive amount with no more than two decimal places.');
      const [whole, fraction = ''] = text.split('.');
      const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
      if (cents <= 0n || cents > 9007199254740991n) throw new Error('Enter an amount greater than zero and within the supported range.');
      return Number(cents);
    }
    function parseShares(value) {
      const text = String(value ?? '').trim();
      if (!/^[1-9]\d{0,6}$/.test(text)) throw new Error('Enter a whole-share quantity from 1 to 1,000,000.');
      const shares = Number(text);
      if (!Number.isSafeInteger(shares) || shares > 1000000) throw new Error('Enter a whole-share quantity from 1 to 1,000,000.');
      return shares;
    }
    function initials(value) {
      return String(value || 'M').trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || 'M';
    }
    function friendlyError(error) {
      const raw = String(error?.message || error || '');
      if (raw.includes('insufficient_funds')) return 'There are not enough orbs in the source account.';
      if (raw.includes('insufficient_shares')) return 'You do not own enough shares to sell that quantity.';
      if (raw.includes('duplicate_request')) return 'This request was already processed. Your balances and positions have been refreshed.';
      if (raw.includes('recipient_not_in_club')) return 'That member ID is not active in your club.';
      if (raw.includes('self_transfer')) return 'You cannot send orbs to your own account.';
      if (raw.includes('member_accounts_not_provisioned') || raw.includes('wallet_not_provisioned')) return 'Your account is not fully set up yet. Please contact a club officer.';
      if (raw.includes('no_membership')) return 'Your club membership is not active yet. Please contact a club officer.';
      if (raw.includes('invalid_quantity')) return 'Enter a valid whole-share quantity between 1 and 1,000,000.';
      if (raw.includes('invalid_direction') || raw.includes('invalid_amount')) return 'Check the direction and amount, then try again.';
      if (raw.includes('invalid_side')) return 'Choose Buy or Sell.';
      if (raw.includes('invalid_symbol') || raw.includes('symbol_not_available')) return 'That fictional classroom asset is not available.';
      if (raw.includes('fee_exceeds_proceeds')) return 'The configured fee is too high for this tiny trade. Choose a larger order or contact a club officer.';
      if (raw.includes('recipient_wallet_not_provisioned')) return 'The recipient does not have a wallet set up yet. Please contact a club officer.';
      if (raw.includes('invalid_business_name')) return 'Enter a business name between 2 and 80 characters.';
      if (raw.includes('invalid_proposal_category')) return 'Choose a valid business category.';
      if (raw.includes('invalid_problem_statement')) return 'Describe the customer need in 20 to 1,000 characters.';
      if (raw.includes('invalid_proposal_offering')) return 'Describe the product or service in 20 to 1,200 characters.';
      if (raw.includes('invalid_operating_plan')) return 'Describe the first steps in 20 to 1,500 characters.';
      if (raw.includes('admin_required')) return 'Only a current club admin can manage member roles.';
      if (raw.includes('self_role_change')) return 'You cannot change your own role.';
      if (raw.includes('last_admin')) return 'The club must keep at least one admin.';
      if (raw.includes('member_not_in_club')) return 'That member is not in your club.';
      if (raw.includes('invalid_member_role')) return 'Choose a valid club role and try again.';
      return 'That action could not be completed. Please refresh and try again, or contact a club officer.';
    }
    const activityIconNames = Object.freeze({
      move: 'arrow-left-right',
      trade: 'chart-no-axes-combined',
      transfer: 'arrow-right-left'
    });
    const activityLucideIcons = { ArrowLeftRight, ArrowRightLeft, ChartNoAxesCombined };
    function setActivityIcon(node, kind) {
      node.setAttribute('aria-hidden', 'true');
      const icon = document.createElement('i');
      icon.setAttribute('data-lucide', activityIconNames[kind] || activityIconNames.transfer);
      node.replaceChildren(icon);
      createIcons({ icons: activityLucideIcons, attrs: { 'stroke-width': '1.8' } });
    }
    function showSignedOut() {
      state.session = null; state.member = null; state.accounts = []; state.balances.clear(); state.loadId++;
      state.passwordSetupRequired = false; state.passwordSetupSubmitting = false;
      state.adminClaimRequired = false;
      setSignupStep(1);
      $('login-title').textContent = 'Sign in to MH Orbs';
      $('login-intro').textContent = 'Sign in with the email and password you used to create your account.';
      $('auth-view').classList.remove('signup-mode');
      state.marketAssets = []; state.quoteBySymbol.clear(); state.positions = []; state.recentTrades = [];
      state.proposals = [];
      state.savingsGoals = []; state.editingGoalId = null;
      state.adminMembers = []; state.adminActivePanel = 'overview';
      resetAdminView('Sign in to view the admin roster.');
      portalAccessResolved = true;
      pendingPortalPage = 'overview';
      activePortalPage = 'overview';
      $('savings-goals-view').hidden = true;
      $('admin-tools-view').hidden = true;
      $('admin-member-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Sign in to view club members.' }));
      $('savings-goal-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Sign in to manage your goals.' }));
      resetSavingsGoalForm();
      $('login-card').hidden = false;
      $('password-setup-card').hidden = true;
      $('initial-admin-claim-card').hidden = true;
      $('login-form').hidden = false;
      $('signup-form').hidden = true;
      $('signup-form').reset();
      $('password-setup-form').reset();
      $('initial-admin-claim-form').reset();
      setViews(false);
      setPortalLabels();
      $('user-email').textContent = '';
      $('user-avatar').textContent = 'M';
      $('login-password').value = '';
      setMessage('login-message', '');
      setMessage('signup-message', '');
      setMessage('password-setup-message', '');
      setMessage('initial-admin-claim-message', '');
    }

    async function routeAuthenticatedUser(session) {
      if (!session) { showSignedOut(); return; }
      state.session = session;
      if (state.passwordSetupRequired) { showPasswordSetup(session); return; }
      const requestedAdmin = session.user?.user_metadata?.requested_role === 'admin';
      if (requestedAdmin) {
        const { data: member, error } = await supabase
          .from('members')
          .select('role')
          .eq('id', session.user.id)
          .maybeSingle();
        if (error) throw error;
        if (member?.role !== 'admin') {
          state.adminClaimRequired = true;
          showInitialAdminClaim(session);
          return;
        }
      }
      state.adminClaimRequired = false;
      await loadPortal(session);
    }

    async function loadPortal(session) {
      const thisLoad = ++state.loadId;
      state.session = session;
      portalAccessResolved = false;
      pendingPortalPage = pageFromUrl(window.location.href);
      resetAdminView('Loading roster…');
      setPortalLabels();
      state.proposals = [];
      state.savingsGoals = [];
      resetSavingsGoalForm();
      $('savings-goal-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Loading your savings goals…' }));
      $('savings-goals-view').hidden = true;
      $('admin-tools-view').hidden = true;
      state.adminMembers = [];
      $('admin-member-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Loading club members…' }));
      $('admin-roster-meta').textContent = 'Loading roster…';
      showAdminPanel('overview');
      $('proposals-view').hidden = true;
      $('proposal-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Loading your proposals…' }));
      if (!state.member) setPortalNavigation(false, false);
      setViews(true);
      $('user-email').textContent = session.user.email || '';
      $('user-avatar').textContent = initials(session.user.email || 'Member');
      $('member-name').textContent = state.member?.display_name || 'member';
      $('activity-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Loading your recent activity…' }));
      $('portal-status').className = 'status-box';
      $('portal-status').textContent = 'Loading your verified club profile…';

      const { data: member, error: memberError } = await supabase
        .from('members').select('id,club_id,display_name,role').eq('id', session.user.id).maybeSingle();
      if (thisLoad !== state.loadId) return;
      if (memberError) throw memberError;
      if (!member) {
        state.member = null; state.accounts = [];
        portalAccessResolved = true;
        pendingPortalPage = 'overview';
        setPortalNavigation(false, false);
        showPortalPage('overview');
        $('proposals-view').hidden = true;
        $('member-name').textContent = 'member';
        $('activity-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No activity is available until your membership is activated.' }));
        $('wallet-balance').textContent = '—'; $('savings-balance').textContent = '—';
        $('transfer-button').disabled = true; $('move-button').disabled = true; $('trade-button').disabled = true;
        $('investing-view').hidden = true;
        $('savings-goals-view').hidden = true;
        $('admin-tools-view').hidden = true;
        $('portal-status').className = 'status-box error';
        $('portal-status').textContent = 'Your sign-in works, but verified membership setup is not complete. Refresh once; contact a club administrator if this message remains.';
        $('profile-name').textContent = 'Not provisioned'; $('profile-role').textContent = '—'; $('profile-id').textContent = '—';
        $('account-access-value').textContent = 'Signed in · membership not linked';
        return;
      }

      state.member = member;
      portalAccessResolved = true;
      setPortalNavigation(true, member.role === 'admin');
      showPortalPage(pendingPortalPage);
      if (member.role === 'admin') showAdminPanel(state.adminActivePanel);
      else resetAdminView('Admin roster is available to club admins only.');
      $('investing-view').hidden = false;
      $('proposals-view').hidden = false;
      $('savings-goals-view').hidden = false;
      $('member-name').textContent = member.display_name;
      $('profile-name').textContent = member.display_name;
      $('profile-role').textContent = member.role;
      $('profile-id').textContent = member.id;
      $('role-pill').textContent = member.role;
      const { data: club, error: clubError } = await supabase.from('clubs').select('name,trade_fee_bps').eq('id', member.club_id).maybeSingle();
      if (thisLoad !== state.loadId) return;
      if (clubError) throw clubError;
      $('club-label').textContent = club?.name || 'Business & Finance Club';
      state.tradeFeeBps = Number.isInteger(Number(club?.trade_fee_bps)) ? Number(club.trade_fee_bps) : 50;

      const { data: accounts, error: accountsError } = await supabase
        .from('accounts').select('id,kind').eq('member_id', member.id).limit(5);
      if (thisLoad !== state.loadId) return;
      if (accountsError) throw accountsError;
      state.accounts = accounts || [];
      const accountIds = state.accounts.map((account) => account.id);
      const { data: balances, error: balancesError } = accountIds.length
        ? await supabase.from('v_balances').select('account_id,balance_cents').in('account_id', accountIds).limit(5)
        : { data: [], error: null };
      if (thisLoad !== state.loadId) return;
      if (balancesError) throw balancesError;
      state.balances = new Map((balances || []).map((row) => [row.account_id, Number(row.balance_cents)]));
      const wallet = state.accounts.find((account) => account.kind === 'wallet');
      const savings = state.accounts.find((account) => account.kind === 'savings');
      $('wallet-balance').textContent = wallet ? formatOrbs(state.balances.get(wallet.id) ?? 0) : '—';
      $('savings-balance').textContent = savings ? formatOrbs(state.balances.get(savings.id) ?? 0) : '—';
      const ready = Boolean(wallet && savings);
      $('transfer-button').disabled = !wallet;
      $('move-button').disabled = !ready;
      $('portal-status').className = ready ? 'status-box' : 'status-box error';
      $('portal-status').textContent = ready
        ? 'Balances are simulated club units, not real money. Transfers, moves, and simulated trades are validated atomically by the database.'
        : 'Your profile is active, but a wallet and savings account still need to be provisioned by a club officer.';
      await loadMarket(thisLoad);
      await loadActivity(accountIds, thisLoad);
      await loadProposals(thisLoad);
      await loadSavingsGoals(thisLoad);
      if (member.role === 'admin') {
        $('admin-tools-view').hidden = false;
        try { await loadAdminMembers(thisLoad); }
        catch (error) { setMessage('admin-role-message', friendlyError(error), 'error'); }
      } else {
        $('admin-tools-view').hidden = true;
      }
    }

    function showAdminPanel(panelName = 'overview') {
      if (!state.member || state.member.role !== 'admin') return;
      const allowed = new Set(['overview', 'members', 'modules', 'settings']);
      const selected = allowed.has(panelName) ? panelName : 'overview';
      state.adminActivePanel = selected;
      document.querySelectorAll('[data-admin-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.adminPanel !== selected;
      });
      document.querySelectorAll('[data-admin-target]').forEach((tab) => {
        const active = tab.dataset.adminTarget === selected;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
      });
    }

    function resetAdminView(rosterMessage = 'Sign in to view the admin roster.') {
      state.adminMembers = [];
      state.adminActivePanel = 'overview';
      ['admin-count-members', 'admin-count-admins', 'admin-count-officers', 'admin-count-treasurers'].forEach((id) => { $(id).textContent = '—'; });
      $('admin-member-search').value = '';
      $('admin-role-filter').value = 'all';
      $('admin-roster-meta').textContent = rosterMessage;
      $('admin-member-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: rosterMessage }));
      setMessage('admin-role-message', '');
      document.querySelectorAll('[data-admin-panel]').forEach((panel) => { panel.hidden = panel.dataset.adminPanel !== 'overview'; });
      document.querySelectorAll('[data-admin-target]').forEach((tab) => {
        const active = tab.dataset.adminTarget === 'overview';
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
      });
    }

    function renderAdminSummary() {
      const counts = { member: 0, officer: 0, treasurer: 0, admin: 0 };
      for (const member of state.adminMembers) {
        if (Object.hasOwn(counts, member.member_role)) counts[member.member_role]++;
      }
      $('admin-count-members').textContent = String(state.adminMembers.length);
      $('admin-count-admins').textContent = String(counts.admin);
      $('admin-count-officers').textContent = String(counts.officer);
      $('admin-count-treasurers').textContent = String(counts.treasurer);
    }

    function renderAdminMemberList() {
      const list = $('admin-member-list');
      const search = $('admin-member-search').value.trim().toLocaleLowerCase();
      const roleFilter = $('admin-role-filter').value;
      const filtered = state.adminMembers.filter((member) => {
        const role = String(member.member_role || '');
        const matchesRole = roleFilter === 'all' || role === roleFilter;
        const searchable = `${member.display_name || ''} ${member.member_id || ''} ${roleLabel[role] || role}`.toLocaleLowerCase();
        return matchesRole && (!search || searchable.includes(search));
      });
      $('admin-roster-meta').textContent = `Showing ${filtered.length} of ${state.adminMembers.length} members · Name, ID, role, and join date only`;
      if (!state.adminMembers.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No club members were returned.' }));
        return;
      }
      if (!filtered.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No members match those filters.' }));
        return;
      }

      const fragment = document.createDocumentFragment();
      for (const member of filtered) {
        const isSelf = member.member_id === state.member.id;
        const row = document.createElement('div');
        row.className = 'admin-member-row';
        row.dataset.self = String(isSelf);
        const info = document.createElement('div');
        info.className = 'admin-member-info';
        const name = document.createElement('strong');
        name.textContent = `${member.display_name || 'Member'}${isSelf ? ' (you)' : ''}`;
        const detail = document.createElement('span');
        const joinedAt = member.created_at ? new Date(member.created_at) : null;
        const joined = joinedAt && !Number.isNaN(joinedAt.valueOf())
          ? `Joined ${joinedAt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`
          : 'Join date unavailable';
        detail.textContent = `Member ID: ${member.member_id} · ${joined}`;
        const badge = document.createElement('span');
        badge.className = 'admin-member-role';
        badge.textContent = roleLabel[member.member_role] || member.member_role;
        info.append(name, detail, badge);

        const controls = document.createElement('div');
        controls.className = 'admin-member-controls';
        const select = document.createElement('select');
        select.className = 'control';
        select.setAttribute('aria-label', `Role for ${member.display_name || 'member'}`);
        select.dataset.currentRole = member.member_role;
        for (const role of memberRoles) {
          const option = document.createElement('option');
          option.value = role.value;
          option.textContent = role.label;
          select.append(option);
        }
        select.value = member.member_role;
        const save = document.createElement('button');
        save.className = 'btn btn-secondary';
        save.type = 'button';
        save.textContent = isSelf ? 'Your role' : 'Save role';
        save.dataset.memberId = member.member_id;
        save.disabled = isSelf;
        select.disabled = isSelf;
        controls.append(select, save);
        row.append(info, controls);
        fragment.append(row);
      }
      list.replaceChildren(fragment);
    }

    async function loadAdminMembers(loadId = state.loadId) {
      if (!state.member || state.member.role !== 'admin') return;
      const list = $('admin-member-list');
      list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Loading club members…' }));
      $('admin-roster-meta').textContent = 'Loading roster…';
      setMessage('admin-role-message', '');
      const { data, error } = await supabase.rpc('rpc_admin_list_members');
      if (loadId !== state.loadId) return;
      if (error) throw error;
      state.adminMembers = data || [];
      renderAdminSummary();
      renderAdminMemberList();
    }

    async function loadActivity(accountIds, loadId = state.loadId) {
      const list = $('activity-list');
      if (!state.member || !accountIds.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No ledger activity yet.' }));
        return;
      }
      const { data: entries, error } = await supabase.from('ledger_entries')
        .select('id,kind,memo,occurred_at').order('occurred_at', { ascending: false }).limit(8);
      if (loadId !== state.loadId) return;
      if (error) throw error;
      if (!entries?.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No ledger activity yet.' }));
        return;
      }
      const { data: legs, error: legsError } = await supabase.from('ledger_legs')
        .select('entry_id,account_id,delta_cents').in('account_id', accountIds).in('entry_id', entries.map((entry) => entry.id)).limit(16);
      if (loadId !== state.loadId) return;
      if (legsError) throw legsError;
      const byEntry = new Map();
      for (const leg of legs || []) {
        const listForEntry = byEntry.get(leg.entry_id) || [];
        listForEntry.push(Number(leg.delta_cents));
        byEntry.set(leg.entry_id, listForEntry);
      }
      const fragment = document.createDocumentFragment();
      for (const entry of entries) {
        const ownLegs = byEntry.get(entry.id) || [];
        const move = entry.kind === 'move';
        const trade = entry.kind === 'trade';
        const amount = move ? Math.max(0, ...ownLegs.map(Math.abs)) : ownLegs.reduce((sum, cents) => sum + cents, 0);
        const row = document.createElement('div'); row.className = 'activity-row';
        const icon = document.createElement('div'); icon.className = 'activity-icon'; setActivityIcon(icon, move ? 'move' : trade ? 'trade' : 'transfer');
        const detail = document.createElement('div'); detail.className = 'activity-detail';
        const title = document.createElement('div'); title.className = 'activity-title'; title.textContent = entry.memo || (move ? 'Account move' : trade ? 'Simulated investment trade' : 'Member transfer');
        const meta = document.createElement('div'); meta.className = 'activity-meta';
        const date = new Date(entry.occurred_at);
        const activityType = move ? 'Account move' : trade ? 'Simulated trade' : 'Transfer';
        meta.textContent = `${activityType} · ${Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}`;
        const value = document.createElement('div'); value.className = `activity-amount ${amount >= 0 ? 'positive' : 'negative'}`;
        value.textContent = `${move ? '' : amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatOrbs(Math.abs(amount))}`;
        detail.append(title, meta); row.append(icon, detail, value); fragment.append(row);
      }
      list.replaceChildren(fragment);
    }

    async function loadMarket(loadId = state.loadId) {
      if (!state.member) return;
      const [assetsResult, quotesResult, positionsResult, tradesResult] = await Promise.all([
        supabase.from('simulated_market_assets').select('symbol,name,sector,description').order('symbol').limit(20),
        supabase.from('simulated_market_quotes').select('symbol,price_cents,scenario_label,fixture_revision').limit(20),
        supabase.from('member_positions').select('symbol,shares,cost_basis_cents,updated_at').order('symbol').limit(20),
        supabase.from('simulated_trade_orders').select('id,symbol,side,shares,price_cents,gross_cents,fee_cents,placed_at').order('placed_at', { ascending: false }).limit(6)
      ]);
      if (loadId !== state.loadId) return;
      const error = assetsResult.error || quotesResult.error || positionsResult.error || tradesResult.error;
      if (error) throw error;
      state.marketAssets = assetsResult.data || [];
      state.quoteBySymbol = new Map((quotesResult.data || []).map((quote) => [quote.symbol, quote]));
      state.positions = positionsResult.data || [];
      state.recentTrades = tradesResult.data || [];
      renderMarket();
      renderPositions();
      renderTrades();
      updateTradeEstimate();
      $('trade-button').disabled = !state.accounts.some((account) => account.kind === 'wallet') || !state.marketAssets.some((asset) => state.quoteBySymbol.has(asset.symbol));
    }

    async function loadProposals(loadId = state.loadId) {
      if (!state.member) return;
      const { data, error } = await supabase.from('business_proposals')
        .select('id,business_name,category,problem_statement,offering,operating_plan,status,created_at')
        .order('created_at', { ascending: false }).limit(20);
      if (loadId !== state.loadId) return;
      if (error) throw error;
      state.proposals = data || [];
      renderProposals();
    }

    function savingsBalanceCents() {
      const savings = state.accounts.find((account) => account.kind === 'savings');
      if (!savings) return null;
      return state.balances.get(savings.id) ?? 0;
    }

    async function loadSavingsGoals(loadId = state.loadId) {
      if (!state.member) return;
      const { data, error } = await supabase.from('savings_goals')
        .select('id,goal_name,target_cents,created_at,updated_at')
        .order('created_at', { ascending: false }).limit(50);
      if (loadId !== state.loadId) return;
      if (error) throw error;
      state.savingsGoals = data || [];
      renderSavingsGoals();
    }

    function renderSavingsGoals() {
      const list = $('savings-goal-list');
      if (!state.savingsGoals.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), {
          className: 'empty', textContent: 'No savings goals yet. Add a target to start tracking progress.'
        }));
        return;
      }
      const balance = savingsBalanceCents();
      const fragment = document.createDocumentFragment();
      for (const goal of state.savingsGoals) {
        const target = Number(goal.target_cents);
        const progress = balance === null ? 0 : Math.max(0, Math.min(100, Math.round((balance / target) * 100)));
        const row = document.createElement('article'); row.className = 'goal-row';
        const header = document.createElement('div'); header.className = 'goal-header';
        const title = document.createElement('strong'); title.className = 'goal-name'; title.textContent = goal.goal_name;
        const actions = document.createElement('div'); actions.className = 'goal-actions';
        const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'copy-btn';
        edit.dataset.goalAction = 'edit'; edit.dataset.goalId = goal.id; edit.textContent = 'Edit';
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'copy-btn';
        remove.dataset.goalAction = 'delete'; remove.dataset.goalId = goal.id; remove.textContent = 'Delete';
        actions.append(edit, remove); header.append(title, actions);
        const detail = document.createElement('div'); detail.className = 'goal-progress-label';
        detail.textContent = balance === null
          ? `Target ${formatOrbs(target)} · Savings account not set up yet`
          : `${formatOrbs(balance)} of ${formatOrbs(target)} · ${progress}%`;
        const bar = document.createElement('progress'); bar.className = 'goal-progress';
        bar.max = 100; bar.value = progress; bar.setAttribute('aria-label', `${goal.goal_name}: ${progress}% of target`);
        row.append(header, detail, bar);
        fragment.append(row);
      }
      list.replaceChildren(fragment);
    }

    function resetSavingsGoalForm() {
      const form = $('savings-goal-form');
      if (!form) return;
      form.reset();
      state.editingGoalId = null;
      $('savings-goal-submit').textContent = 'Create goal';
      $('savings-goal-cancel').hidden = true;
      setMessage('savings-goal-message', '');
    }

    function editSavingsGoal(goal) {
      state.editingGoalId = goal.id;
      $('savings-goal-name').value = goal.goal_name;
      const target = Number(goal.target_cents);
      $('savings-goal-target').value = `${Math.floor(target / 100)}.${String(target % 100).padStart(2, '0')}`;
      $('savings-goal-submit').textContent = 'Save changes';
      $('savings-goal-cancel').hidden = false;
      setMessage('savings-goal-message', 'Editing this goal changes only its name or target.');
      $('savings-goal-name').focus();
      $('savings-goal-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function renderProposals() {
      const list = $('proposal-list');
      if (!state.proposals.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), {
          className: 'empty', textContent: 'No proposals yet. Submit a non-financial idea for club-leader review.'
        }));
        return;
      }
      const labels = {
        submitted: 'Submitted', under_review: 'Under review', approved: 'Approved',
        changes_requested: 'Changes requested', declined: 'Not approved'
      };
      const fragment = document.createDocumentFragment();
      for (const proposal of state.proposals) {
        const row = document.createElement('article'); row.className = 'proposal-row';
        const head = document.createElement('div'); head.className = 'proposal-head';
        const title = document.createElement('strong'); title.className = 'proposal-name'; title.textContent = proposal.business_name;
        const status = document.createElement('span'); status.className = `proposal-status ${proposal.status}`;
        status.textContent = labels[proposal.status] || 'Status pending';
        head.append(title, status);
        const meta = document.createElement('div'); meta.className = 'proposal-meta';
        const date = new Date(proposal.created_at);
        const category = String(proposal.category || 'other').replaceAll('_', ' ');
        meta.textContent = `${category.charAt(0).toUpperCase()}${category.slice(1)} · ${Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}`;
        const problem = document.createElement('p'); problem.className = 'proposal-copy'; problem.textContent = proposal.problem_statement;
        const details = document.createElement('details'); details.className = 'proposal-details';
        const summary = document.createElement('summary'); summary.textContent = 'View offering and first steps';
        const offering = document.createElement('p'); offering.textContent = `Offering: ${proposal.offering}`;
        const plan = document.createElement('p'); plan.textContent = `First steps: ${proposal.operating_plan}`;
        details.append(summary, offering, plan);
        row.append(head, meta, problem, details);
        fragment.append(row);
      }
      list.replaceChildren(fragment);
    }

    function renderMarket() {
      const table = $('market-table');
      const fragment = document.createDocumentFragment();
      if (!state.marketAssets.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td'); cell.colSpan = 3; cell.className = 'empty'; cell.textContent = 'No classroom assets are available.';
        row.append(cell); fragment.append(row); table.replaceChildren(fragment); return;
      }
      for (const asset of state.marketAssets) {
        const quote = state.quoteBySymbol.get(asset.symbol);
        const row = document.createElement('tr');
        const assetCell = document.createElement('td');
        const assetName = document.createElement('strong'); assetName.textContent = `${asset.name} (${asset.symbol})`;
        const sector = document.createElement('span'); sector.className = 'market-sector'; sector.textContent = `${asset.sector} · Fictional`;
        assetCell.append(assetName, sector);
        const priceCell = document.createElement('td'); priceCell.className = 'market-price'; priceCell.textContent = quote ? formatOrbs(quote.price_cents) : 'Unavailable';
        const scenarioCell = document.createElement('td'); scenarioCell.className = 'market-scenario'; scenarioCell.textContent = quote?.scenario_label || 'No synthetic fixture';
        row.append(assetCell, priceCell, scenarioCell); fragment.append(row);
      }
      table.replaceChildren(fragment);

      const select = $('trade-symbol');
      const selected = select.value;
      const options = state.marketAssets.filter((asset) => state.quoteBySymbol.has(asset.symbol)).map((asset) => {
        const option = document.createElement('option');
        option.value = asset.symbol; option.textContent = `${asset.name} (${asset.symbol})`;
        return option;
      });
      select.replaceChildren(...options);
      if (options.some((option) => option.value === selected)) select.value = selected;
      $('market-fee-note').textContent = `Club fee: ${state.tradeFeeBps} basis points per trade. Final price and fee are checked by the database.`;
    }

    function renderPositions() {
      const list = $('positions-list');
      if (!state.positions.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'You do not hold any classroom shares yet.' }));
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const position of state.positions) {
        const row = document.createElement('div'); row.className = 'position-row';
        const detail = document.createElement('div'); detail.className = 'position-detail';
        const asset = state.marketAssets.find((item) => item.symbol === position.symbol);
        const name = document.createElement('strong'); name.textContent = `${asset?.name || position.symbol} (${position.symbol})`;
        const shares = document.createElement('span'); shares.textContent = `${Number(position.shares).toLocaleString('en-US')} ${Number(position.shares) === 1 ? 'share' : 'shares'} · cost basis ${formatOrbs(position.cost_basis_cents)}`;
        detail.append(name, shares);
        const quote = state.quoteBySymbol.get(position.symbol);
        const value = document.createElement('strong');
        const marketValue = quote ? Number(position.shares) * Number(quote.price_cents) : NaN;
        value.textContent = quote && Number.isSafeInteger(marketValue) ? formatOrbs(marketValue) : '—';
        row.append(detail, value); fragment.append(row);
      }
      list.replaceChildren(fragment);
    }

    function renderTrades() {
      const list = $('trade-history');
      if (!state.recentTrades.length) {
        list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No classroom trades yet.' }));
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const trade of state.recentTrades) {
        const row = document.createElement('div'); row.className = 'trade-history-row';
        const detail = document.createElement('div'); detail.className = 'position-detail';
        const title = document.createElement('strong'); title.textContent = `${trade.side === 'buy' ? 'Bought' : 'Sold'} ${Number(trade.shares).toLocaleString('en-US')} ${trade.symbol}`;
        const meta = document.createElement('span');
        const date = new Date(trade.placed_at);
        meta.textContent = `${formatOrbs(trade.price_cents)} fixture price · ${formatOrbs(trade.fee_cents)} fee · ${Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}`;
        detail.append(title, meta); row.append(detail); fragment.append(row);
      }
      list.replaceChildren(fragment);
    }

    function updateTradeEstimate() {
      const quote = state.quoteBySymbol.get($('trade-symbol').value);
      const output = $('trade-estimate');
      if (!quote) { output.textContent = 'Choose an available synthetic quote fixture.'; return; }
      try {
        const shares = BigInt(parseShares($('trade-shares').value));
      const gross = BigInt(quote.price_cents) * shares;
      const fee = (gross * BigInt(state.tradeFeeBps) + 5000n) / 10000n;
      const total = $('trade-side').value === 'buy' ? gross + fee : gross - fee;
      output.textContent = `Estimated ${$('trade-side').value === 'buy' ? 'wallet cost' : 'wallet proceeds'}: ${formatOrbs(total.toString())} · fee ${formatOrbs(fee.toString())}. The server quote is authoritative.`;
      } catch {
        output.textContent = 'Enter a whole-share quantity to preview the synthetic fixture value and fee.';
      }
    }

    async function refreshPortal() {
      if (!state.session) return false;
      try {
        await loadPortal(state.session);
        return true;
      } catch (error) {
        $('portal-status').className = 'status-box error';
        $('portal-status').textContent = friendlyError(error);
        return false;
      }
    }

    async function submitFinancialAction({
      event, operation, button, buttonLabel, busyLabel, messageId, payload, rpcName, rpcArgs,
      actionLabel, successMessage, refreshFailureMessage, onConfirmed
    }) {
      event.preventDefault();
      if (inFlightFinancialOperations.has(operation) || button.disabled) return;
      if (!state.member?.id) {
        setMessage(messageId, 'Your verified membership could not be loaded. Refresh before submitting this action.', 'error');
        return;
      }

      inFlightFinancialOperations.add(operation);
      setMessage(messageId, '');
      setBusy(button, true, busyLabel);
      let buttonBusy = true;
      const restoreButton = () => {
        if (!buttonBusy) return;
        setBusy(button, false, buttonLabel);
        buttonBusy = false;
      };

      try {
        const request = await financialRequestIds.get(operation, state.member.id, payload);
        if (!request.persisted) {
          setMessage(messageId, 'This browser could not safely prepare a retry ID, so the action was not sent. Check browser privacy settings or try another browser.', 'error');
          return;
        }

        const { error } = await supabase.rpc(rpcName, rpcArgs(request.requestId));
        restoreButton();
        if (error) {
          if (!String(error?.message || error).includes('duplicate_request')) {
            setMessage(messageId, friendlyError(error), 'error');
            return;
          }

          financialRequestIds.clear(operation);
          const refreshed = await refreshPortal();
          setMessage(messageId, refreshed
            ? `${actionLabel} was already processed. Current account data was refreshed from the server.`
            : `${actionLabel} was already processed, but current account data could not be refreshed. Refresh to check your latest balances.`, refreshed ? 'success' : 'error');
          return;
        }

        financialRequestIds.clear(operation);
        onConfirmed?.();
        setMessage(messageId, `${actionLabel} recorded. Refreshing current account data…`, 'success');
        const refreshed = await refreshPortal();
        setMessage(messageId, refreshed ? successMessage : refreshFailureMessage, 'success');
      } catch {
        setMessage(messageId, 'We could not confirm whether this request was processed. Keep the same details and retry so the server can reconcile the result.', 'error');
      } finally {
        inFlightFinancialOperations.delete(operation);
        restoreButton();
      }
    }

    $('login-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('login-button');
      const email = $('login-email').value.trim();
      const password = $('login-password').value;
      if (!email || !password) { setMessage('login-message', 'Enter your email and password.', 'error'); return; }
      setMessage('login-message', ''); setBusy(button, true, 'Signing in…');
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(button, false, 'Sign in');
      if (error) { setMessage('login-message', 'Sign-in failed. Check your details or contact a club officer.', 'error'); return; }
      setMessage('login-message', 'Signed in. Loading your membership…', 'success');
      try { await routeAuthenticatedUser(data.session); }
      catch (loadError) { $('portal-status').className = 'status-box error'; $('portal-status').textContent = friendlyError(loadError); }
    });

    $('show-signup-button').addEventListener('click', () => {
      $('login-form').hidden = true;
      $('signup-form').hidden = false;
      $('auth-view').classList.add('signup-mode');
      $('signup-email').value = $('login-email').value.trim();
      $('login-title').textContent = 'Create your account';
      $('login-intro').textContent = 'A couple of quick steps to set up your club membership.';
      setSignupStep(1);
      setMessage('signup-message', '');
      if (window.matchMedia('(max-width: 760px)').matches) $('login-card').scrollIntoView({ block: 'start', behavior: 'auto' });
      $('signup-name').focus({ preventScroll: true });
    });
    $('show-signin-button').addEventListener('click', () => {
      $('signup-form').hidden = true;
      $('login-form').hidden = false;
      $('auth-view').classList.remove('signup-mode');
      $('login-email').value = $('signup-email').value.trim();
      $('login-title').textContent = 'Sign in to MH Orbs';
      $('login-intro').textContent = 'Sign in with the email and password you used to create your account.';
      setSignupStep(1);
      setMessage('login-message', '');
      $('login-email').focus();
    });
    $('signup-next-button').addEventListener('click', () => {
      if (!validateSignupProfile()) return;
      setSignupStep(2);
      $('signup-password').focus();
    });
    $('signup-back-button').addEventListener('click', () => {
      setSignupStep(1);
      $('signup-name').focus();
    });
    $('signup-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (signupStep === 1) {
        if (!validateSignupProfile()) return;
        setSignupStep(2);
        $('signup-password').focus();
        return;
      }
      const displayName = $('signup-name').value.trim();
      const email = $('signup-email').value.trim().toLowerCase();
      const password = $('signup-password').value;
      const confirmPassword = $('signup-password-confirm').value;
      const requestedRole = $('signup-role').value === 'admin' ? 'admin' : 'member';
      if (!displayName || displayName.length > 80) { setMessage('signup-message', 'Enter a display name up to 80 characters.', 'error'); return; }
      if (!email) { setMessage('signup-message', 'Enter a valid email address.', 'error'); return; }
      if (password.length < 12 || password.length > 128) { setMessage('signup-message', 'Choose a password between 12 and 128 characters.', 'error'); return; }
      if (password !== confirmPassword) { setMessage('signup-message', 'The passwords do not match.', 'error'); return; }
      const button = $('signup-button');
      setMessage('signup-message', '');
      setBusy(button, true, 'Creating account…');
      let error = null;
      try {
        ({ error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName, requested_role: requestedRole },
            emailRedirectTo: authRedirectUrl
          }
        }));
      } catch {
        error = true;
      }
      setBusy(button, false, 'Create account');
      $('signup-password').value = '';
      $('signup-password-confirm').value = '';
      if (error) {
        setMessage('signup-message', 'Account registration could not be started. Check the details and try again later.', 'error');
        return;
      }
      setMessage('signup-message', requestedRole === 'admin'
        ? 'Check your inbox to verify the email. Initial admin access is granted only to the designated owner, with the one-time server check while no admin exists; otherwise this account remains a Student account.'
        : 'Check your inbox to verify the email. After verification, your Student membership and zero-balance wallet and savings accounts will be provisioned automatically.', 'success');
    });

    $('initial-admin-claim-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const code = $('admin-bootstrap-code').value;
      if (!code) { setMessage('initial-admin-claim-message', 'Enter the one-time admin code.', 'error'); return; }
      const button = $('initial-admin-claim-button');
      setMessage('initial-admin-claim-message', 'Checking initial admin eligibility…');
      setBusy(button, true, 'Checking…');
      let data = false;
      let error = null;
      try {
        ({ data, error } = await supabase.rpc('rpc_claim_initial_admin', { p_code: code }));
      } catch {
        error = true;
      }
      $('admin-bootstrap-code').value = '';
      setBusy(button, false, 'Claim admin access');
      if (error || data !== true) {
        setMessage('initial-admin-claim-message', 'Initial admin access is unavailable, the code was not accepted, or an admin already exists. You can continue as a Student or ask an existing admin to assign a role.', 'error');
        return;
      }
      state.adminClaimRequired = false;
      setMessage('initial-admin-claim-message', 'Initial admin access is active. Loading your account…', 'success');
      try { await routeAuthenticatedUser(state.session); }
      catch (loadError) { $('initial-admin-claim-message').textContent = friendlyError(loadError); }
    });
    $('continue-as-member-button').addEventListener('click', async () => {
      state.adminClaimRequired = false;
      const session = state.session;
      try {
        await supabase.auth.updateUser({ data: { requested_role: 'member' } });
        await loadPortal(session);
      } catch (error) {
        $('initial-admin-claim-message').textContent = friendlyError(error);
      }
    });

    $('reset-button').addEventListener('click', async () => {
      const email = $('login-email').value.trim();
      if (!email) { setMessage('login-message', 'Enter your email address first; if it is registered, reset instructions can be sent.', 'error'); $('login-email').focus(); return; }
      const button = $('reset-button'); button.disabled = true; setMessage('login-message', 'Requesting password reset…');
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl });
      button.disabled = false;
      const rateLimited = error?.status === 429 || error?.code === 'over_email_send_rate_limit';
      setMessage('login-message', error
        ? rateLimited
          ? 'Too many password-reset requests were made. Wait before trying again; this request did not send another email.'
          : 'Password reset could not be started. If an account exists for that address, try again later or contact a club officer.'
        : 'If an account exists for that address, password-reset instructions will be sent.', error ? 'error' : 'success');
    });

    $('password-setup-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!state.session) { setMessage('password-setup-message', 'This setup link has expired. Sign in or request a fresh recovery link.', 'error'); return; }
      const password = $('new-password').value;
      const confirmPassword = $('confirm-password').value;
      if (password.length < 12 || password.length > 128) { setMessage('password-setup-message', 'Choose a password between 12 and 128 characters.', 'error'); return; }
      if (password !== confirmPassword) { setMessage('password-setup-message', 'The passwords do not match.', 'error'); return; }
      const button = $('password-setup-button');
      setMessage('password-setup-message', '');
      setBusy(button, true, 'Saving password…');
      state.passwordSetupSubmitting = true;
      let error = null;
      try { ({ error } = await supabase.auth.updateUser({ password })); }
      catch { error = true; }
      state.passwordSetupSubmitting = false;
      setBusy(button, false, 'Save password');
      $('new-password').value = '';
      $('confirm-password').value = '';
      if (error) {
        setMessage('password-setup-message', 'The password could not be saved. The link may have expired; request a fresh invite or reset link.', 'error');
        return;
      }
      state.passwordSetupRequired = false;
      clearAuthCallbackFromUrl();
      const { data: sessionData } = await supabase.auth.getSession();
      setMessage('password-setup-message', 'Password saved. Loading your account…', 'success');
      try { await routeAuthenticatedUser(sessionData.session || state.session); }
      catch (loadError) { $('password-setup-message').textContent = friendlyError(loadError); }
    });

    $('transfer-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (inFlightFinancialOperations.has('transfer')) return;
      const button = $('transfer-button');
      const recipient = $('recipient-id').value.trim();
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(recipient)) { setMessage('transfer-message', 'Enter a valid member ID (UUID).', 'error'); return; }
      if (recipient === state.member?.id) { setMessage('transfer-message', 'You cannot send orbs to your own account.', 'error'); return; }
      let amount;
      try { amount = parseCents($('transfer-amount').value); }
      catch (error) { setMessage('transfer-message', error.message, 'error'); return; }
      const note = $('transfer-note').value.trim() || 'Member transfer';
      await submitFinancialAction({
        event, operation: 'transfer', button, buttonLabel: 'Review and send', busyLabel: 'Sending…',
        messageId: 'transfer-message', payload: { recipient, amountCents: amount, note }, rpcName: 'rpc_transfer',
        rpcArgs: (requestId) => ({ p_to: recipient, p_amount_cents: amount, p_note: note, p_request_id: requestId }),
        actionLabel: 'Transfer',
        successMessage: 'Transfer recorded. Your latest balances are updated from the server.',
        refreshFailureMessage: 'Transfer was processed, but the latest account data could not be refreshed. Refresh to check your current balance.',
        onConfirmed: () => $('transfer-form').reset()
      });
    });

    $('move-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (inFlightFinancialOperations.has('move')) return;
      const button = $('move-button');
      let amount;
      try { amount = parseCents($('move-amount').value); }
      catch (error) { setMessage('move-message', error.message, 'error'); return; }
      const direction = $('move-direction').value;
      await submitFinancialAction({
        event, operation: 'move', button, buttonLabel: 'Move orbs', busyLabel: 'Moving…',
        messageId: 'move-message', payload: { direction, amountCents: amount }, rpcName: 'rpc_move',
        rpcArgs: (requestId) => ({ p_dir: direction, p_amount_cents: amount, p_request_id: requestId }),
        actionLabel: 'Move',
        successMessage: 'Move recorded. Your updated balances were loaded from the server.',
        refreshFailureMessage: 'Move was processed, but the latest account data could not be refreshed. Refresh to check your current balances.',
        onConfirmed: () => $('move-form').reset()
      });
    });

    $('trade-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (inFlightFinancialOperations.has('trade')) return;
      const button = $('trade-button');
      let shares;
      try { shares = parseShares($('trade-shares').value); }
      catch (error) { setMessage('trade-message', error.message, 'error'); return; }
      const symbol = $('trade-symbol').value;
      const side = $('trade-side').value;
      if (!state.quoteBySymbol.has(symbol)) {
        setMessage('trade-message', 'Choose an asset with a synthetic classroom quote fixture.', 'error'); return;
      }
      await submitFinancialAction({
        event, operation: 'trade', button, buttonLabel: 'Review and record trade', busyLabel: 'Recording…',
        messageId: 'trade-message', payload: { symbol, side, shares }, rpcName: 'rpc_trade',
        rpcArgs: (requestId) => ({ p_symbol: symbol, p_side: side, p_qty: shares, p_request_id: requestId }),
        actionLabel: 'Simulated trade',
        successMessage: 'Simulated trade recorded. Wallet, position, and ledger are updated from the server.',
        refreshFailureMessage: 'Trade was processed, but the latest account data could not be refreshed. Refresh to check your current positions.',
        onConfirmed: () => { $('trade-shares').value = '1'; }
      });
    });

    $('savings-goal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('savings-goal-submit');
      const goalName = $('savings-goal-name').value.trim();
      if (goalName.length < 1 || goalName.length > 80) {
        setMessage('savings-goal-message', 'Enter a goal name between 1 and 80 characters.', 'error'); return;
      }
      let targetCents;
      try { targetCents = parseCents($('savings-goal-target').value); }
      catch (error) { setMessage('savings-goal-message', error.message, 'error'); return; }
      const values = { goal_name: goalName, target_cents: targetCents };
      const idleLabel = state.editingGoalId ? 'Save changes' : 'Create goal';
      setMessage('savings-goal-message', ''); setBusy(button, true, 'Saving…');
      let result;
      try {
        result = state.editingGoalId
          ? await supabase.from('savings_goals').update(values).eq('id', state.editingGoalId)
            .select('id,goal_name,target_cents,created_at,updated_at').maybeSingle()
          : await supabase.from('savings_goals').insert(values)
            .select('id,goal_name,target_cents,created_at,updated_at').single();
      } catch {
        setBusy(button, false, idleLabel);
        setMessage('savings-goal-message', 'The goal could not be saved. Please try again.', 'error');
        return;
      }
      setBusy(button, false, idleLabel);
      if (result.error) { setMessage('savings-goal-message', friendlyError(result.error), 'error'); return; }
      if (!result.data) { setMessage('savings-goal-message', 'That goal is no longer available. Refresh and try again.', 'error'); return; }
      resetSavingsGoalForm();
      setMessage('savings-goal-message', 'Goal saved. Your savings balance and ledger were not changed.', 'success');
      try { await loadSavingsGoals(); }
      catch { setMessage('savings-goal-message', 'Goal saved, but the list could not refresh. Use Refresh to check it.', 'success'); }
    });

    $('savings-goal-cancel').addEventListener('click', () => resetSavingsGoalForm());
    $('savings-goal-list').addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-goal-action]');
      if (!button) return;
      const goal = state.savingsGoals.find((item) => item.id === button.dataset.goalId);
      if (!goal) return;
      if (button.dataset.goalAction === 'edit') { editSavingsGoal(goal); return; }
      if (button.dataset.goalAction !== 'delete') return;
      if (!window.confirm(`Delete “${goal.goal_name}”? This removes only the goal; your savings balance will not change.`)) return;
      button.disabled = true;
      const originalLabel = button.textContent;
      button.textContent = 'Deleting…';
      let result;
      try {
        result = await supabase.from('savings_goals').delete().eq('id', goal.id).select('id').maybeSingle();
      } catch {
        button.disabled = false; button.textContent = originalLabel;
        setMessage('savings-goal-message', 'The goal could not be deleted. Please try again.', 'error');
        return;
      }
      if (result.error) {
        button.disabled = false; button.textContent = originalLabel;
        setMessage('savings-goal-message', friendlyError(result.error), 'error'); return;
      }
      if (!result.data) {
        button.disabled = false; button.textContent = originalLabel;
        setMessage('savings-goal-message', 'That goal is no longer available. Refresh the list and try again.', 'error'); return;
      }
      if (state.editingGoalId === goal.id) resetSavingsGoalForm();
      setMessage('savings-goal-message', 'Goal deleted. Your savings balance and ledger were not changed.', 'success');
      try { await loadSavingsGoals(); }
      catch { setMessage('savings-goal-message', 'Goal deleted, but the list could not refresh. Use Refresh to check it.', 'success'); }
    });

    $('proposal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('proposal-button');
      const fields = {
        businessName: $('proposal-business-name').value.trim(),
        category: $('proposal-category').value,
        problemStatement: $('proposal-problem').value.trim(),
        offering: $('proposal-offering').value.trim(),
        operatingPlan: $('proposal-plan').value.trim()
      };
      if (fields.businessName.length < 2 || fields.businessName.length > 80) {
        setMessage('proposal-message', 'Enter a business name between 2 and 80 characters.', 'error'); return;
      }
      if (fields.problemStatement.length < 20 || fields.problemStatement.length > 1000) {
        setMessage('proposal-message', 'Describe the customer need in 20 to 1,000 characters.', 'error'); return;
      }
      if (fields.offering.length < 20 || fields.offering.length > 1200) {
        setMessage('proposal-message', 'Describe the product or service in 20 to 1,200 characters.', 'error'); return;
      }
      if (fields.operatingPlan.length < 20 || fields.operatingPlan.length > 1500) {
        setMessage('proposal-message', 'Describe the first steps in 20 to 1,500 characters.', 'error'); return;
      }
      setMessage('proposal-message', ''); setBusy(button, true, 'Submitting…');
      let error;
      try {
        const result = await supabase.rpc('rpc_submit_business_proposal', {
          p_business_name: fields.businessName,
          p_category: fields.category,
          p_problem_statement: fields.problemStatement,
          p_offering: fields.offering,
          p_operating_plan: fields.operatingPlan
        });
        error = result.error;
      } catch {
        setBusy(button, false, 'Submit for review');
        setMessage('proposal-message', 'Submission could not reach the server. Please try again.', 'error');
        return;
      }
      setBusy(button, false, 'Submit for review');
      if (error) { setMessage('proposal-message', friendlyError(error), 'error'); return; }
      $('proposal-form').reset();
      setMessage('proposal-message', 'Proposal submitted. It is non-financial and is not an approval or business launch.', 'success');
      try { await loadProposals(); }
      catch { setMessage('proposal-message', 'Proposal submitted, but your list could not refresh. Use Refresh to check its status.', 'success'); }
    });

    $('trade-symbol').addEventListener('change', updateTradeEstimate);
    $('trade-side').addEventListener('change', updateTradeEstimate);
    $('trade-shares').addEventListener('input', updateTradeEstimate);

    $('admin-tabs').addEventListener('click', (event) => {
      const tab = event.target.closest('button[data-admin-target]');
      if (!tab || !state.member || state.member.role !== 'admin') return;
      showAdminPanel(tab.dataset.adminTarget);
    });
    $('admin-tabs').addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = [...document.querySelectorAll('#admin-tabs button[data-admin-target]')];
      const current = tabs.indexOf(document.activeElement);
      if (current < 0) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
      tabs[next].focus();
      showAdminPanel(tabs[next].dataset.adminTarget);
    });
    $('admin-member-search').addEventListener('input', () => renderAdminMemberList());
    $('admin-role-filter').addEventListener('change', () => renderAdminMemberList());
    $('admin-member-list').addEventListener('change', (event) => {
      const select = event.target.closest('select[data-current-role]');
      if (!select) return;
      const save = select.closest('.admin-member-controls')?.querySelector('button[data-member-id]');
      if (save) save.disabled = !state.member || save.dataset.memberId === state.member.id || select.value === select.dataset.currentRole;
    });
    $('admin-refresh-button').addEventListener('click', async (event) => {
      if (!state.member || state.member.role !== 'admin') return;
      const button = event.currentTarget;
      setBusy(button, true, 'Refreshing…');
      try {
        await loadAdminMembers();
      } catch (error) {
        setMessage('admin-role-message', friendlyError(error), 'error');
      } finally {
        setBusy(button, false, 'Refresh members');
      }
    });
    $('admin-member-list').addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-member-id]');
      if (!button || !state.member || state.member.role !== 'admin') return;
      const row = button.closest('.admin-member-row');
      const select = row?.querySelector('select');
      if (!select) return;
      const memberName = row.querySelector('.admin-member-info strong')?.textContent || 'member';
      const newRole = select.value;
      const currentRole = select.dataset.currentRole;
      if (newRole === currentRole) return;
      if (!window.confirm(`Change ${memberName} from ${roleLabel[currentRole] || currentRole} to ${roleLabel[newRole] || newRole}? This changes their club permissions and is recorded in the role audit.`)) {
        select.value = currentRole;
        button.disabled = true;
        return;
      }
      setBusy(button, true, 'Saving…');
      select.disabled = true;
      try {
        const { error } = await supabase.rpc('rpc_admin_change_member_role', {
          p_member_id: button.dataset.memberId,
          p_new_role: newRole
        });
        setBusy(button, false, 'Save role');
        select.disabled = false;
        if (error) {
          setMessage('admin-role-message', friendlyError(error), 'error');
          return;
        }
        setMessage('admin-role-message', `Updated ${memberName} to ${roleLabel[newRole]}. The change was recorded.`, 'success');
        try {
          await loadAdminMembers();
        } catch (refreshError) {
          setMessage('admin-role-message', `Role saved, but the member list could not refresh: ${friendlyError(refreshError)}`, 'success');
        }
      } catch {
        setBusy(button, false, 'Save role');
        select.disabled = false;
        setMessage('admin-role-message', 'The role change could not reach the server. Please refresh and try again.', 'error');
      }
    });

    $('signout-button').addEventListener('click', async () => {
      const { error } = await supabase.auth.signOut();
      if (error) { setMessage('login-message', 'Sign out could not be completed. Please try again.', 'error'); return; }
      showSignedOut();
    });
    mountPageRouter({ root: $('portal-view'), onPageChange: (page) => showPortalPage(page) });
    $('nav-toggle').addEventListener('click', () => {
      const isOpen = $('portal-nav').dataset.open === 'true';
      setMobileNav(!isOpen, { restoreFocus: isOpen });
    });
    $('nav-backdrop').addEventListener('click', () => setMobileNav(false, { restoreFocus: true }));
    document.addEventListener('keydown', (event) => {
      const nav = $('portal-nav');
      if (nav.dataset.open !== 'true') return;
      if (event.key === 'Escape') {
        setMobileNav(false, { restoreFocus: true });
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...nav.querySelectorAll('button[data-portal-target]:not([hidden]):not(:disabled)')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    window.addEventListener('resize', () => {
      if (!window.matchMedia('(max-width: 760px)').matches) setMobileNav(false);
    });
    $('refresh-button').addEventListener('click', () => refreshPortal());
    $('copy-id').addEventListener('click', async () => {
      if (!state.member?.id) return;
      try {
        await navigator.clipboard.writeText(state.member.id);
        $('copy-id').textContent = 'Copied';
      setTimeout(() => { $('copy-id').textContent = 'Copy'; }, 1300);
      } catch { $('portal-status').textContent = 'Copy is unavailable here; select and copy your member ID manually.'; }
    });

    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        if (!session) { showSignedOut(); return; }
        state.passwordSetupRequired = true;
        showPasswordSetup(session);
        return;
      }
      if (event === 'SIGNED_OUT' || !session) { showSignedOut(); return; }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        queueMicrotask(() => routeAuthenticatedUser(session).catch((error) => {
          $('portal-status').className = 'status-box error'; $('portal-status').textContent = friendlyError(error);
        }));
      }
    });

    const { data: initial } = await supabase.auth.getSession();
    if (initial.session) {
      try { await routeAuthenticatedUser(initial.session); }
      catch (error) {
        portalAccessResolved = true;
        pendingPortalPage = 'overview';
        activePortalPage = 'overview';
        setViews(true);
        $('portal-status').className = 'status-box error'; $('portal-status').textContent = friendlyError(error);
      }
    } else {
      showSignedOut();
    }
