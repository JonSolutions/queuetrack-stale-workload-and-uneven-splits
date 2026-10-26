import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function WorkloadLine({ workload }) {
  return (
    <li className="balance-line" data-testid={`balance-${workload.agent_id}`}>
      <span className="balance-line__name">{workload.name}</span>
      <span className="balance-line__amount">{workload.credited_points} pts</span>
    </li>
  );
}

export default function App() {
  const [agents, setAgents] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [workload, setWorkload] = useState([]);
  const [error, setError] = useState('');

  const [agentName, setAgentName] = useState('');

  const [title, setTitle] = useState('');
  const [effortPoints, setEffortPoints] = useState('');
  const [openedBy, setOpenedBy] = useState('');
  const [resolvers, setResolvers] = useState([]);
  const [resolverWeights, setResolverWeights] = useState({});

  const [disputeAgent, setDisputeAgent] = useState('');
  const [disputePoints, setDisputePoints] = useState('');

  const fetchAgents = useCallback(async () => {
    setAgents(await api.getAgents());
  }, []);
  const fetchTickets = useCallback(async () => {
    setTickets(await api.getTickets());
  }, []);
  const fetchWorkload = useCallback(async () => {
    setWorkload(await api.getWorkload());
  }, []);

  useEffect(() => {
    Promise.all([fetchAgents(), fetchTickets(), fetchWorkload()]).catch((e) => setError(e.message));
  }, [fetchAgents, fetchTickets, fetchWorkload]);

  async function handleAddAgent(e) {
    e.preventDefault();
    setError('');
    const name = agentName.trim();
    if (!name) return;
    try {
      await api.createAgent(name);
      setAgentName('');
      await fetchAgents();
    } catch (err) {
      setError(err.message);
    }
  }

  function toggleResolver(id) {
    setResolvers((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  }

  function setResolverWeight(id, value) {
    setResolverWeights((prev) => ({ ...prev, [id]: value }));
  }

  async function handleAddTicket(e) {
    e.preventDefault();
    setError('');
    const pointsValue = Math.round(parseFloat(effortPoints));
    if (!title.trim() || !openedBy || !Number.isFinite(pointsValue) || pointsValue <= 0 || resolvers.length === 0) {
      setError('Fill in a title, a positive number of effort points, who opened it, and who is resolving it.');
      return;
    }
    try {
      const weights = {};
      resolvers.forEach((id) => {
        const raw = resolverWeights[id];
        const parsed = Number(raw);
        weights[id] = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
      });
      await api.createTicket({
        title: title.trim(),
        effort_points: pointsValue,
        opened_by: Number(openedBy),
        resolver_ids: resolvers.map(Number),
        weights
      });
      setTitle('');
      setEffortPoints('');
      setResolvers([]);
      setResolverWeights({});
      await fetchTickets();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteTicket(id) {
    setError('');
    try {
      await api.deleteTicket(id);
      await Promise.all([fetchTickets(), fetchWorkload()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDispute(e) {
    e.preventDefault();
    setError('');
    const pointsValue = Math.round(parseFloat(disputePoints));
    if (!disputeAgent || !Number.isFinite(pointsValue) || pointsValue <= 0) {
      setError('Choose who the dispute is for and a positive number of points.');
      return;
    }
    try {
      await api.createDispute({
        agent_id: Number(disputeAgent),
        points: pointsValue
      });
      setDisputePoints('');
      await fetchWorkload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <h1>QueueTrack</h1>
        <p className="app__tagline">Route support tickets and keep everyone's credited workload straight.</p>
      </header>

      {error && (
        <div className="banner banner--error" data-testid="error-banner">
          {error}
        </div>
      )}

      <div className="layout">
        <section className="panel">
          <h2>Agents</h2>
          <ul className="people-list" data-testid="people-list">
            {agents.map((a) => (
              <li key={a.id} data-testid={`person-${a.id}`}>
                {a.name}
              </li>
            ))}
          </ul>
          <form className="inline-form" data-testid="add-person-form" onSubmit={handleAddAgent}>
            <input
              type="text"
              placeholder="Add an agent"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              data-testid="person-name-input"
            />
            <button type="submit">Add</button>
          </form>

          <h2>Open a ticket</h2>
          <form className="stacked-form" data-testid="add-entry-form" onSubmit={handleAddTicket}>
            <label>
              Title
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                data-testid="entry-description-input"
              />
            </label>
            <label>
              Effort points
              <input
                type="number"
                step="1"
                min="0"
                value={effortPoints}
                onChange={(e) => setEffortPoints(e.target.value)}
                data-testid="entry-points-input"
              />
            </label>
            <label>
              Opened by
              <select value={openedBy} onChange={(e) => setOpenedBy(e.target.value)} data-testid="entry-given-by-select">
                <option value="">Choose an agent</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="participants">
              <legend>Resolvers</legend>
              {agents.map((a) => (
                <label key={a.id} className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={resolvers.includes(a.id)}
                    onChange={() => toggleResolver(a.id)}
                    data-testid={`recipient-${a.id}`}
                  />
                  {a.name}
                  {resolvers.includes(a.id) && (
                    <input
                      type="number"
                      className="participant-shares"
                      min="1"
                      step="1"
                      placeholder="shares"
                      title={`${a.name}'s shares of this ticket's effort (default 1, everyone equal)`}
                      value={resolverWeights[a.id] || ''}
                      onChange={(e) => setResolverWeight(a.id, e.target.value)}
                      data-testid={`shares-${a.id}`}
                    />
                  )}
                </label>
              ))}
            </fieldset>
            <button type="submit">Open ticket</button>
          </form>

          <h2>Dispute credit</h2>
          <form className="inline-form" data-testid="redeem-form" onSubmit={handleDispute}>
            <select value={disputeAgent} onChange={(e) => setDisputeAgent(e.target.value)} data-testid="redeem-person-select">
              <option value="">Who</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="1"
              min="0"
              placeholder="Points"
              value={disputePoints}
              onChange={(e) => setDisputePoints(e.target.value)}
              data-testid="redeem-points-input"
            />
            <button type="submit">Dispute</button>
          </form>
        </section>

        <section className="panel">
          <h2>Workload</h2>
          <ul className="balances-list" data-testid="balances-panel">
            {workload.map((w) => (
              <WorkloadLine key={w.agent_id} workload={w} />
            ))}
          </ul>

          <h2>Ticket queue</h2>
          <ul className="entry-list" data-testid="entry-list">
            {tickets
              .slice()
              .reverse()
              .map((ticket) => {
                const opener = agents.find((a) => a.id === ticket.opened_by);
                return (
                  <li key={ticket.id} className="entry-item" data-testid={`entry-item-${ticket.id}`}>
                    <div className="entry-item__row">
                      <span className="entry-item__description">{ticket.title}</span>
                      <span className="entry-item__amount">{ticket.effort_points} pts</span>
                    </div>
                    <div className="entry-item__meta">
                      opened by {opener ? opener.name : 'someone removed'}
                      <button
                        type="button"
                        className="entry-item__delete"
                        onClick={() => handleDeleteTicket(ticket.id)}
                        data-testid={`delete-entry-${ticket.id}`}
                      >
                        Close
                      </button>
                    </div>
                  </li>
                );
              })}
          </ul>
        </section>
      </div>
    </div>
  );
}
