package de.hsh.favs.sharewise.settlement.web;

import java.util.UUID;

/**
 * One edge of the settlement plan ({@code SettlementPlanEdge} in the contract).
 * {@code amount}, {@code pendingAmount} and {@code payableAmount} are decimal strings
 * with two decimals.
 */
record SettlementPlanEntryResponse(UUID fromDebtor, UUID toCreditor, String amount, String pendingAmount,
		String payableAmount) {

}
