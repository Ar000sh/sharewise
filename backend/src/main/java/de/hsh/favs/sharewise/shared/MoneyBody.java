package de.hsh.favs.sharewise.shared;

/**
 * An amount in a message to another service: {@code {"amount": "40.00", "currency":
 * "EUR"}}. The amount is a string, so no receiver reads it as a floating point number
 * (messages.md).
 */
public record MoneyBody(String amount, String currency) {

	public static MoneyBody of(Money money) {
		return new MoneyBody(money.amount().toPlainString(), money.currency().getCurrencyCode());
	}

}
