/**
 * Disha Chatbot Widget — embeddable, framework-free, Shadow DOM isolated.
 *
 * Usage (host page needs nothing else — no React/Node/build step):
 *   <script src="https://chatbot-domain.com/widget.js"
 *           data-api-base="https://api.disha-estate.example/api/v1"></script>
 *
 * Branding is config, not code — set window.DishaChatbotConfig BEFORE this
 * script tag to reskin for a different project (blueprint § Module
 * architecture: "Branding / theme" module).
 */
(function () {
  'use strict';

  const scriptTag = document.currentScript;
  const NAME_MAX_LENGTH = 50; // must match backend nameValidationService
  const BUY_BUDGET_OPTIONS = [
    [10, '10 Lakh'], [20, '20 Lakh'], [30, '30 Lakh'], [40, '40 Lakh'], [50, '50 Lakh'],
    [60, '60 Lakh'], [70, '70 Lakh'], [80, '80 Lakh'], [90, '90 Lakh'], [100, '1 Cr'],
    [150, '1.5 Cr'], [200, '2 Cr'], [250, '2.5 Cr'], [300, '3 Cr'], [350, '3.5 Cr'],
    [400, '4 Cr'], [450, '4.5 Cr'], [500, '5 Cr'], [550, '5.5 Cr'], [600, '6 Cr'],
    [650, '6.5 Cr'], [700, '7 Cr'], [750, '7.5 Cr'], [800, '8 Cr'], [850, '8.5 Cr'],
    [900, '9 Cr'], [950, '9.5 Cr'], [1000, '10 Cr'], [1500, '15 Cr'], [2000, '20 Cr'],
    [2500, '25+ Cr'],
  ];
  const RENT_BUDGET_OPTIONS = [
    [15000, '15 Thousand'], [20000, '20 Thousand'], [30000, '30 Thousand'],
    [40000, '40 Thousand'], [50000, '50 Thousand'], [60000, '60 Thousand'],
    [70000, '70 Thousand'], [80000, '80 Thousand'], [90000, '90 Thousand'],
    [100000, '1 Lakh'], [150000, '1.5 Lakh'], [200000, '2 Lakh'],
    [250000, '2.5 Lakh'], [300000, '3 Lakh+'],
  ];
  const COMMERCIAL_RENT_BUDGET_OPTIONS = [
    [30000, '30 Thousand'], [40000, '40 Thousand'], [50000, '50 Thousand'],
    [60000, '60 Thousand'], [70000, '70 Thousand'], [80000, '80 Thousand'],
    [90000, '90 Thousand'], [100000, '1 Lakh'], [150000, '1.5 Lakh'],
    [200000, '2 Lakh'], [300000, '3 Lakh'], [400000, '4 Lakh'],
    [500000, '5 Lakh+'],
  ];

  const DEFAULTS = {
    apiBase: 'https://chat.dishaestate.com/api/v1',
    botName: 'Property Advisor',
    tagline: 'Instant Support',
    welcomeText: 'Hello! Welcome to our Property Portal.',
    // Disha brand palette, sampled from the marketing site's home page
    // (warm coral accent on a cream ground, deep maroon header/footer).
    // Branding is config, not code — see the module note above to reskin.
    primaryColor: 'linear-gradient(270deg, #e9161f, #b10e16);',
    primaryDark: '#2A0905',
    accentColor: '#EB161F',
    accentHover: '#C93420',
    position: 'bottom-right',
    otpStaticString: '7fN9xQ2vL8mR5pK4zT6wY1cB',
  };

  const config = Object.assign(
    {},
    DEFAULTS,
    {
      apiBase: scriptTag?.dataset.apiBase || DEFAULTS.apiBase,
      botName: scriptTag?.dataset.botName || DEFAULTS.botName,
      otpStaticString: scriptTag?.dataset.otpStaticString || DEFAULTS.otpStaticString,
    },
    window.DishaChatbotConfig || {}
  );

  // Mobile regions offered in the country-code picker. `len` = digits in the
  // national number (without the leading 0), `re` = valid mobile pattern.
  // Must match COUNTRIES in backend/src/services/mobileService.js.
  const COUNTRIES = [
    { dial: '+91', label: 'IN +91', len: 10, re: /^[6-9]\d{9}$/ },
    { dial: '+1', label: 'US/CA +1', len: 10, re: /^[2-9]\d{2}[2-9]\d{6}$/ },
    { dial: '+44', label: 'UK +44', len: 10, re: /^7\d{9}$/ },
    { dial: '+61', label: 'AU +61', len: 9, re: /^4\d{8}$/ },
    { dial: '+971', label: 'AE +971', len: 9, re: /^5[024568]\d{7}$/ },
    { dial: '+974', label: 'QA +974', len: 8, re: /^[3567]\d{7}$/ },
  ];

  // ---- Chat persistence -------------------------------------------------
  // The session id lives in a first-party cookie on the host site for 24h
  // from when the chat started, so a refresh, or opening the chatbot on
  // another page of the same site (e.g. after following the results link),
  // continues the same conversation. The cookie is set on the site's parent
  // domain when possible, so dishaestate.com and uat.dishaestate.com share it.
  const SESSION_COOKIE = 'disha_chat_session';
  // Holds the SHA-256 hash of (static_string + mobile_number) for visitors who
  // have already verified their number, allowing them to bypass the OTP step.
  const VERIFIED_COOKIE = 'whatsapp_verified';
  const STATIC_SALT = config.otpStaticString || 'xxxxx';
  const SESSION_TTL_SECONDS = 24 * 60 * 60; // backend SESSION_RESUME_TTL_SECONDS

  function readCookie(name) {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
    return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
  }

  // Candidate cookie domains, broadest first: ["example.com", "uat.example.com"].
  // IPs and localhost get none (host-only cookie).
  function cookieDomains() {
    const host = location.hostname;
    if (!host || !host.includes('.') || /^[\d.]+$/.test(host)) return [];
    const parts = host.split('.');
    const out = [];
    for (let i = parts.length - 2; i >= 0; i -= 1) out.push(parts.slice(i).join('.'));
    return out;
  }

  function writeCookie(name, value) {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    const base = `${name}=${encodeURIComponent(value)}; Max-Age=${SESSION_TTL_SECONDS}; Path=/; SameSite=Lax${secure}`;
    // Browsers silently refuse public suffixes (e.g. "co.in"), so the first
    // domain that accepts a temporary probe is the site's broadest valid domain.
    for (const domain of cookieDomains()) {
      const probeName = `${name}_domain_probe`;
      const probeValue = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      document.cookie = `${probeName}=${probeValue}; Max-Age=60; Path=/; SameSite=Lax${secure}; Domain=.${domain}`;
      if (readCookie(probeName) !== probeValue) continue;

      // Remove any older host/narrow-domain copy so it cannot shadow this
      // parent-domain cookie on sibling subdomains.
      clearCookie(name);
      document.cookie = `${base}; Domain=.${domain}`;
      const written = readCookie(name) === value;
      document.cookie = `${probeName}=; Max-Age=0; Path=/; SameSite=Lax${secure}; Domain=.${domain}`;
      if (written) return true;
    }
    clearCookie(name);
    document.cookie = base;
    if (readCookie(name) === value) return true;
    console.error(`[DishaChatbot] Could not write the ${name} cookie.`);
    return false;
  }

  function clearCookie(name) {
    const expired = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    cookieDomains().forEach((domain) => { document.cookie = `${expired}; Domain=.${domain}`; });
    document.cookie = expired;
  }

  // Pure JavaScript SHA-256 implementation (used when crypto.subtle is unavailable)
  function sha256Js(str) {
    function rr(n, s) { return (n >>> s) | (n << (32 - s)); }
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    const bytes = typeof TextEncoder !== 'undefined'
      ? Array.from(new TextEncoder().encode(str))
      : unescape(encodeURIComponent(str)).split('').map((c) => c.charCodeAt(0));
    const l = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    const hi = Math.floor(l / 0x100000000);
    const lo = l >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

    const W = new Uint32Array(64);
    for (let i = 0; i < bytes.length; i += 64) {
      for (let t = 0; t < 16; t++) {
        const idx = i + t * 4;
        W[t] = ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>> 0;
      }
      for (let t = 16; t < 64; t++) {
        const s0 = (rr(W[t - 15], 7) ^ rr(W[t - 15], 18) ^ (W[t - 15] >>> 3)) >>> 0;
        const s1 = (rr(W[t - 2], 17) ^ rr(W[t - 2], 19) ^ (W[t - 2] >>> 10)) >>> 0;
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) >>> 0;
        const ch = ((e & f) ^ ((~e) & g)) >>> 0;
        const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
        const S0 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) >>> 0;
        const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e;
        e = (d + temp1) >>> 0;
        d = c; c = b; b = a;
        a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
  }

  async function sha256(str) {
    if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
      try {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_err) {}
    }
    return sha256Js(str);
  }

  const readSessionCookie = () => readCookie(SESSION_COOKIE);
  const writeSessionCookie = (value) => writeCookie(SESSION_COOKIE, value);
  const clearSessionCookie = () => clearCookie(SESSION_COOKIE);
  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    .toggle {
      position: fixed; bottom: 24px; right: 24px; background: ${config.accentColor}; color: #fff;
      width: 58px; height: 58px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
      cursor: pointer; box-shadow: 0 10px 25px rgba(226,64,43,.35); border: none; z-index: 999999;
      transition: transform .2s ease, background-color .2s ease;
    }
    .toggle:hover { transform: scale(1.05); background: ${config.accentHover}; }
    .window {
      position: fixed; bottom: 20px; right: 20px; width: 420px; max-width: calc(100vw - 40px); height: min(720px, calc(100vh - 40px), 82vh);
      height: min(720px, calc(100dvh - 40px), 82dvh);
      background: #fff; border-radius: 16px; box-shadow: 0 18px 40px rgba(0,0,0,.18); display: flex;
      flex-direction: column; overflow: hidden; z-index: 999999; transition: opacity .25s ease, transform .25s ease;
    }
    .window.hidden { opacity: 0; pointer-events: none; transform: translateY(16px); }
    .header { background: ${config.primaryColor}; color: #fff; min-height: 82px; padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; }
    .header-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .header-avatar { width: 36px; height: 36px; flex: none; border-radius: 50%; background: rgba(255,255,255,.12); color: #fff; display: grid; place-items: center; }
    .header-avatar svg { width: 24px; height: 24px; display: block; }
    .header .title { font-size: 1rem; font-weight: 600; }
    .header .tag { font-size: .75rem; font-weight: 700; color: rgba(255, 255, 255, .72); margin-top: 2px; }
    .header-actions { display: flex; align-items: center; gap: 10px; }
    .close-btn { width: 32px; height: 32px; display: grid; place-items: center; padding: 0; background: transparent; border: none; color: rgba(255,255,255,.72); cursor: pointer; font-size: 1.6rem; line-height: 1; }
    .close-btn:hover { color: #fff; }
    .section-progress {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
      padding: 8px 14px 6px; background: #fff; border-bottom: 1px solid #F0E4D8;
    }
    .section-progress-item {
      min-width: 0; display: grid; justify-items: center; gap: 5px;
      color: #A79990; font-size: .66rem; font-weight: 600; text-align: center;
    }
    .section-progress-item::before {
      content: ''; width: 100%; height: 4px; border-radius: 999px; background: #E9DED4;
    }
    .section-progress-item.active { color: ${config.accentColor}; }
    .section-progress-item.active::before { background: ${config.accentColor}; }
    .section-progress-item.complete { color: #75675F; }
    .section-progress-item.complete::before { background: #D8B7A5; }
    .section-progress-label { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .body { flex: 1; padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; background: #fff; }
    .body { scrollbar-color: #D8B7A5 #fff; scrollbar-width: thin; }
    .body::-webkit-scrollbar { width: 8px; }
    .body::-webkit-scrollbar-track { background: #fff; }
    .body::-webkit-scrollbar-thumb { background: #D8B7A5; border: 2px solid #fff; border-radius: 8px; }
    .body::-webkit-scrollbar-thumb:hover { background: ${config.accentHover}; }
    .row { display: flex; width: 100%; flex-direction: column; gap: 4px; }
    .row.bot { align-items: flex-start; }
    .row.user { align-items: flex-end; }
    .bubble { position: relative; max-width: 80%; min-width: 84px; padding: 10px 14px 24px; font-size: .88rem; line-height: 1.4; border-radius: 12px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
    .date-separator { align-self: center; color: #8A7B72; background: #F8F3EE; border-radius: 20px; font-size: .68rem; line-height: 1.2; padding: 5px 10px; }
    .message-time { position: absolute; right: 10px; bottom: 6px; white-space: nowrap; color: #8A7B72; font-size: .65rem; line-height: 1.2; }
    .row.user .message-time { color: rgba(255,255,255,.75); }
    .row.bot .bubble { background: #F5E9DE; color: #241C18; border-bottom-left-radius: 2px; }
    .row.user .bubble { background: ${config.accentColor}; color: #fff; border-bottom-right-radius: 2px; }
    .bubble a { color: ${config.accentColor}; font-weight: 600; text-decoration: underline; overflow-wrap: anywhere; word-break: break-all; }
    .row.user .bubble a { color: #fff; }
    .options { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
    .options.searchable, .options.multiple { display: block; width: 100%; }
    .options-tools { display: flex; align-items: center; gap: 12px; margin-bottom: 9px; }
    .options-search { width: 100%; min-width: 0; height: 38px; border: 1px solid #E8D9C9; border-radius: 9px; padding: 0 11px; color: #241C18; font-size: .82rem; outline: 0; }
    .options-search:focus { border-color: ${config.accentColor}; box-shadow: 0 0 0 2px rgba(235,22,31,.1); }
    .options-count { color: #8A7B72; font-size: .7rem; white-space: nowrap; }
    .options-list { display: flex; flex-wrap: wrap; gap: 8px; }
    .options-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 9px; }
    .options-list.scrollable-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); max-height: 230px; overflow-y: auto; align-content: start; padding: 1px 5px 5px 1px; scrollbar-color: #D8B7A5 #fff; scrollbar-width: thin; }
    .scrollable-options::-webkit-scrollbar { width: 7px; }
    .scrollable-options::-webkit-scrollbar-thumb { background: #D8B7A5; border: 2px solid #fff; border-radius: 8px; }
    .scrollable-options .chip { min-width: 0; overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; border-radius: 9px; }
    .options-empty { grid-column: 1 / -1; padding: 14px 8px; color: #8A7B72; font-size: .8rem; text-align: center; }
    .property-results { display: grid; gap: 9px; width: 100%; margin-top: 3px; }
    .property-card { display: grid; grid-template-columns: 92px minmax(0, 1fr); min-height: 92px; overflow: hidden; border: 1px solid #E8D9C9; border-radius: 10px; background: #fff; }
    .property-card-image { width: 92px; height: 100%; min-height: 92px; object-fit: cover; background: #F5E9DE; }
    .property-card-content { display: flex; min-width: 0; flex-direction: column; justify-content: center; gap: 4px; padding: 9px 11px; }
    .property-card-title { overflow: hidden; color: #241C18; font-size: .82rem; font-weight: 600; line-height: 1.3; text-overflow: ellipsis; }
    .property-card-title-link { color: inherit; text-decoration: none; }
    .property-card-title-link:hover { color: ${config.accentColor}; text-decoration: underline; }
    .property-card-title-link:focus-visible { outline: 2px solid ${config.accentColor}; outline-offset: 2px; }
    .property-card-price { color: ${config.accentColor}; font-size: .78rem; font-weight: 700; }
    .property-card-details { color: #75675F; font-size: .68rem; line-height: 1.35; overflow-wrap: anywhere; }
    .chip { background: #fff; border: 1px solid #E8D9C9; color: #241C18; padding: 7px 12px; border-radius: 10px; font-size: .8rem; font-weight: 500; cursor: pointer; }
    .chip.selected { background: #FDECEA; border-color: ${config.accentColor}; color: ${config.accentColor}; }
    .chip.continue { background: ${config.accentColor}; border-color: ${config.accentColor}; color: #fff; }
    .chip.continue:hover { background: ${config.accentHover}; border-color: ${config.accentHover}; color: #fff; }
    .chip:disabled { cursor: not-allowed; opacity: .5; }
    .otp-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .otp-actions .chip:disabled { opacity: .55; cursor: not-allowed; border-color: #E8D9C9; color: #8A7B72; background: #fff; }
    .chip.back { color: #6B5A50; border-style: dashed; }
    .chip:hover { border-color: ${config.accentColor}; color: ${config.accentColor}; background: #FDECEA; }
    .footer { padding: 12px; background: #fff; border-top: 1px solid #F0E4D8; display: flex; gap: 8px; }
    .footer.hidden { display: none; }
    .footer select { flex: none; padding: 0 8px; border: 1px solid #E8D9C9; border-radius: 20px; font-size: .8rem; background: #fff; color: #241C18; outline: none; cursor: pointer; }
    .footer select:focus { border-color: ${config.accentColor}; }
    .footer select.hidden { display: none; }
    .footer input { flex: 1; padding: 10px 14px; border: 1px solid #E8D9C9; border-radius: 20px; font-size: .88rem; outline: none; min-width: 0; }
    .footer input.hidden { display: none; }
    .footer input:focus { border-color: ${config.accentColor}; }
    .budget-form { display: grid; gap: 10px; width: 100%; }
    .budget-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .budget-field { display: grid; gap: 5px; color: #75675F; font-size: .75rem; }
    .budget-field select { width: 100%; min-width: 0; box-sizing: border-box; padding: 9px 10px; border: 1px solid #E8D9C9; border-radius: 9px; color: #241C18; font-size: .85rem; outline: 0; background: #fff; cursor: pointer; }
    .budget-field select:focus { border-color: ${config.accentColor}; }
    .budget-error { color: #B10E16; font-size: .75rem; }
    .budget-actions { display: flex; gap: 8px; }
    .otp-inputs { display: flex; flex: 1; min-width: 0; justify-content: center; gap: 8px; }
    .otp-inputs.hidden { display: none; }
    .otp-digit { width: 42px; height: 48px; flex: 1; min-width: 0; max-width: 48px; border: 1px solid #E8D9C9; border-radius: 10px; padding: 0; text-align: center; font-size: 1.1rem; outline: 0; color: #241C18; }
    .otp-digit:focus { border-color: ${config.accentColor}; box-shadow: 0 0 0 2px rgba(235,22,31,.12); }
    .footer button { background: ${config.accentColor}; color: #fff; border: none; border-radius: 20px; padding: 0 16px; font-size: .88rem; font-weight: 500; cursor: pointer; }
    .footer button:disabled { opacity: .5; cursor: not-allowed; }
    .typing { display: inline-flex; gap: 4px; align-items: center; padding: 8px 12px; }
    .typing span { width: 6px; height: 6px; background: #C9B8A8; border-radius: 50%; animation: blink 1.2s infinite ease-in-out; }
    .typing span:nth-child(2) { animation-delay: .2s; }
    .typing span:nth-child(3) { animation-delay: .4s; }
    @keyframes blink { 0%, 80%, 100% { opacity: .3; transform: scale(.8); } 40% { opacity: 1; transform: scale(1.1); } }
    @media (max-width: 640px) {
      .window {
        bottom: 12px; right: 12px; width: calc(100% - 24px); max-width: none;
        height: min(680px, calc(100vh - 24px), 82vh); border-radius: 14px;
        height: min(680px, calc(100dvh - 24px), 82dvh);
      }
      .toggle { bottom: 16px; right: 16px; }
      .header { min-height: 72px; padding: 10px 14px; }
      .section-progress { padding-inline: 10px; }
      .body { padding: 12px; }
    }
  `;

  const MARKUP = `
    <button class="toggle" id="toggle" aria-label="Open chat">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
    </button>
    <div class="window hidden" id="window">
      <header class="header">
        <div class="header-brand">
          <div class="header-avatar"><svg viewBox="0 0 128 128" fill="currentColor" aria-hidden="true"><path d="M71,75.82045c0,5.03314,3.07471,8.97552,7,8.97552s7-3.94237,7-8.97552-3.07471-8.97552-7-8.97552S71,70.7873,71,75.82045Zm10,0c0,2.93827-1.58105,4.9864-3,4.9864s-3-2.04812-3-4.9864,1.58105-4.9864,3-4.9864S81,72.88217,81,75.82045Z"/><path d="M43,75.82045c0,5.03314,3.07471,8.97552,7,8.97552s7-3.94237,7-8.97552-3.07471-8.97552-7-8.97552S43,70.7873,43,75.82045Zm10,0c0,2.93827-1.58105,4.9864-3,4.9864s-3-2.04812-3-4.9864,1.58105-4.9864,3-4.9864S53,72.88217,53,75.82045Z"/><path d="M81.93384,111.03067A14.05354,14.05354,0,0,1,75.67218,118a40.72732,40.72732,0,0,0,22.76544-17.33333,86.23218,86.23218,0,0,1-9.97247,5.67537A36.67357,36.67357,0,0,1,81.93384,111.03067Z"/><path d="M46.04767,111.02063A37.52231,37.52231,0,0,1,28.183,87.38412a13.05723,13.05723,0,0,1-3.13745,3.58641,41.0774,41.0774,0,0,0,27.24988,27.02028A14.05467,14.05467,0,0,1,46.04767,111.02063Z"/><path d="M26,66.84493a8.99021,8.99021,0,0,0-6.95642-8.7332C19.95148,33.62647,39.76343,13.98912,64,13.98912c22.89893,0,41.84424,17.53146,44.63293,40.11694a12.19675,12.19675,0,0,1,4.01636-.1095C109.78516,29.258,89.06689,10,64,10,37.56628,10,15.96753,31.41406,15.04425,58.08915a9.00861,9.00861,0,0,0-6.82269,6.80054,8.96725,8.96725,0,0,0,0,17.87239A8.9994,8.9994,0,0,0,26,80.80684ZM8,78.71149a4.98363,4.98363,0,0,1,0-9.7712Z"/><path d="M100.82184,88.84814a76.53546,76.53546,0,0,1-22.53143,13.22327A10.009,10.009,0,0,0,69,95.766H59a9.97283,9.97283,0,1,0,0,19.94559H69a9.99216,9.99216,0,0,0,9.9834-9.6455,80.77363,80.77363,0,0,0,24.78552-14.49239A13.08529,13.08529,0,0,1,100.82184,88.84814Z"/><path d="M119.77844,64.88969A8.9994,8.9994,0,0,0,102,66.84493V80.80684a8.9994,8.9994,0,0,0,17.77844,1.95524,8.96725,8.96725,0,0,0,0-17.87239ZM120,78.71149v-9.7712a4.98363,4.98363,0,0,1,0,9.7712Z"/><path d="M98,66.84473a12.981,12.981,0,0,1,6.82886-11.41437A43.86941,43.86941,0,0,0,98.772,42.11548a22.0195,22.0195,0,0,0-4.3916-4.87146,21.19639,21.19639,0,0,0-3.39844-2.25555,14.68543,14.68543,0,0,0-1.41309-.63306,5.31756,5.31756,0,0,1-1.55908-.81226c-7.0332-6.77838-15.1626-9.72931-26.2915-9.57544-14.519.20258-25.36328,5.91553-33.15283,17.46509a38.254,38.254,0,0,0-4.83862,10.61542c-.20514,1.12177-.37549,2.25684-.49243,3.40979A12.90467,12.90467,0,0,1,30,66.84473V77.24384c1.28967-2.63049,2.72412-5.61487,3.54688-7.51715,2.2915-5.3,7.12842-8.93848,12.32275-9.26862a41.23306,41.23306,0,0,1,7.62988.45575,43.42422,43.42422,0,0,0,8.90234.44214,43.85363,43.85363,0,0,0,16.31836-4.55688c1.769,1.28363,6.18115,4.52966,8.938,6.9566A54.87121,54.87121,0,0,1,97.0127,74.83679c.24408.41724.59741,1.11792.9873,1.92847Z"/></svg></div>
          <div>
            <div class="title">${config.botName}</div>
            <div class="tag">${config.tagline}</div>
          </div>
        </div>
        <div class="header-actions">
          <button class="close-btn" id="closeBtn">&times;</button>
        </div>
      </header>
      <nav class="section-progress" id="sectionProgress" aria-label="Property search progress">
        <div class="section-progress-item" data-section="verification"><span class="section-progress-label">Verification</span></div>
        <div class="section-progress-item" data-section="property"><span class="section-progress-label">Property</span></div>
        <div class="section-progress-item" data-section="details"><span class="section-progress-label">Details</span></div>
        <div class="section-progress-item" data-section="location"><span class="section-progress-label">Location</span></div>
      </nav>
      <div class="body" id="body"></div>
      <form class="footer" id="form">
        <select id="country" class="hidden" aria-label="Country code">
          ${COUNTRIES.map((c) => `<option value="${c.dial}">${c.label}</option>`).join('')}
        </select>
        <div class="otp-inputs hidden" id="otpInputs" role="group" aria-label="One-time verification code"></div>
        <input type="text" id="input" placeholder="Type here..." autocomplete="off" />
        <button type="submit" id="sendBtn">Send</button>
      </form>
    </div>
  `;

  class DishaChatbot {
    constructor(root) {
      this.shadow = root.attachShadow({ mode: 'open' });
      this.shadow.innerHTML = `<style>${STYLES}</style>${MARKUP}`;
      this.el = {
        toggle: this.shadow.getElementById('toggle'),
        window: this.shadow.getElementById('window'),
        close: this.shadow.getElementById('closeBtn'),
        sectionProgress: this.shadow.getElementById('sectionProgress'),
        body: this.shadow.getElementById('body'),
        country: this.shadow.getElementById('country'),
        otpInputs: this.shadow.getElementById('otpInputs'),
        form: this.shadow.getElementById('form'),
        input: this.shadow.getElementById('input'),
        send: this.shadow.getElementById('sendBtn'),
      };
      this.sessionId = null;
      this._lastKnownState = null;
      this._lastMessageDateKey = null;
      this._pendingLocationSectorIds = [];
      this.mode = 'text'; // 'text' | 'options' | 'locked'
      this._setInputMode({ disabled: true });
      this._bind();
    }

    _updateProgress(state) {
      const verificationStates = new Set([
        'COLLECT_NAME', 'VERIFY_NAME', 'COLLECT_MOBILE', 'SEND_OTP', 'VERIFY_OTP',
      ]);
      const propertyStates = new Set([
        'PROPERTY_CATEGORY', 'PROPERTY_FOR',
      ]);
      const detailsStates = new Set([
        'CONSTRUCTION_STATUS', 'OFFICE_AREA', 'FURNISHING', 'BUDGET',
        'PROPERTY_SUBCATEGORY', 'PROPERTY_CONFIGURATION',
      ]);
      let activeSection = 'verification';
      if (detailsStates.has(state)) activeSection = 'details';
      else if (propertyStates.has(state)) activeSection = 'property';
      else if (!verificationStates.has(state)) activeSection = 'location';

      const sectionOrder = ['verification', 'property', 'details', 'location'];
      const activeIndex = sectionOrder.indexOf(activeSection);
      this.el.sectionProgress.querySelectorAll('.section-progress-item').forEach((item, index) => {
        item.classList.toggle('active', index === activeIndex);
        item.classList.toggle('complete', index < activeIndex);
      });
    }

    _bind() {
      this.el.toggle.addEventListener('click', () => this._toggleWindow());
      this.el.close.addEventListener('click', () => this.el.window.classList.add('hidden'));
      this.el.form.addEventListener('submit', (e) => this._onSubmit(e));
      this.el.input.addEventListener('input', () => this._filterInput());
      this.el.country.addEventListener('change', () => {
        this._applyCountry();
        this.el.input.focus();
      });
    }

    // Digits-only fields (mobile number, OTP): strip anything that isn't a
    // digit as the user types or pastes, and cap the length. A pasted
    // "+91 98765 43210" / "09876543210" is reduced to the 10-digit number.
    _filterInput() {
      const f = this._inputFilter;
      if (!f) return;
      let digits = this.el.input.value.replace(/\D/g, '');
      if (f === 'name') {
        // Letters, spaces and . ' - only; no leading spaces; max NAME_MAX_LENGTH.
        const cleaned = this.el.input.value.replace(/[^a-zA-Z\s.'-]/g, '').replace(/^\s+/, '').replace(/\s{2,}/g, ' ').slice(0, NAME_MAX_LENGTH);
        if (cleaned !== this.el.input.value) this.el.input.value = cleaned;
        return;
      }
      if (f === 'mobile') {
        // Pasted with the country code or a trunk "0" in front → keep the national part.
        const c = this._country();
        const cc = c.dial.slice(1);
        if (digits.length === c.len + cc.length && digits.startsWith(cc)) digits = digits.slice(cc.length);
        // No supported region has a mobile number starting with 0 once the
        // trunk prefix is dropped (050… → 50…, 07911… → 7911…).
        digits = digits.replace(/^0+/, '');
      }
      digits = digits.slice(0, this.el.input.maxLength > 0 ? this.el.input.maxLength : undefined);
      if (digits !== this.el.input.value) this.el.input.value = digits;
    }

    _country() {
      return COUNTRIES.find((c) => c.dial === this.el.country.value) || COUNTRIES[0];
    }

    // Length limit + placeholder follow the selected country.
    _applyCountry() {
      const c = this._country();
      this.el.input.maxLength = c.len;
      this.el.input.placeholder = `${c.len}-digit mobile number`;
      this._filterInput();
    }

    _otpValue() {
      return (this._otpBoxes || []).map((input) => input.value).join('');
    }

    _setOtpDigits(value) {
      const digits = String(value || '').replace(/\D/g, '').slice(0, this._otpLength || 4);
      (this._otpBoxes || []).forEach((input, index) => { input.value = digits[index] || ''; });
      const focusIndex = Math.min(digits.length, (this._otpBoxes || []).length - 1);
      this._otpBoxes?.[focusIndex]?.focus();
    }

    _setupOtpInputs(length) {
      this._otpLength = length;
      this.el.otpInputs.replaceChildren();
      this._otpBoxes = Array.from({ length }, () => document.createElement('input'));
      this._otpBoxes.forEach((input, index) => {
        input.type = 'text';
        input.inputMode = 'numeric';
        input.autocomplete = index === 0 ? 'one-time-code' : 'off';
        input.maxLength = length;
        input.className = 'otp-digit';
        input.setAttribute('aria-label', `Digit ${index + 1} of ${length}`);
        input.addEventListener('input', () => {
          const digits = input.value.replace(/\D/g, '');
          if (digits.length > 1) {
            this._setOtpDigits(digits);
            return;
          }
          input.value = digits;
          if (digits && this._otpBoxes[index + 1]) this._otpBoxes[index + 1].focus();
        });
        input.addEventListener('paste', (event) => {
          const digits = event.clipboardData?.getData('text') || '';
          if (!/\d/.test(digits)) return;
          event.preventDefault();
          this._setOtpDigits(digits);
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Backspace' && !input.value && this._otpBoxes[index - 1]) {
            this._otpBoxes[index - 1].focus();
          } else if (event.key === 'ArrowLeft' && this._otpBoxes[index - 1]) {
            event.preventDefault();
            this._otpBoxes[index - 1].focus();
          } else if (event.key === 'ArrowRight' && this._otpBoxes[index + 1]) {
            event.preventDefault();
            this._otpBoxes[index + 1].focus();
          } else if (event.key === 'Enter') {
            event.preventDefault();
            this.el.form.requestSubmit();
          }
        });
        this.el.otpInputs.appendChild(input);
      });
      this.el.otpInputs.classList.remove('hidden');
      this._otpBoxes[0]?.focus();
    }

    // "Resend OTP" (with a countdown) + "Change number" under the OTP prompt.
    // resendAfter: seconds until resend is allowed; null = resend unavailable
    // (per-session limit reached), only "Change number" is offered.
    _renderOtpActions(resendAfter) {
      this._clearOtpActions();
      const row = document.createElement('div');
      row.className = 'otp-actions';

      if (resendAfter !== null) {
        const resend = document.createElement('button');
        resend.type = 'button';
        resend.className = 'chip';
        let left = Math.max(0, Number(resendAfter) || 0);
        const paint = () => {
          resend.disabled = left > 0;
          resend.textContent = left > 0 ? `Resend OTP in ${left}s` : 'Resend OTP';
        };
        paint();
        if (left > 0) {
          this._otpTimer = setInterval(() => {
            left -= 1;
            paint();
            if (left <= 0) { clearInterval(this._otpTimer); this._otpTimer = null; }
          }, 1000);
        }
        resend.addEventListener('click', () => this._resendOtp());
        row.appendChild(resend);
      }

      const change = document.createElement('button');
      change.type = 'button';
      change.className = 'chip';
      change.textContent = 'Change number';
      change.addEventListener('click', () => this._changeMobile());
      row.appendChild(change);

      this._otpActionsEl = row;
      this.el.body.appendChild(row);
      this.el.body.scrollTop = this.el.body.scrollHeight;
    }

    _clearOtpActions() {
      if (this._otpTimer) { clearInterval(this._otpTimer); this._otpTimer = null; }
      if (this._otpActionsEl) { this._otpActionsEl.remove(); this._otpActionsEl = null; }
    }

    // Keeps the OTP buttons as the last thing in the chat after new messages.
    _keepOtpActionsLast() {
      if (this._otpActionsEl) {
        this.el.body.appendChild(this._otpActionsEl);
        this.el.body.scrollTop = this.el.body.scrollHeight;
      }
    }

    async _resendOtp() {
      if (!this.sessionId || this._busy) return;
      this._busy = true;
      this._clearOtpActions();
      this._addMessage('Resend OTP', 'user');
      try {
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/otp/resend`, { method: 'POST' }));
      } catch (err) {
        this._showApiRecovery(err.message);
        this._renderOtpActions(0);
      } finally {
        this._busy = false;
      }
    }

    async _changeMobile() {
      if (!this.sessionId || this._busy) return;
      this._busy = true;
      this._clearOtpActions();
      this._addMessage('Change number', 'user');
      try {
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/mobile/change`, { method: 'POST' }));
      } catch (err) {
        this._showApiRecovery(err.message);
      } finally {
        this._busy = false;
      }
    }

    async _toggleWindow() {
      const wasHidden = this.el.window.classList.contains('hidden');
      this.el.window.classList.toggle('hidden');
      if (wasHidden && !this.sessionId && !this._opening) {
        this._opening = true;
        try {
          if (!(await this._resume())) await this._start();
        } catch (err) {
          this._showApiRecovery(err.message);
        } finally {
          this._opening = false;
        }
      }
    }

    async _api(path, options) {
      const res = await fetch(`${config.apiBase}${path}`, {
        method: options?.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: options?.body ? JSON.stringify(options.body) : undefined,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || `Request to ${path} failed.`);
      }
      return json.data;
    }

    _showApiRecovery(message) {
      this._addMessage(message || 'The request failed. Please reconnect or return to the home menu.', 'bot');
      if (!this.sessionId) return;
      this._addOptions([
        { id: 'reconnect', label: 'Reconnect' },
        { id: 'home', label: 'Go to home' },
      ], (option) => (option.id === 'reconnect' ? this._reconnect() : this._mainMenu()));
    }

    async _reconnect() {
      if (!this.sessionId || this._busy) return;
      this._busy = true;
      try {
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/reconnect`, { method: 'POST' }));
      } catch (err) {
        this._showApiRecovery(err.message);
      } finally {
        this._busy = false;
      }
    }

    _appendMessageTime(bubble, timestamp = new Date()) {
      const date = new Date(timestamp);
      const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
      const dateKey = `${validDate.getFullYear()}-${validDate.getMonth()}-${validDate.getDate()}`;
      if (dateKey !== this._lastMessageDateKey) {
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        const localDateKey = (value) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
        const separator = document.createElement('div');
        separator.className = 'date-separator';
        separator.textContent = dateKey === localDateKey(today)
          ? 'Today'
          : dateKey === localDateKey(yesterday)
            ? 'Yesterday'
            : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(validDate);
        this.el.body.appendChild(separator);
        this._lastMessageDateKey = dateKey;
      }
      const time = document.createElement('time');
      time.className = 'message-time';
      time.dateTime = validDate.toISOString();
      time.textContent = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
        .format(validDate)
        .toLowerCase();
      bubble.appendChild(time);
    }

    _addMessage(text, sender, timestamp = new Date()) {
      const row = document.createElement('div');
      row.className = `row ${sender}`;
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = text;
      row.appendChild(bubble);
      this._appendMessageTime(bubble, timestamp);
      this.el.body.appendChild(row);
      this.el.body.scrollTop = this.el.body.scrollHeight;
    }

    _addLinkMessage(url, label) {
      const row = document.createElement('div');
      row.className = 'row bot';
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = label || url;
      bubble.appendChild(link);
      row.appendChild(bubble);
      this._appendMessageTime(bubble);
      this.el.body.appendChild(row);
      this.el.body.scrollTop = this.el.body.scrollHeight;
    }

    _addPropertyCards(properties) {
      if (!Array.isArray(properties) || properties.length === 0) return;
      const list = document.createElement('div');
      list.className = 'property-results';
      properties.forEach((property) => {
        const card = document.createElement('article');
        card.className = 'property-card';
        const imageUrl = property.image;
        if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
          const image = document.createElement('img');
          image.className = 'property-card-image';
          image.src = imageUrl;
          image.alt = property.imageAlt || property.name || 'Property image';
          image.loading = 'lazy';
          image.referrerPolicy = 'no-referrer';
          image.addEventListener('error', () => image.remove(), { once: true });
          card.appendChild(image);
        }
        const content = document.createElement('div');
        content.className = 'property-card-content';
        let detailUrl = '';
        try {
          const url = new URL(property.detailUrl);
          if (url.protocol === 'https:' || url.protocol === 'http:') detailUrl = url.href;
        } catch (_err) { /* show a plain title when the detail URL is invalid */ }
        const title = document.createElement(detailUrl ? 'a' : 'div');
        title.className = 'property-card-title';
        title.textContent = property.name || 'Property';
        if (detailUrl) {
          title.classList.add('property-card-title-link');
          title.href = detailUrl;
          title.target = '_blank';
          title.rel = 'noopener noreferrer';
        }
        content.appendChild(title);
        if (property.price) {
          const price = document.createElement('div');
          price.className = 'property-card-price';
          price.textContent = property.price;
          content.appendChild(price);
        }
        const details = [property.propertyType, property.configuration, property.location].filter(Boolean);
        if (details.length) {
          const summary = document.createElement('div');
          summary.className = 'property-card-details';
          summary.textContent = details.join(' · ');
          content.appendChild(summary);
        }
        card.appendChild(content);
        list.appendChild(card);
      });
      this.el.body.appendChild(list);
      this.el.body.scrollTop = this.el.body.scrollHeight;
    }

    // { withBack: true } appends a "Back" chip that steps the workflow back one
    // step (server-side BACK_MAP) — shown from sub-category selection onwards.
    _addOptions(options, onSelect, { withBack = false, multiple = false, selectedIds = [], searchable = false } = {}) {
      const container = document.createElement('div');
      container.className = 'options';
      const choices = options || [];
      const useSearch = searchable || choices.length > 10;
      if (multiple) container.classList.add('multiple');
      let optionList = container;
      let optionActions = null;
      let searchInput = null;
      let selectedCount = null;
      let emptyState = null;
      const optionChips = [];
      let matchingCount = choices.length;
      if (useSearch) {
        container.classList.add('searchable');
        const tools = document.createElement('div');
        tools.className = 'options-tools';
        searchInput = document.createElement('input');
        searchInput.type = 'search';
        searchInput.className = 'options-search';
        searchInput.placeholder = searchable ? 'Search localities' : 'Search options';
        searchInput.setAttribute('aria-label', searchInput.placeholder);
        selectedCount = document.createElement('span');
        selectedCount.className = 'options-count';
        tools.append(searchInput, selectedCount);
        optionList = document.createElement('div');
        optionList.className = 'options-list scrollable-options';
        optionActions = document.createElement('div');
        optionActions.className = 'options-actions';
        emptyState = document.createElement('div');
        emptyState.className = 'options-empty';
        emptyState.textContent = searchable ? 'No localities match your search.' : 'No options match your search.';
        emptyState.hidden = true;
        container.append(tools, optionList, optionActions);
      } else if (multiple) {
        optionList = document.createElement('div');
        optionList.className = 'options-list';
        optionActions = document.createElement('div');
        optionActions.className = 'options-actions';
        container.append(optionList, optionActions);
      }
      const availableIds = new Set(choices.map((option) => String(option.id)));
      const selected = new Set(selectedIds.map(String).filter((id) => availableIds.has(id)));
      let continueButton = null;
      const updateSelectedCount = () => {
        if (selectedCount) {
          selectedCount.textContent = multiple
            ? `${selected.size} selected · ${matchingCount} found`
            : `${matchingCount} found`;
        }
      };
      const updateContinue = () => {
        if (continueButton) continueButton.disabled = selected.size === 0;
        updateSelectedCount();
      };
      if (withBack) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'chip back';
        back.textContent = '\u2039 Back';
        back.addEventListener('click', () => {
          container.remove();
          this._addMessage('Back', 'user');
          this._back();
        });
        // appended after the real options below
        container._backChip = back;
      }
      choices.forEach((opt) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        const optionId = String(opt.id);
        const isSelected = selected.has(optionId);
        chip.className = `chip${multiple && isSelected ? ' selected' : ''}`;
        chip.textContent = opt.label;
        chip.title = opt.label;
        chip.dataset.searchText = opt.label.toLocaleLowerCase();
        optionChips.push(chip);
        if (multiple) {
          chip.setAttribute('aria-pressed', String(isSelected));
          chip.addEventListener('click', () => {
            if (selected.has(optionId)) {
              selected.delete(optionId);
              chip.classList.remove('selected');
              chip.setAttribute('aria-pressed', 'false');
            } else {
              selected.add(optionId);
              chip.classList.add('selected');
              chip.setAttribute('aria-pressed', 'true');
            }
            updateContinue();
          });
        } else {
          chip.addEventListener('click', () => {
            container.remove();
            this._addMessage(opt.label, 'user');
            onSelect(opt);
          });
        }
        optionList.appendChild(chip);
      });
      if (emptyState) optionList.appendChild(emptyState);
      if (container._backChip) (optionActions || optionList).appendChild(container._backChip);
      if (multiple) {
        continueButton = document.createElement('button');
        continueButton.type = 'button';
        continueButton.className = 'chip continue';
        continueButton.textContent = 'Continue';
        continueButton.disabled = selected.size === 0;
        continueButton.addEventListener('click', () => {
          if (!selected.size) return;
          const selectedOptions = choices.filter((option) => selected.has(String(option.id)));
          container.remove();
          this._addMessage(selectedOptions.map((option) => option.label).join(', '), 'user');
          onSelect(selectedOptions);
        });
        (optionActions || optionList).appendChild(continueButton);
      }
      if (searchInput) {
        updateSelectedCount();
        searchInput.addEventListener('input', () => {
          const query = searchInput.value.trim().toLocaleLowerCase();
          matchingCount = 0;
          optionChips.forEach((chip) => {
            const matches = chip.dataset.searchText.includes(query);
            chip.hidden = !matches;
            if (matches) matchingCount += 1;
          });
          emptyState.hidden = matchingCount > 0;
          updateSelectedCount();
        });
      }
      this.el.body.appendChild(container);
      this.el.body.scrollTop = this.el.body.scrollHeight;
    }

    async _typingDelay(ms = 450) {
      const row = document.createElement('div');
      row.className = 'row bot';
      row.innerHTML = '<div class="bubble typing"><span></span><span></span><span></span></div>';
      this.el.body.appendChild(row);
      this.el.body.scrollTop = this.el.body.scrollHeight;
      await new Promise((resolve) => setTimeout(resolve, ms));
      row.remove();
    }

    _setInputMode({
      placeholder = 'Type here...', type = 'text', disabled = false, hidden = false,
      filter = null, maxLength = null, inputMode = 'text', autocomplete = 'off', showCountry = false,
      min = null, step = null,
    } = {}) {
      this.el.otpInputs.classList.add('hidden');
      this.el.input.classList.remove('hidden');
      this.el.country.classList.toggle('hidden', !showCountry);
      this._inputFilter = filter; // null | 'mobile' | 'digits'
      this.el.input.value = '';
      this.el.input.placeholder = placeholder;
      this.el.input.type = type;
      this.el.input.inputMode = inputMode;
      this.el.input.autocomplete = autocomplete;
      if (maxLength) this.el.input.maxLength = maxLength; else this.el.input.removeAttribute('maxlength');
      if (min != null) this.el.input.min = String(min); else this.el.input.removeAttribute('min');
      if (step != null) this.el.input.step = String(step); else this.el.input.removeAttribute('step');
      this.el.input.disabled = disabled;
      this.el.send.disabled = disabled;
      this.el.form.classList.toggle('hidden', hidden);
    }

    _addBudgetForm(session = {}, reply = {}) {
      const form = document.createElement('form');
      form.className = 'budget-form';
      const isRent = session.propertyFor === 'Rent';
      const isCommercialRent = isRent && reply.budgetType === 'commercial';
      const budgetOptions = isCommercialRent
        ? COMMERCIAL_RENT_BUDGET_OPTIONS
        : isRent
          ? RENT_BUDGET_OPTIONS
          : BUY_BUDGET_OPTIONS.map(([lakh, label]) => [lakh * 100000, label]);

      const fields = document.createElement('div');
      fields.className = 'budget-fields';
      const createBudgetSelect = (name, ariaLabel, placeholder, initialBudget, isMax = false) => {
        const select = document.createElement('select');
        select.name = name;
        select.setAttribute('aria-label', ariaLabel);
        select.required = true;

        const emptyOption = document.createElement('option');
        emptyOption.value = '';
        emptyOption.textContent = placeholder;
        select.appendChild(emptyOption);
        budgetOptions.forEach(([amount, label], index) => {
          const option = document.createElement('option');
          option.value = isRent && isMax && index === budgetOptions.length - 1
            ? 'unlimited'
            : String(amount);
          option.textContent = label;
          select.appendChild(option);
        });

        if (initialBudget != null) select.value = String(Number(initialBudget));
        else if (isRent && isMax && session.minBudget != null) select.value = 'unlimited';
        return select;
      };

      const minField = document.createElement('label');
      minField.className = 'budget-field';
      const minSelect = createBudgetSelect(
        'minBudget', 'Min budget', 'Min', session.minBudget
      );
      minField.append(isRent ? 'Minimum monthly rent' : 'Minimum budget', minSelect);

      const maxField = document.createElement('label');
      maxField.className = 'budget-field';
      const maxSelect = createBudgetSelect(
        'maxBudget', 'Max budget', 'Max', session.maxBudget, true
      );
      maxField.append(isRent ? 'Maximum monthly rent' : 'Maximum budget', maxSelect);
      fields.append(minField, maxField);

      const error = document.createElement('div');
      error.className = 'budget-error';
      error.setAttribute('role', 'alert');
      error.hidden = true;
      const rangeErrorMessage = 'Maximum budget must be greater than or equal to minimum budget.';
      const validateBudgetRange = () => {
        const minBudget = Number(minSelect.value);
        const maxBudget = Number(maxSelect.value);
        const invalidRange = minBudget > 0 && maxBudget > 0 && maxBudget < minBudget;
        maxSelect.setCustomValidity(invalidRange ? rangeErrorMessage : '');
        if (invalidRange) {
          maxSelect.setAttribute('aria-invalid', 'true');
          error.textContent = rangeErrorMessage;
          error.hidden = false;
        } else {
          maxSelect.removeAttribute('aria-invalid');
          if (error.textContent === rangeErrorMessage) error.hidden = true;
        }
      };
      minSelect.addEventListener('change', validateBudgetRange);
      maxSelect.addEventListener('change', validateBudgetRange);
      validateBudgetRange();

      const actions = document.createElement('div');
      actions.className = 'budget-actions';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'chip back';
      back.textContent = '\u2039 Back';
      back.addEventListener('click', () => {
        form.remove();
        this._addMessage('Back', 'user');
        this._back();
      });
      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'chip continue';
      submit.textContent = 'Continue';
      actions.append(back, submit);
      form.append(fields, error, actions);

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const minBudget = Number(minSelect.value);
        const maxBudget = isRent && maxSelect.value === 'unlimited'
          ? null
          : Number(maxSelect.value);
        if (!Number.isFinite(minBudget) || minBudget <= 0
          || (maxBudget !== null && (!Number.isFinite(maxBudget) || maxBudget <= 0))) {
          error.textContent = 'Enter positive numbers for both budget amounts.';
          error.hidden = false;
          return;
        }
        if (maxBudget !== null && maxBudget < minBudget) {
          error.textContent = rangeErrorMessage;
          error.hidden = false;
          maxSelect.focus();
          return;
        }

        submit.disabled = true;
        error.hidden = true;
        try {
          const data = await this._api(`/chat/session/${this.sessionId}/budget`, {
            method: 'POST',
            body: { minBudget, maxBudget },
          });
          form.remove();
          this._addMessage(`${minSelect.selectedOptions[0].textContent} - ${maxSelect.selectedOptions[0].textContent}`, 'user');
          await this._handleReply(data);
        } catch (err) {
          submit.disabled = false;
          error.textContent = err.message || 'Could not save your budget. Please try again.';
          error.hidden = false;
        }
      });

      this.el.body.appendChild(form);
      this.el.body.scrollTop = this.el.body.scrollHeight;
      minSelect.focus();
    }

    // Rebuilds a chat started within the last 24h (cookie) — history plus the
    // current step's buttons/input. Returns false if there's nothing to resume.
    async _resume() {
      const savedId = readSessionCookie();
      if (!savedId) return false;
      let data;
      try {
        data = await this._api(`/chat/session/${encodeURIComponent(savedId)}`);
      } catch (_err) {
        clearSessionCookie(); // expired (24h) or no longer exists — start fresh
        return false;
      }
      this.sessionId = data.session.sessionId;
      (data.history || []).forEach((m) => this._addMessage(m.text, m.sender, m.timestamp));
      await this._handleReply({ session: data.session, reply: data.reply || {} }, { silent: true });
      return true;
    }

    async _start() {
      await this._typingDelay(300);
      const { session, reply } = await this._api('/chat/session', { method: 'POST' });
      this.sessionId = session.sessionId;
      writeSessionCookie(session.sessionId);
      this._lastKnownState = session.state;
      this._addMessage(config.welcomeText, 'bot');
      await this._typingDelay(300);
      this._addMessage(reply.text, 'bot');
      // startSession() always lands on COLLECT_NAME (free text, no chips).
      this._setInputMode({ placeholder: 'Your full name', filter: 'name', maxLength: NAME_MAX_LENGTH, autocomplete: 'name' });
    }

    async _onSubmit(e) {
      e.preventDefault();
      if (!this.sessionId) return;
      const isOtp = this._lastKnownState === 'VERIFY_OTP';
      const value = isOtp ? this._otpValue() : this.el.input.value.trim();
      if (!value || this.mode === 'locked') return;
      if (isOtp) this._setOtpDigits('');
      else this.el.input.value = '';

      const state = this._lastKnownState;
      try {
        if (state === 'COLLECT_NAME' || !state) {
          if (value.length < 2 || value.length > NAME_MAX_LENGTH) {
            this.el.input.value = value;
            this._addMessage(`Please enter your name (2 to ${NAME_MAX_LENGTH} characters).`, 'bot');
            return;
          }
          this._addMessage(value, 'user');
          const data = await this._api(`/chat/session/${this.sessionId}/name`, { method: 'POST', body: { name: value } });
          await this._handleReply(data);
        } else if (state === 'COLLECT_MOBILE') {
          const c = this._country();
          if (!c.re.test(value)) {
            this.el.input.value = value;
            this._addMessage(`Please enter a valid ${c.len}-digit mobile number for ${c.dial}.`, 'bot');
            return;
          }
          const fullMobile = `${c.dial}${value}`;
          const existingCookie = readCookie(VERIFIED_COOKIE);
          const expectedHash = await sha256(STATIC_SALT + fullMobile);
          const altHash = await sha256(STATIC_SALT + value);

          this._addMessage(`${c.dial} ${value}`, 'user');

          if (existingCookie && (existingCookie === expectedHash || existingCookie === altHash)) {
            // Cookie exists and matches the entered mobile number: bypass verify OTP step and go to the next step
            let data;
            try {
              data = await this._api(`/chat/session/${this.sessionId}/mobile/verified`, {
                method: 'POST',
                body: { mobileNumber: fullMobile },
              });
            } catch (_err) {
              data = await this._api(`/chat/session/${this.sessionId}/mobile`, {
                method: 'POST',
                body: { mobileNumber: fullMobile },
              });
            }
            if (data.session.state === 'PROPERTY_CATEGORY' && data.session.mobileNumber) {
              writeCookie(VERIFIED_COOKIE, expectedHash);
            }
            await this._handleReply(data);
          } else {
            // Do not mark the number verified until OTP verification succeeds.
            const data = await this._api(`/chat/session/${this.sessionId}/mobile`, {
              method: 'POST',
              body: { mobileNumber: fullMobile },
            });
            await this._handleReply(data);
          }
        } else if (state === 'VERIFY_OTP') {
          const len = this._otpLength || 4;
          if (!new RegExp(`^\\d{${len}}$`).test(value)) {
            this._setOtpDigits(value);
            this._addMessage(`Please enter the ${len}-digit code (numbers only).`, 'bot');
            this._keepOtpActionsLast();
            return;
          }
          this._addMessage('\u2022'.repeat(len), 'user');
          const data = await this._api(`/chat/session/${this.sessionId}/otp/verify`, { method: 'POST', body: { code: value } });
          if (data.session.state === 'PROPERTY_CATEGORY' && data.session.mobileNumber) {
            const verifiedHash = await sha256(STATIC_SALT + data.session.mobileNumber);
            writeCookie(VERIFIED_COOKIE, verifiedHash);
          }
          await this._handleReply(data);
        } else if (state === 'OFFICE_AREA') {
          const squareFeet = Number(value);
          if (!Number.isFinite(squareFeet) || squareFeet <= 0) {
            this.el.input.value = value;
            this._addMessage('Please enter a positive office area in square feet.', 'bot');
            return;
          }
          this._addMessage(`${squareFeet} sq ft`, 'user');
          await this._handleReply(await this._api(`/chat/session/${this.sessionId}/office-area`, {
            method: 'POST',
            body: { squareFeet },
          }));
        } else if (state === 'LOCATION' || state === 'LOCATION_UNSERVICEABLE') {
          await this._typingDelay(300);
          const data = await this._api(`/chat/session/${this.sessionId}/location`, {
            method: 'POST',
            body: { serviceSectorIds: this._pendingLocationSectorIds, locationText: value },
          });
          this._pendingLocationSectorIds = [];
          await this._handleReply(data);
        }
      } catch (err) {
        this._showApiRecovery(err.message || 'Something went wrong. Please try again.');
        this._keepOtpActionsLast();
      }
    }

    // silent: redraw the current step's UI without a new bot message (used
    // when resuming a saved chat — the message is already in the history).
    async _handleReply(data, { silent = false } = {}) {
      this._clearOtpActions();
      // Option chips from an earlier step must not stay clickable once the
      // conversation has moved on (e.g. after Back to main menu).
      this.el.body.querySelectorAll('.options').forEach((el) => el.remove());
      this.el.body.querySelectorAll('.budget-form').forEach((el) => el.remove());
      this._lastKnownState = data.session.state;
      this._updateProgress(data.session.state);
      if (!silent) {
        await this._typingDelay(350);
        this._addMessage(data.reply.text, 'bot');
      }
      if (data.session.state === 'SHOW_RESULTS') this._addPropertyCards(data.reply.properties);

      switch (data.session.state) {
        case 'COLLECT_NAME':
          this._setInputMode({ placeholder: 'Your full name', filter: 'name', maxLength: NAME_MAX_LENGTH, autocomplete: 'name' });
          break;
        case 'COLLECT_MOBILE':
          this._setInputMode({ type: 'tel', filter: 'mobile', inputMode: 'numeric', autocomplete: 'tel-national', showCountry: true });
          this._applyCountry();
          break;
        case 'VERIFY_OTP': {
          this._otpLength = data.reply.otpLength || this._otpLength || 4;
          this._setInputMode({ placeholder: `Enter ${this._otpLength}-digit OTP`, type: 'text', filter: 'digits', maxLength: this._otpLength, inputMode: 'numeric', autocomplete: 'one-time-code' });
          this.el.input.classList.add('hidden');
          this._setupOtpInputs(this._otpLength);
          this._renderOtpActions(data.reply.resendAfterSeconds === undefined ? 30 : data.reply.resendAfterSeconds);
          break;
        }
        case 'OFFICE_AREA':
          this._setInputMode({
            placeholder: 'Enter office area in square feet',
            type: 'number',
            inputMode: 'decimal',
            min: 0.01,
            step: 'any',
          });
          this.el.input.value = data.session.officeAreaSqft == null
            ? ''
            : String(data.session.officeAreaSqft);
          break;
        case 'FURNISHING':
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, (option) => this._selectFurnishing(option), { withBack: true });
          break;
        case 'BUDGET':
          this._setInputMode({ hidden: true });
          this._addBudgetForm(data.session, data.reply);
          break;
        case 'PROPERTY_CATEGORY':
        case 'PROPERTY_FOR':
        case 'CONSTRUCTION_STATUS':
        case 'PROPERTY_SUBCATEGORY':
          if (data.session.state === 'PROPERTY_FOR') {
            this._setInputMode({ hidden: true });
            this._addOptions(data.reply.options, (option) => this._selectPropertyFor(option), { withBack: true });
            break;
          }
          if (data.session.state === 'CONSTRUCTION_STATUS') {
            this._setInputMode({ hidden: true });
            this._addOptions(data.reply.options, (options) => this._selectConstructionStatus(options), {
              withBack: true,
              multiple: true,
              selectedIds: data.session.constructionStatusIds,
            });
            break;
          }
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, (options) => this._selectTaxonomy(data.session.state, options), {
            withBack: data.session.state === 'PROPERTY_SUBCATEGORY',
            multiple: true,
            selectedIds: data.session.state === 'PROPERTY_CATEGORY' ? data.session.categoryIds : data.session.subcategoryIds,
          });
          break;
        case 'PROPERTY_CONFIGURATION':
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, (options) => this._selectConfiguration(options), {
            withBack: true,
            multiple: true,
            selectedIds: data.session.configurationIds,
          });
          break;
        case 'LOCATION':
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, (options) => this._selectLocation(options), {
            withBack: true,
            multiple: true,
            selectedIds: data.session.serviceSectorIds,
            searchable: true,
          });
          break;
        case 'LOCATION_UNSERVICEABLE':
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, () => this._backToLocation());
          break;
        case 'NO_MATCH':
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, () => this._mainMenu());
          break;
        case 'SHOW_RESULTS':
          this._setInputMode({ hidden: true });
          this._addOptions(data.reply.options, (opt) => this._onResult(opt, data.reply.resultUrl));
          break;
        default:
          this._setInputMode();
      }
    }

    async _selectTaxonomy(state, options) {
      try {
        const path = state === 'PROPERTY_CATEGORY' ? 'category' : 'subcategory';
        const bodyKey = state === 'PROPERTY_CATEGORY' ? 'categoryIds' : 'subcategoryIds';
        await this._typingDelay(300);
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/${path}`, {
          method: 'POST', body: { [bodyKey]: options.map((option) => option.id) },
        }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    async _selectPropertyFor(option) {
      try {
        await this._typingDelay(300);
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/property-for`, {
          method: 'POST',
          body: { propertyFor: option.id },
        }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    async _selectConstructionStatus(options) {
      try {
        await this._typingDelay(300);
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/construction-status`, {
          method: 'POST',
          body: { constructionStatuses: options.map((option) => option.id) },
        }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    async _selectFurnishing(option) {
      try {
        await this._typingDelay(300);
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/furnishing`, {
          method: 'POST',
          body: { furnishing: option.id },
        }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    async _selectConfiguration(options) {
      try {
        await this._typingDelay(300);
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/configuration`, {
          method: 'POST',
          body: { configurationIds: options.map((option) => option.id) },
        }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    async _selectLocation(options) {
      try {
        const selectedOptions = Array.isArray(options) ? options : [options];
        const serviceSectorIds = selectedOptions.filter((option) => option.id !== null).map((option) => option.id);
        const otherSelected = selectedOptions.some((option) => option.id === null && option.label === 'Other');
        if (otherSelected) {
          this._pendingLocationSectorIds = serviceSectorIds;
          this._setInputMode({ placeholder: 'Type your preferred locality...' });
          this._addMessage('Please type your preferred locality below.', 'bot');
          return;
        }
        await this._typingDelay(300);
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/location`, {
          method: 'POST', body: { serviceSectorIds },
        }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    async _backToLocation() {
      try {
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/back`, { method: 'POST' }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    _onResult(opt, resultUrl) {
      if (!resultUrl) return;
      if (opt.id === 'open') {
        window.open(resultUrl, '_blank', 'noopener');
        this._addMessage('Your results are open in a new tab. What would you like to do next?', 'bot');
      } else {
        this._addLinkMessage(resultUrl, 'Open your results \u2197');
        this._addMessage('What would you like to do next?', 'bot');
      }
      // Navigation after the results: previous menu = location step,
      // main menu = category selection (verified details are kept).
      this._addOptions([
        { id: 'previous', label: '\u2039 Back to previous menu' },
        { id: 'main', label: 'Back to main menu' },
      ], (nav) => (nav.id === 'previous' ? this._back() : this._mainMenu()));
    }

    async _back() {
      if (!this.sessionId) return;
      try {
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/back`, { method: 'POST' }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }

    // "Back to main menu": keeps the verified name/mobile, returns to
    // category selection with preferences cleared.
    async _mainMenu() {
      if (!this.sessionId) return;
      try {
        await this._handleReply(await this._api(`/chat/session/${this.sessionId}/main-menu`, { method: 'POST' }));
      } catch (err) {
        this._showApiRecovery(err.message);
      }
    }
  }

  function mount() {
    const host = document.createElement('div');
    host.id = 'disha-chatbot-host';
    document.body.appendChild(host);
    // eslint-disable-next-line no-new
    new DishaChatbot(host);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
