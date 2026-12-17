import { describe, expect, it } from 'vitest';
import { SCOPES, expandScope, hasAnyScope, isScope } from './scopes.js';
import { ERROR_STATUS, ERROR_TYPES } from './errors.js';

/**
 * Scopes SiyahTuş adds to the transcribed catalogue.
 *
 * Listed explicitly rather than folded into the count so the guard keeps
 * working: an addition nobody decided on still fails the test below.
 */
const SIYAHTUS_ADDED_SCOPES = [
  // Ticketing is a separate product in the source platform, with its own API
  // and no scopes in v2-03 §8.5. SiyahTuş merges it into one inbox (PLAN §D).
  'tickets--all:ro',
  'tickets--access:ro',
  'tickets--all:rw',
  'tickets--access:rw',
  // Connected channels are managed through account settings in the source
  // platform, not a scoped resource. The v1 omnichannel adapters make them a
  // first-class resource (FR-MOD-08.5.4-.6), so SiyahTuş adds channel scopes.
  'channels--all:ro',
  'channels--all:rw',
  // The source platform has no audit resource; SiyahTuş keeps a security trail
  // (NFR-S12) and gates reading it with a scope of its own (PLAN §D).
  'audit_log--all:ro',
  // Bulk egress of that trail to a SIEM (NFR-C6 · C6-b) is a separate
  // authority from paging through it on a screen.
  'audit_log--export:ro',
  // The source platform is single-tenant-per-license with no brand concept;
  // Multibrand (PRD §5.3) makes brands a first-class resource with its own scope.
  'brands--all:ro',
  'brands--all:rw',
  // The source platform's reports surface is read-only, so `reports_read` covered
  // it. Scheduled exports (PRD §5.3-Reports) add a mutation — which report leaves
  // the workspace, how often, to whom — that a read scope must not carry.
  'reports_manage',
  // Team-bounded reports (RP-01): a Team Lead reads the conversation reports of
  // the teams they lead, which `reports_read` (the whole workspace) cannot say.
  'reports_read--groups',
  // The source platform has no erasure endpoint; NFR-C8 requires one (GDPR
  // Art. 17) and its own words make "erişim ≠ silme" the property to preserve,
  // so an irreversible delete does not ride on `customers:rw`.
  'customers.erase:rw',
  // The source platform's saved replies are shared only (`--groups`/`--all`);
  // IN-06 adds personal ones, written by their author alone.
  'canned_responses--my:rw',
];

const SOURCE_SCOPE_COUNT = 58;

describe('scope catalogue', () => {
  // v2-03 §8.5 is headed "~63 scopes" but its table enumerates 58. The table is
  // the authority — the heading is an approximation. Transcribed verbatim.
  it('carries every scope enumerated in v2-03 §8.5, plus SiyahTuş additions', () => {
    expect(SCOPES).toHaveLength(SOURCE_SCOPE_COUNT + SIYAHTUS_ADDED_SCOPES.length);
    expect(new Set(SCOPES).size).toBe(SCOPES.length);
    for (const scope of SIYAHTUS_ADDED_SCOPES) expect(SCOPES).toContain(scope);
  });

  it('recognises real scopes and rejects invented ones', () => {
    expect(isScope('chats--all:rw')).toBe(true);
    expect(isScope('chats--all:delete')).toBe(false);
    expect(isScope('')).toBe(false);
  });
});

describe('expandScope', () => {
  it('lets read/write imply read', () => {
    expect(expandScope('chats--all:rw')).toContain('chats--all:ro');
  });

  it('lets tenant-wide access imply the narrower variants', () => {
    const expanded = expandScope('chats--all:rw');
    expect(expanded).toContain('chats--access:rw');
    expect(expanded).toContain('chats--access:ro');
  });

  it('does not let a narrow scope imply a wider one', () => {
    // The whole point of `--access` is that it must NOT reach other groups' chats.
    expect(expandScope('chats--access:rw')).not.toContain('chats--all:rw');
    expect(expandScope('chats--access:rw')).not.toContain('chats--all:ro');
  });

  it('does not let read imply write', () => {
    expect(expandScope('chats--all:ro')).not.toContain('chats--all:rw');
    expect(expandScope('agents--all:ro')).not.toContain('agents--all:rw');
  });

  it('leaves non-conforming scopes alone', () => {
    expect(expandScope('reports_read')).toEqual(['reports_read']);
  });

  it('does not let reading the audit log imply exporting it', () => {
    // The separation C6-b rests on. `--all` widens along the access axis
    // (all → access/groups/my); `--export` is a different authority on the same
    // resource, so no amount of read scope reaches it. If this ever inverts, a
    // dashboard integration holding `audit_log--all:ro` silently gains the
    // right to stream the entire trail into a system SiyahTuş does not control.
    expect(expandScope('audit_log--all:ro')).not.toContain('audit_log--export:ro');
    expect(hasAnyScope(['audit_log--all:ro'], ['audit_log--export:ro'])).toBe(false);
    // Nor the other way round: a SIEM connector is not a log browser.
    expect(hasAnyScope(['audit_log--export:ro'], ['audit_log--all:ro'])).toBe(false);
  });
});

