// In-memory confirmation tickets, intentionally not connected to Discord or command dispatch.
// This module grants no permission and executes nothing. A future caller must recheck all
// authorization, consent, state and the action fingerprint after consuming a ticket.
import { randomBytes } from 'node:crypto';

const SNOWFLAKE = /^\d{17,20}$/;
const ACTION = /^[a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*)?$/;
const FINGERPRINT = /^[a-f0-9]{64}$/;
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/**
 * Process-local and bounded, with no persistence or recovery. A restart invalidates tickets.
 * Only an action identifier and digest may be stored, never message text or action parameters.
 * The calling integration must provide a separately reviewed allowlist, bind the digest to a
 * canonical, minimal action snapshot, and verify it again against fresh state before execution.
 */
export function createIntentConfirmations({ allowedActions, now = Date.now, ttlMs = 120_000, maxPending = 500 } = {}) {
    if (!Array.isArray(allowedActions) || allowedActions.length === 0 || allowedActions.some(a => typeof a !== 'string' || !ACTION.test(a)) || new Set(allowedActions).size !== allowedActions.length) throw fail('Daftar tindakan konfirmasi tidak valid.');
    if (typeof now !== 'function' || !Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > 300_000 || !Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 5000) throw fail('Konfigurasi konfirmasi tidak valid.');
    const allowed = new Set(allowedActions), tickets = new Map();
    function time() { const value = now(); if (!Number.isSafeInteger(value) || value < 0) throw fail('Waktu konfirmasi tidak valid.', 503); return value; }
    function prune(at) { for (const [token, ticket] of tickets) if (ticket.expiresAt <= at) tickets.delete(token); }
    function context(value) {
        return value && typeof value === 'object' && ['guildId','channelId','userId','messageId'].every(key => typeof value[key] === 'string' && SNOWFLAKE.test(value[key]));
    }
    return Object.freeze({
        issue({ guildId, channelId, userId, messageId, action, fingerprint } = {}) {
            const binding = { guildId, channelId, userId, messageId };
            if (!context(binding) || !allowed.has(action) || typeof fingerprint !== 'string' || !FINGERPRINT.test(fingerprint)) throw fail('Permintaan konfirmasi tidak valid.');
            const at = time(); if (!Number.isSafeInteger(at + ttlMs)) throw fail('Waktu konfirmasi tidak valid.', 503);
            prune(at); if (tickets.size >= maxPending) throw fail('Terlalu banyak konfirmasi tertunda.', 429);
            let token; do { token = randomBytes(24).toString('base64url'); } while (tickets.has(token));
            tickets.set(token, { ...binding, action, fingerprint, expiresAt: at + ttlMs });
            return Object.freeze({ token, expiresAt: at + ttlMs });
        },
        // Unauthorized or malformed attempts never consume another person's ticket.
        // An authorized cancel/confirm consumes synchronously before any async work.
        consume({ token, guildId, channelId, userId, messageId, decision } = {}) {
            const binding = { guildId, channelId, userId, messageId };
            if (typeof token !== 'string' || !TOKEN.test(token) || !context(binding) || !['confirm','cancel'].includes(decision)) return null;
            const at = time(), ticket = tickets.get(token);
            if (!ticket) return null;
            if (ticket.expiresAt <= at) { tickets.delete(token); return null; }
            if (!Object.keys(binding).every(key => binding[key] === ticket[key])) return null;
            tickets.delete(token);
            return Object.freeze({ decision, action: ticket.action, fingerprint: ticket.fingerprint });
        },
    });
}
