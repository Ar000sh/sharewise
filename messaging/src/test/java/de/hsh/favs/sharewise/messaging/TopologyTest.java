package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

@SpringBootTest
@Import(Containers.class)
class TopologyTest {

	@Autowired
	AmqpAdmin admin;

	@Test
	void theServiceQueuesExistWithTheirDeadLetterQueues() {
		assertThat(admin.getQueueInfo("test.events")).isNotNull();
		assertThat(admin.getQueueInfo("test.commands")).isNotNull();
		assertThat(admin.getQueueInfo("test.events.dlq")).isNotNull();
		assertThat(admin.getQueueInfo("test.commands.dlq")).isNotNull();
	}

}
