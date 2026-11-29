import { randomUUID } from 'node:crypto';
import { accessForTool, validateToolArguments } from './protocol.mjs';

const DEFAULT_TTL_MS = 120_000;
const LOCAL_ACTOR = 'local';

export class PermissionBroker {
  #proposals = new Map();
  #ttlMs;

  constructor({ ttlMs = DEFAULT_TTL_MS } = {}) {
    if (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 600_000) {
      throw new TypeError('ttlMs must be between 1000 and 600000');
    }
    this.#ttlMs = ttlMs;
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