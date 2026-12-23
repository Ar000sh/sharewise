/**
 * Settlement: balances and later settlement payments (core subdomain). Layout: api,
 * domain, application, persistence, web.
 */
@org.springframework.modulith.ApplicationModule(
		allowedDependencies = { "group::api", "expense::api", "shared", "messaging" })
package de.hsh.favs.sharewise.settlement;
