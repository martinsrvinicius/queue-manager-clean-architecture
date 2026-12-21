# Demo roadmap — demonstrable queue system

Goal: a short, believable demo of the system running end to end, the way a
reception/clinic queue actually works. The backend flow and three live views
already exist; what is missing is the entry point and state recovery.

## Already in place

- API: create ticket, call next (FIFO), finish — with business-rule tests.
- WebSocket events per tenant + queue; RabbitMQ domain events + worker.
- Frontend views: dashboard counts, attendant station (call next / finish),
  waiting-area monitor (now serving + next in line).

## To build (in order)

1. **Reception / take-a-ticket view.** A simple screen where a person enters
   their name (or just taps a service) and receives their number
   (`takeTicket` already exists in `frontend/src/hooks/useQueue.ts`; no view
   uses it yet). Show the issued number large, like a printed ticket.
2. **Queue state endpoint + initial load.** `GET /api/v1/tickets?tenantId&queueId`
   (or a queue-state resource) so every view loads the current queue on open
   or refresh, then keeps updating from WebSocket events. Today a refresh
   empties the screens.
3. **Monitor polish.** Waiting-area view as a true monitor: current number
   huge, next numbers below, optional sound/flash on `ticket.called`.
4. **One-command demo.** Seed data + documented start sequence (or compose
   profile) that brings up API, worker, frontend and the three views so the
   demo can be recorded/screenshared without manual steps. Verify the Docker
   path end to end as part of this.
5. **Record the proof.** Short screen recording/GIF in the README:
   take ticket at reception → attendant calls next → monitor updates →
   finish. Only claim in CV/portfolio what the recording shows.

## Out of scope for the demo

Authentication, multi-branch management, priorities/estimated wait times and
production hardening (conditional updates, unique number constraint) — noted
as limitations in the README, to be picked up only if the demo earns it.
