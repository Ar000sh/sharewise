package de.hsh.favs.sharewise.template;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Test only: the repository of {@link TestNote}. */
interface TestNotes extends JpaRepository<TestNote, UUID> {

}
