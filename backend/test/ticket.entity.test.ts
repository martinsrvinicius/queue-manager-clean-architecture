import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Ticket } from '../src/domain/entities/ticket.entity';
import { Queue } from '../src/domain/entities/queue.entity';

function waitingTicket(overrides: Partial<ConstructorParameters<typeof Ticket>[0]> = {}) {
  return new Ticket({
    id: 'ticket-1',
    tenantId: 'tenant-1',
    queueId: 'queue-1',
    number: 1,
    customerName: 'Ana',
    status: 'WAITING',
    createdAt: new Date('2026-01-01T10:00:00Z'),
    ...overrides,
  });
}

describe('Ticket entity lifecycle', () => {
  it('moves WAITING -> CALLING -> IN_SERVICE -> FINISHED and stamps times', () => {
    const ticket = waitingTicket();

    ticket.call();
    assert.equal(ticket.status, 'CALLING');
    assert.ok(ticket.calledAt instanceof Date);

    ticket.startService();
    assert.equal(ticket.status, 'IN_SERVICE');

    ticket.finish();
    assert.equal(ticket.status, 'FINISHED');
    assert.ok(ticket.finishedAt instanceof Date);
  });

  it('rejects calling a ticket that is not WAITING', () => {
    const ticket = waitingTicket({ status: 'CALLING' });
    assert.throws(() => ticket.call(), /only be called when WAITING/);
  });

  it('rejects starting service before the ticket is called', () => {
    const ticket = waitingTicket();
    assert.throws(() => ticket.startService(), /must be called first/);
  });

  it('rejects finishing before service starts (domain rule)', () => {
    const ticket = waitingTicket();
    ticket.call();
    assert.throws(() => ticket.finish(), /must be in service to finish/);
  });

  it('reports waiting time from creation to call, and 0 before being called', () => {
    const ticket = waitingTicket();
    assert.equal(ticket.waitingTimeMs, 0);

    const called = waitingTicket({
      status: 'CALLING',
      calledAt: new Date('2026-01-01T10:05:00Z'),
    });
    assert.equal(called.waitingTimeMs, 5 * 60 * 1000);
  });
});

describe('Queue entity', () => {
  it('activates and deactivates', () => {
    const queue = new Queue({
      id: 'queue-1',
      tenantId: 'tenant-1',
      branchId: 'branch-1',
      name: 'Reception',
      isActive: true,
      createdAt: new Date(),
    });

    queue.deactivate();
    assert.equal(queue.isActive, false);
    queue.activate();
    assert.equal(queue.isActive, true);
  });
});
