// Money Timeline vault: encrypts the plan with a password, in the browser and in Node (WebCrypto).
//   A random 256-bit data key encrypts the plan with AES-256-GCM. That key is stored "wrapped" (encrypted) once per
//   way in: with a key made from your password (PBKDF2-SHA256, 600,000 rounds, a random salt) and with a recovery code
//   (160 random bits). Changing the password only re-wraps the data key; the plan itself is never stored in the clear.
// The envelope that replaces the plan everywhere it is stored:
//   { app: 'money-timeline', encrypted: true, fileId, savedAt, appVersion, vault: { v: 1, alg, slots: [...], iv, data } }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTVault = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const subtle = () => { const c = globalThis.crypto; if (!c || !c.subtle) throw new Error('This browser can’t encrypt (no WebCrypto). Open the page over https, localhost or as a file in Edge, Chrome, Firefox or Safari.'); return c.subtle; };
  const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(String(s)), ch => ch.charCodeAt(0));
  const enc = s => new TextEncoder().encode(s);
  const dec = u8 => new TextDecoder().decode(u8);
  const AAD = enc('money-timeline-vault-v1');
  const PASSWORD_ROUNDS = 600000;   // OWASP's 2023 advice for PBKDF2-SHA256
  const RECOVERY_ROUNDS = 100000;   // the recovery code itself has 160 random bits; rounds only add a little
  const supported = () => { try { subtle(); return true; } catch (e) { return false; } };

  async function kekFrom(secret, salt, iter) {
    const base = await subtle().importKey('raw', enc(secret), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  }
  async function makeSlot(kind, secret, dataKey, iter) {
    const salt = rand(16), iv = rand(12);
    const kek = await kekFrom(secret, salt, iter);
    const wrapped = new Uint8Array(await subtle().wrapKey('raw', dataKey, kek, { name: 'AES-GCM', iv, additionalData: AAD }));
    return { kind, kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), key: b64(wrapped) };
  }
  // a slot read from a file: a made-up one can't ask for billions of rounds (the page would hang) or for almost none
  const MAX_ROUNDS = 10000000, MIN_ROUNDS = 10000;
  const sensible = slot => !!slot && slot.kdf === 'PBKDF2-SHA256' && Number.isInteger(slot.iter) && slot.iter >= MIN_ROUNDS && slot.iter <= MAX_ROUNDS;
  async function openSlot(slot, secret) {
    if (!sensible(slot)) throw new Error('not a usable key slot');
    const kek = await kekFrom(secret, unb64(slot.salt), slot.iter);
    // a wrong secret fails the GCM check here
    return subtle().unwrapKey('raw', unb64(slot.key), kek, { name: 'AES-GCM', iv: unb64(slot.iv), additionalData: AAD }, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }

  // recovery codes: 32 characters in groups of 4, without letters that look alike
  const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function newRecoveryCode() {
    const bytes = rand(20); let bits = 0, val = 0, out = '';
    for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(val >>> (bits - 5)) & 31]; bits -= 5; } }
    return out.match(/.{4}/g).join('-');
  }
  const normRecovery = s => String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  const looksLikeRecovery = s => /^[0-9A-HJKMNP-TV-Z]{32}$/.test(normRecovery(s));

  const isEnvelope = d => !!(d && typeof d === 'object' && d.encrypted === true && d.vault && typeof d.vault === 'object' && Array.isArray(d.vault.slots));

  // a new vault: a data key, a password slot and a recovery slot
  async function create(password) {
    const key = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const recovery = newRecoveryCode();
    const slots = [await makeSlot('password', password, key, PASSWORD_ROUNDS), await makeSlot('recovery', normRecovery(recovery), key, RECOVERY_ROUNDS)];
    return { key, slots, recovery };
  }
  // encrypt a plan object with the data key; `meta` (fileId, savedAt, appVersion) stays readable for conflict checks
  async function seal(key, slots, obj, meta) {
    const iv = rand(12);
    const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, key, enc(JSON.stringify(obj))));
    return Object.assign({ app: 'money-timeline', encrypted: true }, meta || {}, { vault: { v: 1, alg: 'AES-256-GCM', slots, iv: b64(iv), data: b64(data) } });
  }
  async function decrypt(key, envelope) {
    const v = envelope.vault;
    try { return JSON.parse(dec(new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(v.iv), additionalData: AAD }, key, unb64(v.data))))); }
    catch (e) { throw Object.assign(new Error('This file is damaged or was not made with this key.'), { code: 'damaged' }); }
  }
  // the password, or a recovery code, opens the data key
  async function unlock(envelope, secret) {
    const slots = envelope.vault.slots;
    const tryKind = async (kind, s) => { for (const sl of slots.filter(x => x.kind === kind)) { try { return await openSlot(sl, s); } catch (e) { /* not this one */ } } return null; };
    let key = await tryKind('password', String(secret));
    let via = 'password';
    if (!key && looksLikeRecovery(secret)) { key = await tryKind('recovery', normRecovery(secret)); via = 'recovery'; }
    if (!key) throw Object.assign(new Error('That isn’t the password.'), { code: 'wrong' });
    return { key, via, plan: await decrypt(key, envelope) };
  }
  // is this the password of these slots? (used to unlock the screen again and before changes)
  async function checkPassword(slots, password) {
    for (const sl of slots.filter(x => x.kind === 'password')) { try { await openSlot(sl, password); return true; } catch (e) { /* no */ } }
    return false;
  }
  // the password or the recovery code: which one it is, or null
  async function check(slots, secret) {
    if (await checkPassword(slots, secret)) return 'password';
    if (looksLikeRecovery(secret)) for (const sl of slots.filter(x => x.kind === 'recovery')) { try { await openSlot(sl, normRecovery(secret)); return 'recovery'; } catch (e) { /* no */ } }
    return null;
  }
  // a new password (the recovery slot stays), or a new recovery code (the password slot stays)
  async function setPassword(key, slots, password) { return slots.filter(s => s.kind !== 'password').concat([await makeSlot('password', password, key, PASSWORD_ROUNDS)]); }
  async function newRecovery(key, slots) { const recovery = newRecoveryCode(); return { recovery, slots: slots.filter(s => s.kind !== 'recovery').concat([await makeSlot('recovery', normRecovery(recovery), key, RECOVERY_ROUNDS)]) }; }

  // How hard a password is to guess: an estimate in bits, for the meter. Patterns people use (words, years,
  // keyboard rows, repeats) count for little. With 600,000 PBKDF2 rounds a strong attacker tries about 100,000 a second.
  const COMMON = ['password', 'wachtwoord', 'passwort', 'qwerty', 'azerty', 'welcome', 'welkom', 'admin', 'letmein', 'monkey', 'dragon', 'football', 'iloveyou', 'secret', 'money', 'geld', 'summer', 'winter', 'master', 'login', 'abc', 'test', 'hello', 'timeline', 'navid'];
  const SEQS = ['abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '01234567890', 'azertyuiop'];
  function strength(pw) {
    pw = String(pw || '');
    if (!pw) return { bits: 0, score: 0, label: '', crack: '' };
    let s = pw.toLowerCase();
    // patterns count for little: common words, keyboard rows, years and repeats
    COMMON.forEach(w => { s = s.split(w).join(' '); });
    SEQS.forEach(q => { for (let n = q.length; n >= 3; n--) for (let i = 0; i + n <= q.length; i++) s = s.split(q.slice(i, i + n)).join(' '); });
    s = s.replace(/(19|20)\d\d/g, ' ').replace(/(.)\1{2,}/g, m => m[0]);
    const patterns = (pw.length - s.replace(/ /g, '').length) * 1.2;
    // a run of letters is probably a word: about 14 bits (a 20,000-word vocabulary), more for long runs
    let bits = patterns;
    (s.match(/[a-z]+|\d+|[^a-z\d ]/g) || []).forEach(tok => {
      if (/^[a-z]+$/.test(tok)) bits += tok.length < 4 ? tok.length * 4.7 : Math.min(tok.length * 4.7, 14 + Math.max(0, tok.length - 8) * 2.5);
      else if (/^\d+$/.test(tok)) bits += tok.length * 3.32;
      else bits += 5;
    });
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) bits += Math.min(4, (pw.match(/[A-Z]/g) || []).length * 1.5);
    if (pw.length < 8) bits -= 10;
    bits = Math.max(0, Math.round(bits));
    const score = bits < 36 ? 0 : bits < 48 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
    const label = ['Too easy to guess', 'Weak', 'Fair', 'Strong', 'Very strong'][score];
    const secs = Math.pow(2, bits) / 2 / 1e5;
    return { bits, score, label, crack: crackText(secs) };
  }
  function crackText(secs) {
    if (secs < 60) return 'seconds';
    if (secs < 3600) return Math.round(secs / 60) + ' minutes';
    if (secs < 86400) return Math.round(secs / 3600) + ' hours';
    if (secs < 86400 * 365) return Math.round(secs / 86400) + ' days';
    const y = secs / (86400 * 365);
    if (y < 1000) return Math.round(y) + ' years';
    if (y < 1e6) return 'thousands of years';
    return 'millions of years';
  }
  const goodEnough = pw => String(pw || '').length >= 8 && strength(pw).score >= 2;

  return { PASSWORD_ROUNDS, RECOVERY_ROUNDS, MAX_ROUNDS, supported, isEnvelope, create, seal, decrypt, unlock, check, checkPassword, setPassword, newRecovery, newRecoveryCode, normRecovery, looksLikeRecovery, strength, goodEnough };
});
