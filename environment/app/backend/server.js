const express = require('express');
const cors = require('cors');
const store = require('./store');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/agents', (req, res) => {
  res.json(store.listAgents());
});

app.post('/api/agents', (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }
  const agent = store.createAgent(name);
  res.status(201).json(agent);
});

app.get('/api/tickets', (req, res) => {
  res.json(store.listTickets());
});

app.post('/api/tickets', (req, res) => {
  const {
    title,
    effort_points: effortPoints,
    opened_by: openedBy,
    resolver_ids: resolverIds,
    weights
  } = req.body;

  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (!cleanTitle) {
    return res.status(400).json({ error: 'title is required' });
  }
  if (!Number.isInteger(effortPoints) || effortPoints <= 0) {
    return res.status(400).json({ error: 'effort_points must be a positive integer' });
  }
  if (!store.findAgent(openedBy)) {
    return res.status(400).json({ error: 'opened_by must reference an existing agent' });
  }
  if (!Array.isArray(resolverIds) || resolverIds.length === 0) {
    return res.status(400).json({ error: 'resolver_ids must be a non-empty array' });
  }
  for (const id of resolverIds) {
    if (!store.findAgent(id)) {
      return res.status(400).json({ error: `resolver_ids contains unknown agent ${id}` });
    }
  }
  if (weights !== undefined && (typeof weights !== 'object' || weights === null || Array.isArray(weights))) {
    return res.status(400).json({ error: 'weights must be an object mapping agent id to a positive weight' });
  }

  const ticket = store.createTicket({
    title: cleanTitle,
    effortPoints,
    openedBy,
    resolverIds,
    weights
  });
  res.status(201).json(ticket);
});

app.delete('/api/tickets/:id', (req, res) => {
  const id = req.params.id;
  const removed = store.deleteTicket(id);
  if (!removed) {
    return res.status(404).json({ error: `no ticket with id ${id}` });
  }
  res.status(200).json({ deleted: true, id });
});

app.get('/api/workload', (req, res) => {
  res.json(store.computeWorkload());
});

app.get('/api/disputes', (req, res) => {
  res.json(store.listDisputes());
});

app.post('/api/disputes', (req, res) => {
  const { agent_id: agentId, points } = req.body;

  if (!store.findAgent(agentId)) {
    return res.status(400).json({ error: 'agent_id must reference an existing agent' });
  }
  if (!Number.isInteger(points) || points <= 0) {
    return res.status(400).json({ error: 'points must be a positive integer' });
  }

  const dispute = store.createDispute({ agentId, points });
  res.status(201).json(dispute);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`QueueTrack backend listening on port ${PORT}`);
});

module.exports = app;
