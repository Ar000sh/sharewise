/**
 * Account: users and the identity of the caller (generic subdomain). Layout: api, domain,
 * application, persistence, web.
 */
@org.springframework.modulith.ApplicationModule(allowedDependencies = { "shared", "messaging" })
package de.hsh.favs.sharewise.account;
