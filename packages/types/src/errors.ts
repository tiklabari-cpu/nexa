/**
 * Error taxonomy — v2-03 §1.8 (23 types), plus the clone-specific additions the
 * source platform lacks. The wire envelope is ADR-06:
 *
 *   { error: { type, message, request_id, details? } }
 *
 * `type` is the machine-readable category clients switch on; the HTTP status is
 * derived from it via ERROR_STATUS so the two can never drift.
 */

export const ERROR_TYPES = [
  // SiyahTuş additions — who answers a connection (AI-11 · tm 293.3). A move the
  // connection's AI mode cannot make — pausing an AI that is not answering it —
  // and a connection a risk flag (responsible gaming, self-harm, a suspected
  // minor) keeps from going back to the AI. Both 409: the request was fine and
  // allowed, the connection's state refused it. Kept apart because the screen
  // answers them differently — "the AI is not on this chat" against "this chat
  // must stay with a person" — and kept narrow like `takeover_conflict`.
  'ai_mode_transition_refused',
  'ai_return_blocked',
  // SiyahTuş addition — the workspace's AI agent (tm 390.1): a second
  // customer-facing agent on a workspace that has one. v1 keeps one per
  // workspace (a partial unique index); the screen answers "open the agent you
  // have", which a generic `validation` cannot say. Kept narrow like `brand_exists`.
  'ai_agent_exists',
  // SiyahTuş additions — AI configuration versions (AI-20 · tm 316.2 ·
  // ADR-14b §2.5, §2.10). A save or a submission naming a draft revision
  // (`If-Match`) someone else's save has moved past — `details.current_revision`
  // says where the draft is now, and the screen answers "reload, someone else
  // edited this". And a version step the version's or the draft's state
  // refuses — the compliance pack not passed for this revision, nothing to
  // submit, a version no longer open, a base published over, a rollback target
  // that cannot be one (`details.reason`). Both 409 and kept narrow: each
  // screen answers them differently from a generic `validation`.
  'ai_config_revision_conflict',
  'ai_config_version_state',
  // SiyahTuş addition — the AI coaching queue (AI-23 · tm 318.1). A second
  // suggestion on the same message, kind and author (`details.reason`
  // `duplicate`, `details.suggestion_id` names the first), or a review of one
  // already decided (`already_reviewed`). 409 and narrow: the panel opens the
  // existing suggestion instead of showing an error.
  'ai_suggestion_state',
  // SiyahTuş addition — the AI quality control queue (AI-24 · tm 319.2). A
  // review someone else holds (`details.reason` `claimed`), one not ready to
  // claim (`pending_prescore`), one already completed (`completed`), one the
  // caller does not hold (`not_claimed`), a month that has its calibration
  // round (`calibration_exists`) or a closed round (`calibration_closed`). 409
  // and narrow: the queue reloads the review instead of showing an error.
  'qa_review_state',
  // SiyahTuş addition — compliance guardrails (AI-08 · tm 301.2). A customer-
  // facing AI agent switched on before the Founder approved its crisis text
  // (AI-08-S1): the request was fine and allowed, the agent's setup is what
  // refused it, and the screen answers it with "approve the crisis text
  // first" (`details.reason`), which a generic `not_allowed` cannot say.
  'ai_guardrail_setup_incomplete',
  // SiyahTuş addition — the AI test bench (AI-19 · tm 314.2): a second run of
  // an AI agent against a configuration while one is still queued or playing.
  // The request was fine and allowed; the run under way refused it, and the
  // Test tab answers "wait for it" — kept narrow like `sandbox_exists`.
  'ai_test_run_in_progress',
  // SiyahTuş addition. Signup is not in the source catalogue at all — that API
  // assumes a workspace already exists — and "this email is taken" is a
  // conflict, not a malformed request.
  'account_exists',
  'authentication',
  'authorization',
  // SiyahTuş additions — Multibrand (PRD §5.3 · NFR-S4/S5). The source catalogue
  // (v2-03 §1.8) has no brand concept. `brand_not_found` gives the brands surface
  // its own 404 (a foreign or unknown brand id is un-enumerable, like every other
  // resource); `brand_exists` is the 409 a duplicate slug within a license raises,
  // kept narrow like `website_exists`/`ticket_exists` rather than a generic conflict.
  'brand_exists',
  'brand_not_found',
  'chat_anonymized',
  'chat_inactive',
  // SiyahTuş addition — widget abuse protection (GV-01 · tm 339.2). A widget token
  // or a conversation opening that looks scripted (many new visitors from one
  // address, a burst of messages) must first pass a human check, and the
  // widget answers this by showing one: `details.reason` says why, `details.provider`
  // and `details.site_key` which check to load. 403 like `customer_banned`, kept
  // apart from it because the answer is "prove you are a person", not "go away".
  'challenge_required',
  'customer_banned',
  // SiyahTuş addition — routing rules (FR-MOD-08.6.1). A licence holds at most one
  // fallback rule per kind, and asking for a second is a conflict rather than a
  // malformed request: the body was fine, the workspace's state is what refused
  // it. It also needs its own answer on the screen — "you already have one, edit
  // that instead" — which a generic `not_allowed` cannot give. Kept narrow like
  // `sandbox_exists`/`ticket_exists`, which is how the rest of this list is
  // written.
  'fallback_rule_exists',
  'greeting_not_found',
  // SiyahTuş addition. A team still carries work: a routing rule targets it, or a
  // live conversation is reachable only through it (FR-MOD-04.5). Neither
  // reference is a foreign key, so this refusal is the only thing standing
  // between a delete and silently unroutable chats. 409, like the other
  // "the state says no" codes, rather than a generic 400.
  'group_in_use',
  // SiyahTuş addition — team queues (AU-01 · K14 · tm 305.3). A team that
  // requires areas of expertise takes only members who hold every one of them
  // (routing gives them nothing otherwise), and the Responsible Gambling team's
  // members hold its training at all times. Raised by the membership write, and
  // for that team by whatever would leave a member short of it — a requirement
  // grown, the role given to a staffed team, an agent's area removed.
  // `details` names the team and the areas or agents short of it.
  'group_expertise_missing',
  'group_not_found',
  'group_offline',
  // SiyahTuş addition — team queues (AU-01 · K14 · tm 305.3). The Responsible
  // Gambling team (ADR-08a §2.6) cannot be deleted, cannot lose its topic role
  // and cannot go without a training requirement: only its name changes.
  // `details.reason` says which (`delete` · `topic_role` · `required_expertise`).
  'group_protected',
  // SiyahTuş addition — team queues (AU-01 · K14 · tm 305.1). A topic role
  // (`QUEUE_TOPIC_ROLES`) names one team per workspace, because the AI's
  // hand-over and the pre-chat topic resolve the role to a team; giving it to a
  // second team is a conflict with the workspace's state, not a malformed body.
  // `details.group_id` names the team that holds it. Kept narrow like
  // `fallback_rule_exists`, the other one-per-workspace refusal.
  'group_topic_role_taken',
  'group_unavailable',
  'groups_offline',
  // SiyahTuş addition — one send per idempotency key at a time (tm 448 · audit
  // F27). A message carrying an `idempotency_key` that an earlier request is
  // still writing: the earlier one has not committed yet, so there is no event
  // to replay, and writing a second would post the message twice. 409 like
  // `knowledge_job_in_progress` — the request is fine, the key's state refused
  // it — and retryable: the same key a moment later replays the event the
  // first request wrote, or writes it if that request failed.
  'idempotency_in_flight',
  // SiyahTuş additions — "enter as the customer" (FR-ADMIN-21 · tm 389.15).
  // An operator signed in as a member from the root panel asked for something
  // the session does not allow: a write in a `read_only` session, or — in any
  // mode — one of the routes no operator may take on a member's behalf
  // (passwords, second factors, credentials, security, payment, the
  // subscription, the BAA, erasure, the sandbox; `IMPERSONATION_FORBIDDEN_PATHS`,
  // `details.category` says which). Both 403 and their own types, so the
  // panel says "this session is read-only" rather than "you lack permission".
  'impersonation_forbidden_path',
  'impersonation_read_only',
  'internal',
  // SiyahTuş addition — accepting an invitation (tm 421 · audit F04). The
  // invited address belongs to an account somebody already verified, and the
  // link alone does not say the caller is that somebody — the admin who sent it
  // holds the same link. The accept wants the account's password or a
  // signed-in session of that account (`details.reason`: `sign_in_required`
  // when neither came, `password_incorrect` when the password did not match).
  // 401 like `two_factor_required`: a credential is missing, and the join
  // screen answers "sign in to join" rather than "this invitation is invalid".
  'invitation_requires_sign_in',
  // SiyahTuş addition — website crawling (AI-17 · tm 312.3): a crawl asked for
  // while the source's last one is still queued, running or waiting for the
  // day's AI allowance. `details.job_id` names it, so the panel can follow it
  // instead — kept narrow like `ai_test_run_in_progress`.
  'knowledge_job_in_progress',
  // SiyahTuş addition — PDF/Word knowledge (AI-18 · tm 313.1): the same file
  // added to the workspace's knowledge a second time. `details.source_id` names
  // the source that already holds it, so the panel can open that one instead.
  'knowledge_source_exists',
  'license_expired',
  'limit_reached',
  // SiyahTuş addition — maintenance mode (FR-ADMIN-15 · tm 389.13). The root
  // panel took the deployment down for maintenance: `full` refuses every
  // request but health, the deployment notice and signing out; `read_only`
  // refuses writes. 503, like `service_unavailable`, but its own type so a
  // client shows the operator's maintenance page instead of retrying.
  'maintenance',
  // SiyahTuş addition. A write refused for content reasons at the visitor edge —
  // the spam filter (FR-MOD-08.9.3). Deliberately generic: it does not name the
  // rule that fired, so an enveloped refusal cannot be used to probe the filter.
  // Kept narrow like `customer_banned`, not folded into `not_allowed` (which is
  // an authorization verdict).
  'message_rejected',
  'misdirected_request',
  'not_allowed',
  'not_found',
  'pending_requests_limit_reached',
  // SiyahTuş additions — the root panel's operator sign-in (tm 389.4 ·
  // FR-ADMIN-01/02/04). Served by the platform API only; listed here because
  // there is one taxonomy. `platform_totp_required`: a session that has shown
  // a password but no code yet (or an operator with no authenticator yet)
  // asked for a business route — `details.next` says whether to enrol or
  // verify. `platform_recent_totp_required`: a destructive route wants a code
  // younger than five minutes; re-verify and retry. Both 403 rather than 401:
  // the session is valid, it is simply not enough for this route.
  // `platform_totp_enrollment_required` (tm 482): the same kind of route, asked
  // by an operator who has no authenticator — the authenticator is optional,
  // but a fresh code is what the destructive routes stand on, so the answer is
  // "set one up first", not "re-verify".
  // `platform_last_superadmin`: the change would leave no active superadmin.
  // `platform_reason_required` (tm 389.5): every operator mutation states why
  // (3–500 characters) for the platform audit chain, and this one did not.
  // `platform_workspace_state` (tm 389.10): a workspace action the
  // workspace's current state refuses (`details.reason` says which — a trial
  // to extend on a paid licence, a suspension to lift under a scheduled purge).
  // `platform_account_state` (tm 389.11): the same for an account action — an
  // erasure refused while the account is a workspace's only Founder.
  // `platform_operation_running` (tm 389.17): a long operation the panel
  // started — re-embedding the knowledge base — is still running, and a
  // second one may not start beside it.
  // `platform_payment_state` (tm 389.18): a payment action the request's or
  // transfer's state refuses — already paid, closed, or a transaction id
  // already used on another payment (`details.reason`).
  'platform_account_state',
  'platform_last_superadmin',
  'platform_operation_running',
  'platform_payment_state',
  'platform_reason_required',
  'platform_recent_totp_required',
  'platform_totp_enrollment_required',
  'platform_totp_required',
  'platform_workspace_state',
  // SiyahTuş addition — handing the workspace over (RL-05 · tm 328). A transfer
  // a state refuses: one already pending, one no longer pending, an owner who
  // changed meanwhile, or a member who cannot hold the workspace (suspended,
  // unconfirmed address, no second factor where the workspace requires one) —
  // `details.reason` says which. 409 and narrow: the request was allowed, the
  // transfer's or the member's state refused it, and each screen answers it
  // differently from a generic `validation`.
  'ownership_transfer_state',
  // SiyahTuş addition — an empty report window (tm 459 · audit F45): `from`
  // and `to` name the same instant, so a report filtering `>= from AND <= to`
  // would answer zeros for a well-formed request. 400: the request is the
  // thing to fix — send the day (`2026-11-05`), which covers the whole day, or
  // two different instants. Not `validation`: the values parse, the window
  // they make is what is refused, and a client can say so in words.
  'range_empty',
  // SiyahTuş addition — a transcript mailed on demand (AR-04 · tm 338): an
  // address that is neither the player's own nor at one of the workspace's
  // allowed domains (AR-04-S3). 403 like `message_rejected`: the caller may
  // mail transcripts, the workspace's rule refused this recipient, and the
  // modal answers "pick an allowed address" rather than "you lack permission".
  'recipient_not_allowed',
  // SiyahTuş addition — the root panel's sign-in (tm 452 · audit F31). The
  // operator sign-in and the second-factor code count every attempt in Redis;
  // when that count cannot be read the attempt is refused rather than let
  // through uncounted, because a password holder could otherwise try codes
  // without end. 503: nothing was wrong with the request, the budget it must
  // pass is unreachable for a moment. Not `service_unavailable` — the screen
  // says "sign-in is paused", not "the service is down". The tenant API's
  // buckets still fail open.
  'rate_limit_unavailable',
  // SiyahTuş addition — who may answer the customer (tm 475 · owner decision
  // 2026-11-06). A message the customer would see, from a teammate the open
  // connection is not assigned to: nobody has it (`details.reason`
  // `unassigned`), the AI is answering it or is held back (`ai`), or a
  // colleague has it (`assigned_to_other`) — see `reply-assignment.ts`. 409
  // like `chat_claim_refused`: the caller may write here, the connection's
  // state refused this message, and the composer answers "take it first"
  // rather than "you lack permission". An internal note is never refused.
  'reply_requires_assignment',
  'request_timeout',
  // SiyahTuş addition — the sandbox workspace (FR-MOD-11.5 · 11.5-f). A licence may
  // hold at most one sandbox, and asking for a second is a conflict rather than
  // a malformed request: the caller's body was fine, the workspace's state is
  // what refused them. Kept narrow like `website_exists`/`ticket_exists` rather
  // than folding into a generic conflict, which is how the rest of this list is
  // written.
  'sandbox_exists',
  'service_unavailable',
  // SiyahTuş addition — supervisor takeover (FR-MOD-08.6.3). Two supervisors racing
  // to seize the same chat: the conditional re-assign lets exactly one win, and
  // the loser gets this 409. Not `not_allowed` (that is an authorization verdict
  // — the loser *was* allowed, they simply lost the race) and not `chat_inactive`
  // (the chat is open); kept narrow like `ticket_exists`, not a generic conflict.
  'takeover_conflict',
  // SiyahTuş addition — manual assignment (WG-07 · tm 346): "Take" on a
  // conversation waiting in a team's queue, or since tm 475.3 one in the AI
  // phase, that refused — somebody has it (`details.reason` `claimed`), the
  // caller is at their concurrent limit (`limit`), or it waits neither in a
  // queue nor on the AI (`not_waiting`). 409 and narrow like
  // `takeover_conflict`: the Queued view drops the row or says "you are full"
  // instead of showing an error.
  'chat_claim_refused',
  // SiyahTuş addition — ready-made templates (AI-15 · tm 311.3): switching off
  // or deleting an installed copy of a locked template (`self_exclusion`,
  // `responsible_gambling_signal`). The request was fine and allowed; the
  // copy's lock, which the server derives from its template, refused it.
  'template_locked',
  // SiyahTuş addition. The source catalogue (v2-03 §1.8) is chat-only — ticketing
  // lives in a separate product there — so it has no "this already exists"
  // conflict. Kept narrow rather than adding a generic `conflict`, which is how
  // the rest of this list is written (`group_offline`, not `unavailable`).
  'ticket_exists',
  // SiyahTuş additions — ticket replies (HD-01 · tm 356). Writing to a ticket
  // that was merged into another: the conversation lives on the primary now,
  // and `details.primary_ticket_id` says where, so the console can go there
  // instead of showing an error. And a reply to a player who left no e-mail
  // address: the ticket is fine, there is simply nobody to send it to — a note
  // is still allowed. Both 409, kept narrow like `ticket_exists`.
  'ticket_merged',
  'ticket_no_recipient',
  'too_many_requests',
  // SiyahTuş addition — two-factor authentication (NFR-S11 · FR-MOD-00.1). Asking
  // to set up a second factor on an account that already has a live one
  // (S11-2FA-d). A conflict rather than a malformed request: the body was fine,
  // the account's state is what refused it — and the client needs to tell this
  // apart from a rejected code, because the answer is "turn it off first", not
  // "try again". Kept narrow like `sandbox_exists`/`ticket_exists` rather than
  // folded into a generic conflict, which is how the rest of this list is
  // written.
  'two_factor_already_enabled',
  // SiyahTuş addition — two-factor authentication (NFR-S11 · FR-MOD-00.1). The
  // second login step (S11-2FA-e) answers with this rather than
  // `authentication`: the password was correct, a second factor is simply
  // still owed, and a client needs to tell the two apart to know whether to
  // show a code screen or a login form.
  'two_factor_required',
  'unsupported_version',
  // SiyahTuş addition — single-use upload URLs (tm 446 · audit F43). A signed
  // `PUT /uploads/{key}` to a key that already holds a file: the first PUT
  // that stored bytes spent the grant. 409 like `knowledge_source_exists` —
  // the URL is genuine and live, the key's state refused it — and a client
  // asks for a new grant rather than replacing what a conversation may
  // already be showing.
  'upload_already_written',
  'users_limit_reached',
  'validation',
  // SiyahTuş addition. Websites (FR-MOD-08.5.2) are not in the source catalogue
  // (v2-03 §1.8, chat-only); a duplicate install domain is a conflict, kept
  // narrow like `ticket_exists`/`account_exists` rather than a generic one.
  'website_exists',
  'wrong_product_version',
] as const;

