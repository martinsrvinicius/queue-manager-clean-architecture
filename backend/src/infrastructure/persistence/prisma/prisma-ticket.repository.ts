import { PrismaClient } from '@prisma/client';
import {
  ITicketRepository,
  CreateTicketData,
  TicketModel,
} from '../../../application/interfaces/ticket-repository.interface';

/**
 * PostgreSQL adapter (Prisma). It enforces the same contract as the
 * in-memory adapter covered by the tests:
 * - ticket numbers are sequential per tenant + queue and never reused
 *   after a ticket leaves WAITING;
 * - a ticket can only be called from WAITING and finished from CALLING;
 * - finishing is scoped to the owning tenant.
 *
 * Known limitation: the read-then-write transitions are not yet guarded
 * by a conditional update/transaction, so two concurrent calls could
 * race. See README "Known limitations".
 */
export class PrismaTicketRepository implements ITicketRepository {
  constructor(private prisma: PrismaClient) {}

  async create(data: CreateTicketData): Promise<TicketModel> {
    const lastTicket = await this.prisma.ticket.findFirst({
      where: { tenantId: data.tenantId, queueId: data.queueId },
      orderBy: { number: 'desc' },
    });

    const nextNumber = lastTicket ? lastTicket.number + 1 : 1;

    const ticket = await this.prisma.ticket.create({
      data: {
        tenantId: data.tenantId,
        queueId: data.queueId,
        customerName: data.customerName,
        number: nextNumber,
        status: 'WAITING',
      },
    });

    return {
      id: ticket.id,
      tenantId: ticket.tenantId,
      queueId: ticket.queueId,
      number: ticket.number,
      customerName: ticket.customerName,
      status: ticket.status,
      createdAt: ticket.createdAt,
    };
  }

  async findNextWaiting(
    tenantId: string,
    queueId: string,
  ): Promise<TicketModel | null> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { tenantId, queueId, status: 'WAITING' },
      orderBy: { number: 'asc' },
    });

    if (!ticket) return null;

    return {
      id: ticket.id,
      tenantId: ticket.tenantId,
      queueId: ticket.queueId,
      number: ticket.number,
      customerName: ticket.customerName,
      status: ticket.status,
      createdAt: ticket.createdAt,
    };
  }

  async callNextTicket(ticketId: string): Promise<TicketModel> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
    });
    if (!ticket) {
      throw new Error(`Ticket ${ticketId} not found`);
    }
    if (ticket.status !== 'WAITING') {
      throw new Error(
        `Ticket ${ticketId} is not WAITING (current status: ${ticket.status})`,
      );
    }

    const updated = await this.prisma.ticket.update({
      where: { id: ticketId },
      data: { status: 'CALLING', calledAt: new Date() },
    });

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      queueId: updated.queueId,
      number: updated.number,
      customerName: updated.customerName,
      status: updated.status,
      createdAt: updated.createdAt,
      calledAt: updated.calledAt ?? undefined,
    };
  }

  async finishTicket(ticketId: string, tenantId: string): Promise<TicketModel> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, tenantId },
    });
    if (!ticket) {
      throw new Error(`Ticket ${ticketId} not found`);
    }
    if (ticket.status !== 'CALLING') {
      throw new Error(
        `Ticket ${ticketId} is not CALLING (current status: ${ticket.status})`,
      );
    }

    const updated = await this.prisma.ticket.update({
      where: { id: ticketId },
      data: { status: 'FINISHED', finishedAt: new Date() },
    });

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      queueId: updated.queueId,
      number: updated.number,
      customerName: updated.customerName,
      status: updated.status,
      createdAt: updated.createdAt,
      calledAt: updated.calledAt ?? undefined,
      finishedAt: updated.finishedAt ?? undefined,
    };
  }
}
