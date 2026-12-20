package de.hsh.favs.sharewise.template;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** Test only: the data a service saves with JPA next to its outbox row. */
@Entity
@Table(name = "test_notes")
class TestNote {

	@Id
	private UUID id;

	private String text;

	protected TestNote() {
	}

	TestNote(UUID id, String text) {
		this.id = id;
		this.text = text;
	}

}