describe('hasAnyScope', () => {
  it('grants when an implied scope satisfies the requirement', () => {
    expect(hasAnyScope(['chats--all:rw'], ['chats--all:ro'])).toBe(true);
  });

  it('denies when nothing matches', () => {
    expect(hasAnyScope(['chats--all:ro'], ['chats--all:rw'])).toBe(false);
    expect(hasAnyScope([], ['chats--all:ro'])).toBe(false);
  });

  it('treats an empty requirement as public', () => {
    expect(hasAnyScope([], [])).toBe(true);
  });

  it('ignores unknown scope strings rather than trusting them', () => {
    expect(hasAnyScope(['chats--all:superuser'], ['chats--all:rw'])).toBe(false);
  });
});

describe('error taxonomy', () => {
  // Same rule as the scopes above: the source's 24, plus additions that are
  // named here so an unplanned one still fails.
  const SIYAHTUS_ADDED_TYPES = [
    'ticket_exists',
    'account_exists',
    'website_exists',
    'message_rejected',
    // Multibrand (PRD §5.3): a 404 for an un-enumerable brand and a 409 for a
    // duplicate slug within a license.
    'brand_not_found',
    'brand_exists',
    // Supervisor takeover (FR-MOD-08.6.3): the 409 a second, concurrent
    // supervisor gets when they lose the race to seize a chat.
    'takeover_conflict',
    // Manual assignment (WG-07 · tm 346): "Take" refused — taken first, at
    // the caller's limit, or no longer waiting.
    'chat_claim_refused',
    // Who may answer the customer (tm 475): a reply from a teammate the open
    // connection is not assigned to — nobody's, the AI's, or a colleague's.
    'reply_requires_assignment',
    // Accepting an invitation (tm 421 · audit F04): the address belongs to a
    // verified account, and the accept wants its password or its session.
    'invitation_requires_sign_in',
    // The root panel's sign-in (tm 452 · audit F31): the attempt budget is
    // unreachable, and the operator sign-in refuses rather than count nothing.
    'rate_limit_unavailable',
    // The sandbox workspace (FR-MOD-11.5 · 11.5-f): the 409 for asking a
    // licence that already has one for a second.
    'sandbox_exists',
    // Two-factor authentication (NFR-S11 · FR-MOD-00.1): the second login
    // step's answer when the password was right and a TOTP/recovery code is
    // still owed, and the 409 for setting up a factor over a live one.
    'two_factor_required',
    'two_factor_already_enabled',
    // Teams (FR-MOD-04.5): the 409 for deleting a team a routing rule still
    // targets, or one an open conversation is reachable through. Neither
    // reference is a foreign key, so this refusal is the only thing between a
    // delete and silently unroutable chats.
    'group_in_use',
    // Routing rules (FR-MOD-08.6.1): the 409 for adding a second fallback to a
    // kind that already has one. Two of them would make the team an unmatched
    // conversation lands in depend on row order.
    'fallback_rule_exists',
    // Who answers a connection (AI-11 · tm 293.3): pausing an AI that is not
    // answering it, and giving the AI a connection a risk flag keeps from it.
    'ai_mode_transition_refused',
    'ai_return_blocked',
    // The workspace's AI agent (tm 390.1): a second customer-facing agent.
    'ai_agent_exists',
    // Compliance guardrails (AI-08 · tm 301.2): switching a customer-facing AI
    // agent on before the Founder approved its crisis text.
    'ai_guardrail_setup_incomplete',
    // Team queues (AU-01 · tm 305.1): the 409 for giving a topic role to a
    // second team — the role must resolve to exactly one.
    'group_topic_role_taken',
    // Team queues (AU-01 · K14 · tm 305.3): a member short of the expertise a
    // team requires, and the Responsible Gambling team's delete, role removal
    // or empty training requirement.
    'group_expertise_missing',
    'group_protected',
    // Ready-made templates (AI-15 · tm 311.3): switching off or deleting a
    // locked template copy.
    'template_locked',
    // The AI test bench (AI-19 · tm 314.2): a second run while one is under way.
    'ai_test_run_in_progress',
    // Website crawling (AI-17 · tm 312.3): a crawl while the source's last is under way.
    'knowledge_job_in_progress',
    // PDF/Word knowledge (AI-18 · tm 313.1): the same file added twice.
    'knowledge_source_exists',
    // AI configuration versions (AI-20 · tm 316.2): a draft revision moved on
    // by someone else's save, and a version step its state refuses.
    'ai_config_revision_conflict',
    'ai_config_version_state',
    // The AI coaching queue (AI-23 · tm 318.1): a second suggestion on the
    // same message, and a review of one already decided.
    'ai_suggestion_state',
    // The AI quality control queue (AI-24 · tm 319.2): a review held by
    // someone else, not ready, completed, or a calibration round's state.
    'qa_review_state',
    // Widget abuse protection (GV-01 · tm 339.2): a token or a conversation
    // opening that must first pass a human check.
    'challenge_required',
    // Ticket replies (HD-01 · tm 356.1): writing to a merged ticket, and a
    // reply to a player who left no e-mail address.
    'ticket_merged',
    'ticket_no_recipient',
    // The root panel's operator sign-in (tm 389.4): a password-only session,
    // a destructive route wanting a fresh code, and the last superadmin.
    'platform_totp_required',
    'platform_recent_totp_required',
    // tm 482: a fresh-code route asked by an operator with no authenticator.
    'platform_totp_enrollment_required',
    'platform_last_superadmin',
    // The platform audit chain (tm 389.5): an operator mutation without a reason.
    'platform_reason_required',
    // A workspace action its state refuses (tm 389.10).
    'platform_workspace_state',
    // An account action its state refuses (tm 389.11).
    'platform_account_state',
    // A panel operation still running — re-embedding (tm 389.17).
    'platform_operation_running',
    // A payment action its state refuses — paid, closed, TXID used (tm 389.18).
    'platform_payment_state',
    // The root panel's maintenance mode (tm 389.13).
    'maintenance',
    // An operator signed in as a member (tm 389.15): a write in a read-only
    // session, and a route no operator may take on a member's behalf.
    'impersonation_read_only',
    'impersonation_forbidden_path',
    // Handing the workspace over (RL-05 · tm 328): a transfer or a member
    // whose state refuses the step.
    'ownership_transfer_state',
    // A transcript mailed on demand (AR-04 · tm 338): an address outside the
    // player's own and the workspace's allowed domains.
    'recipient_not_allowed',
    // Single-use upload URLs (tm 446 · audit F43): a second PUT to a key the
    // first one already wrote.
    'upload_already_written',
    // One send per idempotency key at a time (tm 448 · audit F27): a retry
    // arriving while the first request is still writing the message.
    'idempotency_in_flight',
    // An empty report window (tm 459 · audit F45): `from` and `to` are the same
    // instant.
    'range_empty',
  ];

  it('carries the 24 documented types, plus SiyahTuş additions', () => {
    expect(ERROR_TYPES).toHaveLength(24 + SIYAHTUS_ADDED_TYPES.length);
    expect(new Set(ERROR_TYPES).size).toBe(ERROR_TYPES.length);
    for (const type of SIYAHTUS_ADDED_TYPES) expect(ERROR_TYPES).toContain(type);
  });

  it('maps every type to an HTTP status', () => {
    for (const type of ERROR_TYPES) {
      expect(ERROR_STATUS[type], type).toBeGreaterThanOrEqual(400);
      expect(ERROR_STATUS[type], type).toBeLessThan(600);
    }
  });

  it('returns 404 for not_found so resources cannot be enumerated (NFR-S5)', () => {
    expect(ERROR_STATUS.not_found).toBe(404);
    expect(ERROR_STATUS.authorization).toBe(403);
    expect(ERROR_STATUS.authentication).toBe(401);
    expect(ERROR_STATUS.too_many_requests).toBe(429);
  });
});

