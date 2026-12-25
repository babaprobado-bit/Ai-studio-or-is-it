import { randomUUID } from 'node:crypto';
import { accessForTool, validateToolArguments } from './protocol.mjs';

const DEFAULT_TTL_MS = 120_000;
const DEFAULT_AUTOMATION_LEASE_MS = 60_000;
const MAX_AUTONOMOUS_ACTIONS = 40;
const LOCAL_ACTOR = 'local';

export class PermissionBroker {
  #proposals = new Map();
  #automationGrants = new Map();
  #ttlMs;
  #automationLeaseMs;

  constructor({ ttlMs = DEFAULT_TTL_MS, automationLeaseMs = DEFAULT_AUTOMATION_LEASE_MS } = {}) {
    if (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 600_000) {
      throw new TypeError('ttlMs must be between 1000 and 600000');
    }
    if (!Number.isInteger(automationLeaseMs) || automationLeaseMs < 1_000 || automationLeaseMs > 300_000) {
      throw new TypeError('automationLeaseMs must be between 1000 and 300000');
    }
    this.#ttlMs = ttlMs;
    this.#automationLeaseMs = automationLeaseMs;
  }

  startAutomation(actorId = LOCAL_ACTOR) {
    this.#assertActorId(actorId);
    const now = Date.now();
    const existing = this.#automationGrants.get(actorId);
    if (existing && existing.expiresAt > now) {
      const error = new Error('Autonomous control is already active for this device session');
      error.statusCode = 409;
      throw error;
    }
    this.#automationGrants.delete(actorId);
    const grant = {
      actorId,
      sessionId: randomUUID(),
      startedAt: now,
      expiresAt: now + this.#automationLeaseMs,
      actionCount: 0
    };
    this.#automationGrants.set(actorId, grant);
    return this.#automationStatus(grant, now);
  }

  renewAutomation(actorId = LOCAL_ACTOR, sessionId = '') {
    this.#assertActorId(actorId);
    const grant = this.#automationGrants.get(actorId);
    const now = Date.now();
    if (!grant || grant.expiresAt <= now || grant.sessionId !== sessionId) {
      if (grant && grant.expiresAt <= now) this.#automationGrants.delete(actorId);
      const error = new Error('Autonomous control session expired or changed; start it again');
      error.statusCode = 403;
      throw error;
    }
    grant.expiresAt = now + this.#automationLeaseMs;
    return this.#automationStatus(grant, now);
  }

  stopAutomation(actorId = LOCAL_ACTOR, sessionId = undefined) {
    this.#assertActorId(actorId);
    const grant = this.#automationGrants.get(actorId);
    if (grant && (sessionId === undefined || grant.sessionId === sessionId)) {
      this.#automationGrants.delete(actorId);
    }
    return this.automationStatus(actorId);
  }

  automationStatus(actorId = LOCAL_ACTOR) {
    this.#assertActorId(actorId);
    const grant = this.#automationGrants.get(actorId);
    const now = Date.now();
    if (!grant || grant.expiresAt <= now) {
      this.#automationGrants.delete(actorId);
      return { active: false, expiresAt: null, remainingMs: 0 };
    }
    return this.#automationStatus(grant, now);
  }

  authorizeAutonomousAction(tool, args = {}, actorId = LOCAL_ACTOR, task = '', sessionId = '') {
    const status = this.automationStatus(actorId);
    if (!status.active || status.sessionId !== sessionId) {
      const error = new Error('Autonomous control is not enabled for this device session');
      error.statusCode = 403;
      throw error;
    }
    if (accessForTool(tool) !== 'write') {
      throw new TypeError('Autonomous control only permits validated GUI write actions');
    }
    const grant = this.#automationGrants.get(actorId);
    if (grant.actionCount >= MAX_AUTONOMOUS_ACTIONS) {
      const error = new Error('Autonomous control reached its 40-action session limit');
      error.statusCode = 403;
      throw error;
    }
    const safeArgs = validateToolArguments(tool, args);
    if (tool === 'type_text' &&
        (typeof task !== 'string' || task.length > 1200 || !task.includes(safeArgs.text))) {
      const error = new Error('Autonomous text input must exactly match text supplied in the screened user task');
      error.statusCode = 403;
      throw error;
    }
    grant.actionCount += 1;
    return {
      id: randomUUID(),
      tool,
      args: safeArgs,
      requestedById: actorId,
      mode: 'autonomous',
      actionCount: grant.actionCount
    };
  }

