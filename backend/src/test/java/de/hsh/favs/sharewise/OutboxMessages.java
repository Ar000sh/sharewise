package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * What the modulith sends to the services, read from its outbox: the row is written in
 * the transaction of the change, so there is nothing to wait for.
 */
public class OutboxMessages {

	private final JdbcTemplate jdbc;

	private final JsonMapper json;

	public OutboxMessages(JdbcTemplate jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/** The bodies of one type about one group, in the order they were written. */
	public List<JsonNode> of(String type, UUID group) {
		return jdbc.queryForList(
				"SELECT payload::text FROM outbox WHERE type = ? AND version = 1 AND payload->>'groupId' = ? ORDER BY position",
				String.class, type, group.toString())
			.stream()
			.map(json::readTree)
			.toList();
	}

	/** The one body of a type about a group, which must have exactly these fields. */
	public JsonNode only(String type, UUID group, String... fields) {
		List<JsonNode> bodies = of(type, group);
		assertThat(bodies).as(type).hasSize(1);
		assertThat(bodies.get(0).propertyNames()).as(type).containsExactlyInAnyOrder(fields);
		return bodies.get(0);
	}

}
