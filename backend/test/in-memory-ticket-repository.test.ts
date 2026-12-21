import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryTicketRepository } from '../src/infrastructure/persistence/in-memory/in-memory-ticket.repository';

describe('InMemoryTicketRepository contract', () => {
  it('isolates state between instances', async () => {
    const a = new InMemoryTicketRepository();
    const b = new InMemoryTicketRepository();

    await a.create({ tenantId: 't1', queueId: 'q1', customerName: 'Ana', status: 'WAITING' });

    assert.equal(await b.findNextWaiting('t1', 'q1'), null);
    const createdInB = await b.create({ tenantId: 't1', queueId: 'q1', customerName: 'Bruno', status: 'WAITING' });
    assert.equal(createdInB.number, 1);
  });

  it('returns the lowest-numbered WAITING ticket first', async () => {
    const repository = new InMemoryTicketRepository();
    const first = await repository.create({ tenantId: 't1', queueId: 'q1', customerName: 'Ana', status: 'WAITING' });
    await repository.create({ tenantId: 't1', queueId: 'q1', customerName: 'Bruno', status: 'WAITING' });

    await repository.callNextTicket(first.id);
    const next = await repository.findNextWaiting('t1', 'q1');
    assert.equal(next?.customerName, 'Bruno');
    assert.equal(next?.number, 2);
  });

  it('rejects calling the same ticket twice', async () => {
    const repository = new InMemoryTicketRepository();
    const ticket = await repository.create({ tenantId: 't1', queueId: 'q1', customerName: 'Ana', status: 'WAITING' });

    await repository.callNextTicket(ticket.id);
    await assert.rejects(() => repository.callNextTicket(ticket.id), /is not WAITING/);
  });

  it('rejects unknown tickets on call and finish', async () => {
    const repository = new InMemoryTicketRepository();
    await assert.rejects(() => repository.callNextTicket('nope'), /not found/);
    await assert.rejects(() => repository.finishTicket('nope', 't1'), /not found/);
  });
});
