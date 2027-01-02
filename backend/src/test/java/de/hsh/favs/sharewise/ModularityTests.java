package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ModularityTests {

	/**
	 * Every context moved into its own service; the shared types and the messaging
	 * library are left. The library's package ({@code de.hsh.favs.sharewise.messaging},
	 * from {@code messaging/} through JitPack) lies under the root package, so Spring
	 * Modulith sees it as a module of its own, which is what it is: infrastructure every
	 * module may use, like {@code shared}.
	 */
	@Test
	void onlyTheSharedTypesAndTheMessagingLibraryAreLeft() {
		List<String> names = ApplicationModules.of(SharewiseApplication.class)
			.stream()
			.map(m -> m.getIdentifier().toString())
			.toList();

		assertThat(names).containsExactlyInAnyOrder("shared", "messaging");
	}

	@Test
	void verifiesModuleStructure() {
		ApplicationModules.of(SharewiseApplication.class).verify();
	}

}
