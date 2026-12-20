package de.hsh.favs.sharewise.messaging;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * A real PostgreSQL and a real RabbitMQ for the tests, the versions the stack runs.
 * Shared by every test class through Spring's context cache.
 */
@TestConfiguration(proxyBeanMethods = false)
class Containers {

	@Bean
	@ServiceConnection
	PostgreSQLContainer postgres() {
		return new PostgreSQLContainer(DockerImageName.parse("postgres:17"));
	}

	@Bean
	@ServiceConnection
	RabbitMQContainer rabbit() {
		return new RabbitMQContainer(DockerImageName.parse("rabbitmq:4.1-management"));
	}

}
