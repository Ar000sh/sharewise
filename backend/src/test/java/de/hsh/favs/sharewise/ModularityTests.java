package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ModularityTests {

	/**
	 * The five contexts, the shared types and the messaging library: the library's
	 * package ({@code de.hsh.favs.sharewise.messaging}, from {@code messaging/} through
	 * JitPack) lies under the root package, so Spring Modulith sees it as a module of its
	 * own, which is what it is: infrastructure every module may use, like {@code shared}.
	 */
	@Test
	void detectsTheFiveContextsTheSharedTypesAndTheMessagingLibrary() {
		List<String> names = ApplicationModules.of(SharewiseApplication.class)
			.stream()
			.map(m -> m.getIdentifier().toString())
			.toList();

		assertThat(names).containsExactlyInAnyOrder("account", "group", "expense", "settlement", "notification",
				"shared", "messaging");
	}

	@Test
	void verifiesModuleStructure() {
		ApplicationModules.of(SharewiseApplication.class).verify();
	}

}
