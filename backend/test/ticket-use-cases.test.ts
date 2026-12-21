import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CreateTicketUseCase } from '../src/application/use-cases/tickets/create-ticket.use-case';
import { CallNextTicketUseCase } from '../src/application/use-cases/tickets/call-next-ticket.use-case';
import { FinishTicketUseCase } from '../src/application/use-cases/tickets/finish-ticket.use-case';
import { InMemoryTicketRepository } from '../src/infrastructure/persistence/in-memory/in-memory-ticket.repository';
import { IMessageQueue } from '../src/application/interfaces/message-queue.interface';
import { IWebSocketGateway } from '../src/application/interfaces/websocket-gateway.interface';

class RecordingMessageQueue implements IMessageQueue {
  published: Array<{ topic: string; payload: any }> = [];
  async publish(topic: string, payload: unknown): Promise<void> {
    this.published.push({ topic, payload });
  }
}

class RecordingWsGateway implements IWebSocketGateway {
  emitted: Array<{ event: string; data: any; tenantId: string; queueId: string }> = [];
  emitToQueue(event: string, data: any, tenantId: string, queueId: string): void {
    this.emitted.push({ event, data, tenantId, queueId });
  }
}

const TENANT = 'tenant-1';
const QUEUE = 'queue-1';

describe('ticket use cases (create -> call next -> finish)', () => {
  let repository: InMemoryTicketRepository;
  let messageQueue: RecordingMessageQueue;
  let wsGateway: RecordingWsGateway;
  let createTicket: CreateTicketUseCase;
  let callNext: CallNextTicketUseCase;
  let finish: FinishTicketUseCase;

  beforeEach(() => {
    repository = new InMemoryTicketRepository();
    messageQueue = new RecordingMessageQueue();
    wsGateway = new RecordingWsGateway();
    createTicket = new CreateTicketUseCase(repository, messageQueue, wsGateway);
    callNext = new CallNextTicketUseCase(repository, messageQueue, wsGateway);
    finish = new FinishTicketUseCase(repository, messageQueue, wsGateway);
  });

  it('creates a WAITING ticket with the next sequential number and publishes events', async () => {
    const first = await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Ana' });
    const second = await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Bruno' });

    assert.equal(first.status, 'WAITING');
    assert.equal(first.number, 1);
    assert.equal(second.number, 2);
    assert.ok(first.createdAt instanceof Date);

    assert.deepEqual(
      wsGateway.emitted.map((e) => e.event),
      ['ticket.created', 'ticket.created'],
    );
    assert.equal(wsGateway.emitted[0].tenantId, TENANT);
    assert.equal(wsGateway.emitted[0].queueId, QUEUE);
    assert.deepEqual(
      messageQueue.published.map((p) => p.topic),
      [`tenant.${TENANT}.ticket.created`, `tenant.${TENANT}.ticket.created`],
    );
    assert.equal(messageQueue.published[0].payload.number, 1);
  });

  it('trims the customer name and rejects a blank one without publishing', async () => {
    const created = await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: '  Ana  ' });
    assert.equal(created.customerName, 'Ana');

    await assert.rejects(
      () => createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: '   ' }),
      /customerName is required/,
    );
    assert.equal(messageQueue.published.length, 1);
    assert.equal(wsGateway.emitted.length, 1);
  });

  it('keeps numbering independent per queue and per tenant', async () => {
    await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Ana' });
    const otherQueue = await createTicket.execute({ tenantId: TENANT, queueId: 'queue-2', customerName: 'Bruno' });
    const otherTenant = await createTicket.execute({ tenantId: 'tenant-2', queueId: QUEUE, customerName: 'Carla' });

    assert.equal(otherQueue.number, 1);
    assert.equal(otherTenant.number, 1);
  });

  it('calls tickets in FIFO order and never reuses a number after a call', async () => {
    await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Ana' });
    await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Bruno' });

    const called = await callNext.execute({ tenantId: TENANT, queueId: QUEUE });
    assert.equal(called.customerName, 'Ana');
    assert.equal(called.number, 1);
    assert.equal(called.status, 'CALLING');
    assert.ok(called.calledAt instanceof Date);

    const third = await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Carla' });
    assert.equal(third.number, 3);

    const calledSecond = await callNext.execute({ tenantId: TENANT, queueId: QUEUE });
    assert.equal(calledSecond.customerName, 'Bruno');

    assert.ok(wsGateway.emitted.some((e) => e.event === 'ticket.called' && e.data.number === 1));
    assert.ok(messageQueue.published.some((p) => p.topic === `tenant.${TENANT}.ticket.called`));
  });

  it('does not call a ticket from another tenant or queue', async () => {
    await createTicket.execute({ tenantId: 'tenant-2', queueId: QUEUE, customerName: 'Ana' });
    await createTicket.execute({ tenantId: TENANT, queueId: 'queue-2', customerName: 'Bruno' });

    await assert.rejects(
      () => callNext.execute({ tenantId: TENANT, queueId: QUEUE }),
      /No waiting tickets in queue/,
    );
  });

  it('fails to call next on an empty queue and publishes nothing', async () => {
    await assert.rejects(
      () => callNext.execute({ tenantId: TENANT, queueId: QUEUE }),
      /No waiting tickets in queue/,
    );
    assert.equal(messageQueue.published.length, 0);
    assert.equal(wsGateway.emitted.length, 0);
  });

  it('finishes only a CALLING ticket, stamps finishedAt and publishes events', async () => {
    const created = await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Ana' });

    await assert.rejects(
      () => finish.execute({ tenantId: TENANT, ticketId: created.id }),
      /is not CALLING/,
    );

    await callNext.execute({ tenantId: TENANT, queueId: QUEUE });
    const finished = await finish.execute({ tenantId: TENANT, ticketId: created.id });

    assert.equal(finished.status, 'FINISHED');
    assert.ok(finished.finishedAt instanceof Date);
    assert.ok(wsGateway.emitted.some((e) => e.event === 'ticket.finished' && e.queueId === QUEUE));
    assert.ok(messageQueue.published.some((p) => p.topic === `tenant.${TENANT}.ticket.finished`));

    await assert.rejects(
      () => finish.execute({ tenantId: TENANT, ticketId: created.id }),
      /is not CALLING/,
    );
  });

  it('does not finish a ticket belonging to another tenant', async () => {
    const created = await createTicket.execute({ tenantId: TENANT, queueId: QUEUE, customerName: 'Ana' });
    await callNext.execute({ tenantId: TENANT, queueId: QUEUE });

    await assert.rejects(
      () => finish.execute({ tenantId: 'tenant-2', ticketId: created.id }),
      /not found/,
    );
  });

  it('rejects finishing an unknown ticket', async () => {
    await assert.rejects(
      () => finish.execute({ tenantId: TENANT, ticketId: 'does-not-exist' }),
      /not found/,
    );
  });
});