/**
 * The one implication that must NOT hold (NFR-C8's "erişim ≠ silme").
 *
 * `customers.erase:rw` is deliberately a sibling resource rather than a
 * permission on `customers`, and this is what makes that structural rather than
 * a matter of how the route was written: if somebody later renames it
 * `customers:erase` or adds an `erase` permission letter, `expandScope` starts
 * handing it out with every full-access customer token and this goes red.
 */
describe('erasure is not reachable from ordinary customer access (NFR-C8)', () => {
  it('customers:rw does not imply customers.erase:rw', () => {
    expect(expandScope('customers:rw')).not.toContain('customers.erase:rw');
    expect(hasAnyScope(['customers:rw'], ['customers.erase:rw'])).toBe(false);
  });

  it('neither does the ban scope, nor any other customer scope', () => {
    for (const scope of ['customers.ban:rw', 'customers:ro', 'customers:own'] as const) {
      expect(hasAnyScope([scope], ['customers.erase:rw'])).toBe(false);
    }
  });

  it('and the erasure scope grants nothing else about customers', () => {
    // The reverse direction matters too: a credential minted only to honour
    // erasure requests should not thereby be able to read the directory.
    expect(hasAnyScope(['customers.erase:rw'], ['customers:ro'])).toBe(false);
    expect(hasAnyScope(['customers.erase:rw'], ['customers.ban:rw'])).toBe(false);
    expect(hasAnyScope(['customers.erase:rw'], ['customers.erase:rw'])).toBe(true);
  });
});
