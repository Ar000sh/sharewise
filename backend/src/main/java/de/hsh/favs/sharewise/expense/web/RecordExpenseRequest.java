package de.hsh.favs.sharewise.expense.web;

import de.hsh.favs.sharewise.expense.domain.SplitStrategy;
import de.hsh.favs.sharewise.shared.web.AmountTextDeserializer;
import de.hsh.favs.sharewise.shared.web.StrictTextDeserializer;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.annotation.JsonDeserialize;

/**
 * Body of {@code POST /groups/{groupId}/expenses} and {@code PUT
 * /groups/{groupId}/expenses/{expenseId}}. {@code totalAmount} is a decimal string such
 * as {@code "900.00"}. Length and amount rules are enforced by the value objects. Each
 * participant carries the {@code value} typed for them: an amount (EXACT), a percentage
 * (PERCENTAGE) or nothing (EQUAL); the controller checks its shape.
 */
record RecordExpenseRequest(@NotBlank String title,
		@NotBlank @JsonDeserialize(using = AmountTextDeserializer.class) String totalAmount, @NotNull LocalDate date,
		@NotNull UUID paidBy, @NotNull @Size(min = 1) List<@NotNull @Valid Participant> participants,
		@NotNull SplitStrategy splitStrategy) {

	record Participant(@NotNull UUID participantId,
			@JsonDeserialize(using = StrictTextDeserializer.class) String value) {

	}

}
