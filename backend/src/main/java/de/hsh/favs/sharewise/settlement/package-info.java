/**
 * Settlement's shell: the module moved into the service {@code sharewise-settlement}
 * (27.12). What is left hands the service's transitional balance message to the group
 * (design 2026-12-27-move-settlement, D1; conventions 01, section 5). Its migrations stay
 * in {@code db/migration/settlement} until the modulith is gone.
 */
@org.springframework.modulith.ApplicationModule(allowedDependencies = { "shared", "messaging" })
package de.hsh.favs.sharewise.settlement;