export type ErrorType = (typeof ERROR_TYPES)[number];

/**
 * type → HTTP status. The source platform never published this mapping
 * (v2-03 §1.8 flags it as a gap); these are the clone's locked choices.
 */
export const ERROR_STATUS: Record<ErrorType, number> = {
  account_exists: 409,
  ai_agent_exists: 409,
  ai_config_revision_conflict: 409,
  ai_config_version_state: 409,
  ai_suggestion_state: 409,
  qa_review_state: 409,
  ai_guardrail_setup_incomplete: 409,
  ai_mode_transition_refused: 409,
  ai_return_blocked: 409,
  ai_test_run_in_progress: 409,
  authentication: 401,
  authorization: 403,
  brand_exists: 409,
  brand_not_found: 404,
  chat_anonymized: 410,
  chat_claim_refused: 409,
  chat_inactive: 409,
  challenge_required: 403,
  customer_banned: 403,
  fallback_rule_exists: 409,
  greeting_not_found: 404,
  group_in_use: 409,
  group_expertise_missing: 409,
  group_not_found: 404,
  group_offline: 409,
  group_protected: 409,
  group_topic_role_taken: 409,
  group_unavailable: 409,
  groups_offline: 409,
  idempotency_in_flight: 409,
  impersonation_forbidden_path: 403,
  impersonation_read_only: 403,
  internal: 500,
  invitation_requires_sign_in: 401,
  knowledge_job_in_progress: 409,
  knowledge_source_exists: 409,
  license_expired: 402,
  limit_reached: 429,
  maintenance: 503,
  message_rejected: 403,
  misdirected_request: 421,
  not_allowed: 403,
  // Enumeration protection (NFR-S5): unknown *and* out-of-tenant resources
  // both surface as 404, never 403.
  not_found: 404,
  ownership_transfer_state: 409,
  pending_requests_limit_reached: 429,
  platform_account_state: 409,
  platform_last_superadmin: 409,
  platform_operation_running: 409,
  platform_payment_state: 409,
  platform_reason_required: 400,
  platform_recent_totp_required: 403,
  platform_totp_enrollment_required: 403,
  platform_totp_required: 403,
  platform_workspace_state: 409,
  range_empty: 400,
  rate_limit_unavailable: 503,
  recipient_not_allowed: 403,
  reply_requires_assignment: 409,
  request_timeout: 408,
  sandbox_exists: 409,
  service_unavailable: 503,
  takeover_conflict: 409,
  template_locked: 409,
  ticket_exists: 409,
  ticket_merged: 409,
  ticket_no_recipient: 409,
  too_many_requests: 429,
  two_factor_already_enabled: 409,
  // Not authenticated yet, same as `authentication` — the second factor is
  // the missing piece, not a different kind of failure.
  two_factor_required: 401,
  unsupported_version: 400,
  upload_already_written: 409,
  users_limit_reached: 429,
  validation: 400,
  website_exists: 409,
  wrong_product_version: 409,
};

export interface ApiErrorBody {
  error: {
    type: ErrorType;
    message: string;
    request_id: string;
    details?: Record<string, unknown>;
  };
}

export function isErrorType(value: unknown): value is ErrorType {
  return typeof value === 'string' && (ERROR_TYPES as readonly string[]).includes(value);
}
