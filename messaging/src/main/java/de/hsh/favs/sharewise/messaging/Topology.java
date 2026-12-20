package de.hsh.favs.sharewise.messaging;

import java.util.ArrayList;
import java.util.List;
import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Declarable;
import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.core.DirectExchange;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.core.TopicExchange;

/**
 * The exchanges and queues every service shares, declared from the service's settings
 * (design, section 3). Events go through the topic exchange {@code sharewise.events} into
 * {@code <service>.events}, bound to the types the service consumes; commands and replies
 * go through the direct exchange {@code sharewise.commands} into
 * {@code <service>.commands}. A message rejected by the receiver goes through
 * {@code sharewise.dead-letter} into {@code <queue>.dlq}, where it waits to be looked at.
 */
final class Topology {

	static final String DEAD_LETTER = "sharewise.dead-letter";

	private Topology() {
	}

	static String eventQueue(String service) {
		return service + ".events";
	}

	static String commandQueue(String service) {
		return service + ".commands";
	}

	static Declarables declarables(MessagingProperties properties) {
		String service = properties.service();
		TopicExchange events = new TopicExchange(Outbox.EVENTS);
		DirectExchange commands = new DirectExchange(Outbox.COMMANDS);
		DirectExchange deadLetter = new DirectExchange(DEAD_LETTER);
		Queue eventQueue = withDeadLetter(eventQueue(service));
		Queue commandQueue = withDeadLetter(commandQueue(service));

		List<Declarable> all = new ArrayList<>(List.of(events, commands, deadLetter, eventQueue, commandQueue));
		for (String type : properties.consumes()) {
			all.add(BindingBuilder.bind(eventQueue).to(events).with(type));
		}
		all.add(BindingBuilder.bind(commandQueue).to(commands).with(service));
		all.addAll(deadLetterQueue(eventQueue.getName(), deadLetter));
		all.addAll(deadLetterQueue(commandQueue.getName(), deadLetter));
		return new Declarables(all);
	}

	private static Queue withDeadLetter(String name) {
		return QueueBuilder.durable(name).deadLetterExchange(DEAD_LETTER).deadLetterRoutingKey(name).build();
	}

	private static List<Declarable> deadLetterQueue(String queue, DirectExchange deadLetter) {
		Queue dlq = QueueBuilder.durable(queue + ".dlq").build();
		Binding binding = BindingBuilder.bind(dlq).to(deadLetter).with(queue);
		return List.of(dlq, binding);
	}

}
