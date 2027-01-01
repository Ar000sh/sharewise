package de.hsh.favs.sharewise.group;

import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.Binding.DestinationType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Commands addressed to {@code group} reach the modulith while the group module is still
 * in it (design 2026-12-27-move-settlement, D3): the modulith's command queue is bound to
 * the routing key {@code group} as well as to its own. Senders name the owner, never
 * where it runs today. Deleted with the module when group moves into its service.
 * Deleting the bean does not remove the binding in RabbitMQ: group's move deletes the
 * modulith's queues ({@code reset.sh}), otherwise each command would reach both.
 */
@Configuration
class GroupCommandsConfig {

	@Bean
	Binding groupCommandsToTheModulith() {
		return new Binding("modulith.commands", DestinationType.QUEUE, "sharewise.commands", "group", null);
	}

}
