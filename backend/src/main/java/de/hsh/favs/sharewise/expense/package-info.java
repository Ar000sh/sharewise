/**
 * Expense: recording and splitting expenses (core subdomain). Layout: api, domain,
 * application, persistence, web.
 */
@org.springframework.modulith.ApplicationModule(allowedDependencies = { "group::api", "shared", "messaging" })
package de.hsh.favs.sharewise.expense;