  #assertActorId(actorId) {
    if (typeof actorId !== 'string' || !actorId || actorId.length > 128) {
      throw new TypeError('A valid requester identity is required');
    }
  }

  #automationStatus(grant, now) {
    return {
      active: true,
      sessionId: grant.sessionId,
      startedAt: grant.startedAt,
      expiresAt: grant.expiresAt,
      remainingMs: Math.max(0, grant.expiresAt - now),
      actionCount: grant.actionCount,
      remainingActions: Math.max(0, MAX_AUTONOMOUS_ACTIONS - grant.actionCount)
    };
  }

  propose({ tool, args = {}, requestedBy = 'user', requestedById = LOCAL_ACTOR }) {
    if (accessForTool(tool) !== 'write') {
      throw new TypeError('Only write actions need an approval proposal');
    }
    if (typeof requestedById !== 'string' || !requestedById || requestedById.length > 128) {
      throw new TypeError('A valid requester identity is required');
    }
    const safeArgs = validateToolArguments(tool, args);
    this.#prune();
    if (this.#proposals.size > 0) {
      throw new Error('Resolve the current action before creating another');
    }
    const id = randomUUID();
    const now = Date.now();
    const proposal = {
      id,
      tool,
      args: safeArgs,
      requestedBy: String(requestedBy).slice(0, 64),
      requestedById,
      status: 'pending',
      createdAt: now,
      expiresAt: now + this.#ttlMs
    };
    this.#proposals.set(id, proposal);
    return this.#publicView(proposal);
  }

  approve(id, explicitConfirmation, actorId = LOCAL_ACTOR) {
    const proposal = this.#getPending(id, actorId);
    if (explicitConfirmation !== true) {
      throw new Error('An explicit user confirmation is required');
    }
    proposal.status = 'approved';
    proposal.approvedAt = Date.now();
    return this.#publicView(proposal);
  }

  deny(id, actorId = LOCAL_ACTOR) {
    const proposal = this.#getActive(id, actorId);
    proposal.status = 'denied';
    proposal.deniedAt = Date.now();
    const result = this.#publicView(proposal);
    this.#proposals.delete(id);
    return result;
  }

  cancel(id, actorId = LOCAL_ACTOR) {
    const proposal = this.#getActive(id, actorId);
    proposal.status = 'cancelled';
    proposal.cancelledAt = Date.now();
    const result = this.#publicView(proposal);
    this.#proposals.delete(id);
    return result;
  }

  consume(id, actorId = LOCAL_ACTOR) {
    const proposal = this.#proposals.get(id);
    if (!proposal || proposal.expiresAt <= Date.now()) {
      this.#proposals.delete(id);
      throw new Error('Approval not found or expired');
    }
    this.#assertActor(proposal, actorId);
    if (proposal.status !== 'approved') {
      throw new Error('Action has not been approved');
    }
    const approvedAction = {
      id: proposal.id,
      tool: proposal.tool,
      args: { ...proposal.args },
      requestedBy: proposal.requestedBy
    };
    this.#proposals.delete(id);
    return approvedAction;
  }

  listPending(actorId = LOCAL_ACTOR) {
    this.#prune();
    return [...this.#proposals.values()]
      .filter((proposal) =>
        proposal.status === 'pending' &&
        (actorId === LOCAL_ACTOR || proposal.requestedById === actorId)
      )
      .map((proposal) => this.#publicView(proposal));
  }

  listApproved(actorId = LOCAL_ACTOR) {
    this.#prune();
    return [...this.#proposals.values()]
      .filter((proposal) =>
        proposal.status === 'approved' &&
        (actorId === LOCAL_ACTOR || proposal.requestedById === actorId)
      )
      .map((proposal) => this.#publicView(proposal));
  }

  #assertActor(proposal, actorId) {
    if (actorId !== LOCAL_ACTOR && proposal.requestedById !== actorId) {
      throw new Error('Only the requesting device or the Windows local user can manage this action');
    }
  }

  #getPending(id, actorId) {
    const proposal = this.#getActive(id, actorId);
    if (proposal.status !== 'pending') {
      throw new Error('Approval is no longer pending');
    }
    return proposal;
  }

  #getActive(id, actorId) {
    const proposal = this.#proposals.get(id);
    if (!proposal || proposal.expiresAt <= Date.now()) {
      this.#proposals.delete(id);
      throw new Error('Approval not found or expired');
    }
    this.#assertActor(proposal, actorId);
    if (!['pending', 'approved'].includes(proposal.status)) {
      throw new Error('Approval is no longer active');
    }
    return proposal;
  }

  #prune() {
    const now = Date.now();
    for (const [id, proposal] of this.#proposals) {
      if (proposal.expiresAt <= now ||
          ['denied', 'cancelled', 'executed'].includes(proposal.status)) {
        this.#proposals.delete(id);
      }
    }
  }

  #publicView(proposal) {
    return {
      id: proposal.id,
      tool: proposal.tool,
      args: { ...proposal.args },
      requestedBy: proposal.requestedBy,
      status: proposal.status,
      createdAt: proposal.createdAt,
      expiresAt: proposal.expiresAt
    };
  }
}