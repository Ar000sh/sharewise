package de.hsh.favs.sharewise.shared.web;

import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.deser.std.StdDeserializer;

/**
 * Reads a string only from a JSON string token (or null), refusing JSON numbers or
 * booleans that Jackson would otherwise coerce into text.
 */
public class StrictTextDeserializer extends StdDeserializer<String> {

	public StrictTextDeserializer() {
		super(String.class);
	}

	@Override
	public String deserialize(JsonParser parser, DeserializationContext context) {
		if (parser.currentToken() == JsonToken.VALUE_STRING) {
			return parser.getString();
		}
		return (String) context.handleUnexpectedToken(String.class, parser);
	}

}
