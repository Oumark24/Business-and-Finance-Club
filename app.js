    import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

    const SUPABASE_URL = 'https://ufmrdfymocbpvqmkhooi.supabase.co';
    // Publishable key: safe for a browser when RLS is configured.
    const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_kMAGzpzTNqKhPZKfiotoUw_lA1uclfA';
    const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    const $ = (id) => document.getElementById(id);
    const state = {
      session: null, member: null, accounts: [], balances: new Map(), loadId: 0,
      marketAssets: [], quoteBySymbol: new Map(), positions: [], recentTrades: [], tradeFeeBps: 50
    };
    const accountName = { wallet: 'Wallet', savings: 'Savings' };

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
      return 'That action could not be completed. Please refresh and try again, or contact a club officer.';
    }
    function showSignedOut() {
      state.session = null; state.member = null; state.accounts = []; state.balances.clear(); state.loadId++;
      state.marketAssets = []; state.quoteBySymbol.clear(); state.positions = []; state.recentTrades = [];
      setViews(false);
      $('user-email').textContent = '';
      $('user-avatar').textContent = 'M';
      $('login-password').value = '';
      setMessage('login-message', '');
    }

    async function loadPortal(session) {
      const thisLoad = ++state.loadId;
      state.session = session;
      setViews(true);
      $('user-email').textContent = session.user.email || '';
      $('user-avatar').textContent = initials(session.user.email || 'Member');
      $('member-name').textContent = 'member';
      $('activity-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Loading your recent activity…' }));
      $('portal-status').className = 'status-box';
      $('portal-status').textContent = 'Loading your verified club profile…';

      const { data: member, error: memberError } = await supabase
        .from('members').select('id,club_id,display_name,role').eq('id', session.user.id).maybeSingle();
      if (thisLoad !== state.loadId) return;
      if (memberError) throw memberError;
      if (!member) {
        state.member = null; state.accounts = [];
        $('member-name').textContent = 'member';
        $('activity-list').replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No activity is available until your membership is activated.' }));
        $('wallet-balance').textContent = '—'; $('savings-balance').textContent = '—';
        $('transfer-button').disabled = true; $('move-button').disabled = true; $('trade-button').disabled = true;
        $('investing-view').hidden = true;
        $('portal-status').className = 'status-box error';
        $('portal-status').textContent = 'Your sign-in works, but no club membership is linked to this account yet. Please contact a club officer; public enrollment is closed.';
        $('profile-name').textContent = 'Not provisioned'; $('profile-role').textContent = '—'; $('profile-id').textContent = '—';
        return;
      }

      state.member = member;
      $('investing-view').hidden = false;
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
        const icon = document.createElement('div'); icon.className = 'activity-icon'; icon.textContent = move ? '↔' : trade ? '⇅' : (amount >= 0 ? '↓' : '↑');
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
      if (!state.session) return;
      try { await loadPortal(state.session); }
      catch (error) {
        $('portal-status').className = 'status-box error';
        $('portal-status').textContent = friendlyError(error);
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
      try { await loadPortal(data.session); }
      catch (loadError) { $('portal-status').className = 'status-box error'; $('portal-status').textContent = friendlyError(loadError); }
    });

    $('reset-button').addEventListener('click', async () => {
      const email = $('login-email').value.trim();
      if (!email) { setMessage('login-message', 'Enter your email address first; if it is registered, reset instructions can be sent.', 'error'); $('login-email').focus(); return; }
      const button = $('reset-button'); button.disabled = true; setMessage('login-message', 'Requesting password reset…');
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/' });
      button.disabled = false;
      setMessage('login-message', error
        ? 'Password recovery is not configured for this address yet. Please contact a club officer.'
        : 'If an account exists for that address, password-reset instructions will be sent.', error ? 'error' : 'success');
    });

    $('transfer-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('transfer-button');
      const recipient = $('recipient-id').value.trim();
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(recipient)) { setMessage('transfer-message', 'Enter a valid member ID (UUID).', 'error'); return; }
      if (recipient === state.member?.id) { setMessage('transfer-message', 'You cannot send orbs to your own account.', 'error'); return; }
      let amount;
      try { amount = parseCents($('transfer-amount').value); }
      catch (error) { setMessage('transfer-message', error.message, 'error'); return; }
      setMessage('transfer-message', ''); setBusy(button, true, 'Sending…');
      const { error } = await supabase.rpc('rpc_transfer', {
        p_to: recipient,
        p_amount_cents: amount,
        p_note: $('transfer-note').value.trim() || 'Member transfer',
        p_request_id: crypto.randomUUID()
      });
      setBusy(button, false, 'Review and send');
      if (error) { setMessage('transfer-message', friendlyError(error), 'error'); return; }
      $('transfer-form').reset();
      setMessage('transfer-message', 'Transfer recorded in the club ledger.', 'success');
      await refreshPortal();
    });

    $('move-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('move-button');
      let amount;
      try { amount = parseCents($('move-amount').value); }
      catch (error) { setMessage('move-message', error.message, 'error'); return; }
      setMessage('move-message', ''); setBusy(button, true, 'Moving…');
      const { error } = await supabase.rpc('rpc_move', {
        p_dir: $('move-direction').value,
        p_amount_cents: amount,
        p_request_id: crypto.randomUUID()
      });
      setBusy(button, false, 'Move orbs');
      if (error) { setMessage('move-message', friendlyError(error), 'error'); return; }
      $('move-form').reset();
      setMessage('move-message', 'Move recorded. Your total orbs are unchanged.', 'success');
      await refreshPortal();
    });

    $('trade-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('trade-button');
      let shares;
      try { shares = parseShares($('trade-shares').value); }
      catch (error) { setMessage('trade-message', error.message, 'error'); return; }
      if (!state.quoteBySymbol.has($('trade-symbol').value)) {
        setMessage('trade-message', 'Choose an asset with a synthetic classroom quote fixture.', 'error'); return;
      }
      setMessage('trade-message', ''); setBusy(button, true, 'Recording…');
      const { error } = await supabase.rpc('rpc_trade', {
        p_symbol: $('trade-symbol').value,
        p_side: $('trade-side').value,
        p_qty: shares,
        p_request_id: crypto.randomUUID()
      });
      setBusy(button, false, 'Review and record trade');
      if (error) {
        const message = friendlyError(error);
        const duplicate = String(error.message || '').includes('duplicate_request');
        setMessage('trade-message', message, duplicate ? 'success' : 'error');
        if (duplicate) await refreshPortal();
        return;
      }
      $('trade-shares').value = '1';
      setMessage('trade-message', 'Simulated trade recorded. Your wallet, position, and ledger have been refreshed.', 'success');
      await refreshPortal();
    });

    $('trade-symbol').addEventListener('change', updateTradeEstimate);
    $('trade-side').addEventListener('change', updateTradeEstimate);
    $('trade-shares').addEventListener('input', updateTradeEstimate);

    $('signout-button').addEventListener('click', async () => {
      const { error } = await supabase.auth.signOut();
      if (error) { setMessage('login-message', 'Sign out could not be completed. Please try again.', 'error'); return; }
      showSignedOut();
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
      if (event === 'SIGNED_OUT' || !session) { showSignedOut(); return; }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        queueMicrotask(() => loadPortal(session).catch((error) => {
          $('portal-status').className = 'status-box error'; $('portal-status').textContent = friendlyError(error);
        }));
      }
    });

    const { data: initial } = await supabase.auth.getSession();
    if (initial.session) {
      try { await loadPortal(initial.session); }
      catch (error) { setViews(true); $('portal-status').className = 'status-box error'; $('portal-status').textContent = friendlyError(error); }
    } else {
      showSignedOut();
    }
