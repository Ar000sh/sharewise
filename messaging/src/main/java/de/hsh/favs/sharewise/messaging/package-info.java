/**
 * The one way a ShareWise service sends and receives messages over RabbitMQ: the outbox
 * (data and message saved in one transaction), the relay (sends the outbox), the receiver
 * (claims each message id once, then runs its handler) with retry and dead letter, and
 * the topology every service shares. Design:
 * {@code docs/specs/2026-12-20-microservices-tooling/design.md}.
 */
package de.hsh.favs.sharewise.messaging;
