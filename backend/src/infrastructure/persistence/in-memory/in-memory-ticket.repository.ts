import {
  ITicketRepository,
  CreateTicketData,
  TicketModel,
} from '../../../application/interfaces/ticket-repository.interface';

/**
 * In-memory adapter used by the automated tests (and usable for local
 * experiments without PostgreSQL). State is per instance so tests and
 * tenants never leak into each other, and ticket numbers are sequential
 * per tenant + queue, matching the Prisma adapter's contract.
 */
export class InMemoryTicketRepository implements ITicketRepository {
  private tickets: TicketModel[] = [];
  private currentId = 1;

  async create(data: CreateTicketData): Promise<TicketModel> {
    const lastNumber = this.tickets
      .filter((t) => t.tenantId === data.tenantId && t.queueId === data.queueId)
      .reduce((max, t) => Math.max(max, t.number), 0);

    const ticket: TicketModel = {
      id: `ticket-${Date.now()}-${this.currentId++}`,
      tenantId: data.tenantId,
      queueId: data.queueId,
      number: lastNumber + 1,
      customerName: data.customerName,
      status: data.status,
      createdAt: new Date(),
    };

    this.tickets.push(ticket);
    return { ...ticket };
  }

  async findNextWaiting(
    tenantId: string,
    queueId: string,
  ): Promise<TicketModel | null> {
    const nextWaiting = this.tickets
      .filter(
        (t) =>
          t.tenantId === tenantId &&
          t.queueId === queueId &&
          t.status === 'WAITING',
      )
      .sort((a, b) => a.number - b.number)[0];

    return nextWaiting ? { ...nextWaiting } : null;
  }

  async callNextTicket(ticketId: string): Promise<TicketModel> {
    const ticket = this.tickets.find((t) => t.id === ticketId);
    if (!ticket) {
      throw new Error(`Ticket ${ticketId} not found`);
    }
    if (ticket.status !== 'WAITING') {
      throw new Error(
        `Ticket ${ticketId} is not WAITING (current status: ${ticket.status})`,
      );
    }

    ticket.status = 'CALLING';
    ticket.calledAt = new Date();
    return { ...ticket };
  }

  async finishTicket(ticketId: string, tenantId: string): Promise<TicketModel> {
    const ticket = this.tickets.find(
      (t) => t.id === ticketId && t.tenantId === tenantId,
    );
    if (!ticket) {
      throw new Error(`Ticket ${ticketId} not found`);
    }
    if (ticket.status !== 'CALLING') {
      throw new Error(
        `Ticket ${ticketId} is not CALLING (current status: ${ticket.status})`,
      );
    }

    ticket.status = 'FINISHED';
    ticket.finishedAt = new Date();
    return { ...ticket };
  }
}
