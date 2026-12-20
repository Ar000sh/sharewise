package de.hsh.favs.sharewise.template;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import org.junit.jupiter.api.Test;

/**
 * The rules of the modulith's {@code ConventionTests} that hold inside one service
 * (docs/conventions/01 of the sharewise repository): the layers point inwards, the domain
 * is plain Java, classes sit in the layer their suffix names, and the words we do not use
 * stay out. A service is one module, so {@link #BASE} is the module's root.
 */
class LayerRulesTest {

	private static final String BASE = LayerRulesTest.class.getPackageName();

	private static final JavaClasses MAIN = new ClassFileImporter()
		.withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
		.importPackages(BASE);

	@Test
	void theDomainIsPlainJava() {
		noClasses().that()
			.resideInAPackage(BASE + ".domain..")
			.should()
			.dependOnClassesThat()
			.resideInAnyPackage("org.springframework..", "jakarta.servlet..", BASE + ".application..",
					BASE + ".persistence..", BASE + ".web..")
			.because("the domain is plain Java plus JPA annotations")
			.allowEmptyShould(true)
			.check(MAIN);
	}

	@Test
	void theLayersPointInwards() {
		noClasses().that()
			.resideInAnyPackage(BASE + ".application..", BASE + ".persistence..")
			.should()
			.dependOnClassesThat()
			.resideInAPackage(BASE + ".web..")
			.allowEmptyShould(true)
			.check(MAIN);
		noClasses().that()
			.resideInAPackage(BASE + ".persistence..")
			.should()
			.dependOnClassesThat()
			.resideInAPackage(BASE + ".application..")
			.allowEmptyShould(true)
			.check(MAIN);
	}

	@Test
	void theApiIsAPureContract() {
		classes().that()
			.resideInAPackage(BASE + ".api")
			.should(beInterfaceRecordOrEnum())
			.allowEmptyShould(true)
			.check(MAIN);
	}

	@Test
	void classesSitInTheLayerTheirSuffixNames() {
		suffixIn("Controller", ".web");
		suffixIn("Repository", ".persistence");
		suffixIn("Service", ".application");
		suffixIn("Listener", ".application");
		suffixIn("Handler", ".application");
		classes().that()
			.haveSimpleNameEndingWith("Request")
			.or()
			.haveSimpleNameEndingWith("Response")
			.should()
			.resideInAPackage(BASE + ".web..")
			.allowEmptyShould(true)
			.check(MAIN);
	}

	@Test
	void theWordsWeDoNotUseStayOut() {
		noClasses().should()
			.haveSimpleNameEndingWith("Dto")
			.orShould()
			.haveSimpleNameEndingWith("Manager")
			.orShould()
			.haveSimpleNameEndingWith("Util")
			.orShould()
			.haveSimpleNameEndingWith("Helper")
			.orShould()
			.haveSimpleName("MemberId")
			.allowEmptyShould(true)
			.check(MAIN);
	}

	private static void suffixIn(String suffix, String layer) {
		classes().that()
			.haveSimpleNameEndingWith(suffix)
			.should()
			.resideInAPackage(BASE + layer)
			.allowEmptyShould(true)
			.check(MAIN);
	}

	private static ArchCondition<JavaClass> beInterfaceRecordOrEnum() {
		return new ArchCondition<>("be an interface, a record or an enumeration") {
			@Override
			public void check(JavaClass item, ConditionEvents events) {
				if (item.isNestedClass() || item.getSimpleName().equals("package-info")) {
					return;
				}
				boolean ok = item.isInterface() || item.isRecord() || item.isEnum();
				events.add(new SimpleConditionEvent(item, ok, item.getName() + " is a plain class in api"));
			}
		};
	}

}
