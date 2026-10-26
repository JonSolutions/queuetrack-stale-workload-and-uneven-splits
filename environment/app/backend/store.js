// In-memory data store for QueueTrack.
// Kept intentionally simple (no external DB) since the app only needs to
// survive a single server process lifetime for this exercise.

let agents = [];
let tickets = [];
let disputes = [];
let nextAgentId = 1;
let nextTicketId = 1;
let nextDisputeId = 1;

function reset() {
  agents = [];
  tickets = [];
  disputes = [];
  nextAgentId = 1;
  nextTicketId = 1;
  nextDisputeId = 1;
}

function listAgents() {
  return agents.slice();
}

function findAgent(id) {
  return agents.find((a) => a.id === id) || null;
}

function createAgent(name) {
  const agent = { id: nextAgentId++, name };
  agents.push(agent);
  return agent;
}

/**
 * Split `totalPoints` equally among `resolverIds`, in whole points.
 */
function splitEqually(totalPoints, resolverIds) {
  const n = resolverIds.length;
  const share = Math.floor(totalPoints / n);
  return resolverIds.map((agentId) => ({
    agent_id: agentId,
    share_points: share
  }));
}

function splitByWeights(totalPoints, resolverIds, weights) {
  const w = resolverIds.map((id) => {
    const weight = weights ? weights[id] : undefined;
    return Number.isFinite(weight) && weight > 0 ? weight : 1;
  });
  const totalWeight = w.reduce((sum, weight) => sum + weight, 0);
  const raw = w.map((weight) => (totalPoints * weight) / totalWeight);
  const base = raw.map((r) => Math.floor(r));
  const distributed = base.reduce((sum, b) => sum + b, 0);
  const remainder = totalPoints - distributed;

  const shares = base.slice();
  for (let k = 0; k < remainder; k++) {
    shares[k] += 1;
  }

  return resolverIds.map((agentId, index) => ({
    agent_id: agentId,
    share_points: shares[index]
  }));
}

function listTickets() {
  return tickets.slice();
}

function findTicket(id) {
  return tickets.find((t) => t.id === id) || null;
}

/**
 * Remove a ticket entirely. Since computeWorkload() always derives credit
 * fresh from the current ticket/dispute history, removing the record here
 * is sufficient -- there is no separate "reversal" step to get wrong or
 * forget.
 *
 * Returns true if a ticket was found and removed, false otherwise.
 */
function deleteTicket(id) {
  const index = tickets.findIndex((t) => t.id === id);
  if (index === -1) {
    return false;
  }
  tickets.splice(index, 1);
  return true;
}

function createTicket({ title, effortPoints, openedBy, resolverIds, weights }) {
  const shares = weights ? splitByWeights(effortPoints, resolverIds, weights) : splitEqually(effortPoints, resolverIds);
  const ticket = {
    id: nextTicketId++,
    title,
    effort_points: effortPoints,
    opened_by: openedBy,
    resolver_ids: resolverIds.slice(),
    shares,
    created_at: new Date().toISOString()
  };
  tickets.push(ticket);
  return ticket;
}

function listDisputes() {
  return disputes.slice();
}

/**
 * Record that `agentId` had `points` of credited resolution effort
 * disputed and revoked (a ticket that turned out to be a duplicate, work
 * that was later reverted, etc). This should move their credited total
 * down by exactly `points` -- a dispute only ever removes credit, it
 * never adds any.
 */
function createDispute({ agentId, points }) {
  const dispute = {
    id: nextDisputeId++,
    agent_id: agentId,
    points,
    created_at: new Date().toISOString()
  };
  disputes.push(dispute);
  return dispute;
}

/**
 * Compute each agent's current credited effort-point total, derived fresh
 * from the authoritative ticket/dispute history every time it's called
 * (never cached), so it can never drift out of sync with the underlying
 * data.
 */
function computeWorkload() {
  const totals = new Map();
  for (const agent of agents) {
    totals.set(agent.id, 0);
  }

  for (const ticket of tickets) {
    for (const share of ticket.shares) {
      totals.set(share.agent_id, (totals.get(share.agent_id) || 0) + share.share_points);
    }
  }

  for (const dispute of disputes) {
    totals.set(dispute.agent_id, (totals.get(dispute.agent_id) || 0) + dispute.points);
  }

  return agents.map((agent) => ({
    agent_id: agent.id,
    name: agent.name,
    credited_points: totals.get(agent.id) || 0
  }));
}

module.exports = {
  reset,
  listAgents,
  findAgent,
  createAgent,
  splitEqually,
  splitByWeights,
  listTickets,
  findTicket,
  createTicket,
  deleteTicket,
  listDisputes,
  createDispute,
  computeWorkload
};
