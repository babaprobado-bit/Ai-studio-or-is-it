import { randomUUID } from 'node:crypto';
import { accessForTool, validateToolArguments } from './protocol.mjs';

const DEFAULT_TTL_MS = 120_000;

export class PermissionBroker {
  #proposals = new Map();
  #ttlMs;

  constructor({ ttlMs = DEFAULT_TTL_MS } = {}) {
    if (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 600_000) {
      throw new TypeError('ttlMs must be between 1000 and 600000');
    }
    this.#ttlMs = ttlMs;
  }

  propose({ tool, args = {}, requestedBy = 'user' }) {
    if (accessForTool(tool) !== 'write') {
      throw new TypeError('Only write actions need an approval proposal');
    }
    const safeArgs = validateToolArguments(tool, args);
    const id = randomUUID();
    const now = Date.now();
    const proposal = {
      id,
      tool,
      args: safeArgs,
      requestedBy: String(requestedBy).slice(0, 64),
      status: 'pending',
      createdAt: now,
      expiresAt: now + this.#ttlMs
    };
    this.#proposals.set(id, proposal);
    this.#prune();
    return this.#publicView(proposal);
  }

  approve(id, explicitConfirmation) {
    const proposal = this.#getPending(id);
    if (explicitConfirmation !== true) {
      throw new Error('An explicit user confirmation is required');
    }
    proposal.status = 'approved';
    proposal.approvedAt = Date.now();
    return this.#publicView(proposal);
  }

  deny(id) {
    const proposal = this.#getPending(id);
    proposal.status = 'denied';
    proposal.deniedAt = Date.now();
    return this.#publicView(proposal);
  }

  consume(id) {
    const proposal = this.#proposals.get(id);
    if (!proposal || proposal.expiresAt <= Date.now()) {
      this.#proposals.delete(id);
      throw new Error('Approval not found or expired');
    }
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

  listPending() {
    this.#prune();
    return [...this.#proposals.values()]
      .filter((proposal) => proposal.status === 'pending')
      .map((proposal) => this.#publicView(proposal));
  }

  #getPending(id) {
    const proposal = this.#proposals.get(id);
    if (!proposal || proposal.expiresAt <= Date.now()) {
      this.#proposals.delete(id);
      throw new Error('Approval not found or expired');
    }
    if (proposal.status !== 'pending') {
      throw new Error('Approval is no longer pending');
    }
    return proposal;
  }

  #prune() {
    const now = Date.now();
    for (const [id, proposal] of this.#proposals) {
      if (proposal.expiresAt <= now ||
          ['denied'].includes(proposal.status)) {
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