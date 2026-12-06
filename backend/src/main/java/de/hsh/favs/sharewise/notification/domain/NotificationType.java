package de.hsh.favs.sharewise.notification.domain;

/**
 * What an inbox entry is about. Each type is one event of another context; a received
 * invitation and a payment waiting for the recipient's answer are not entries, they are
 * state asked from the group and the settlement context (I1).
 */
public enum NotificationType {

	/** Somebody joined through the recipient's invitation. */
	MEMBER_JOINED,

	/** Somebody turned the recipient's invitation down. */
	INVITATION_DECLINED,

	/** The creditor confirmed that the recipient's payment arrived (R16, I2). */
	PAYMENT_CONFIRMED,

	/** The creditor said the recipient's payment did not arrive (R16, I2). */
	PAYMENT_REJECTED,

	/** The creditor forgave part of the recipient's debt (R17, I2). */
	DEBT_WAIVED,

	/**
	 * Somebody else recorded an expense in which the recipient owes a share or which the
	 * recipient paid (J4).
	 */
	EXPENSE_RECORDED,

	/**
	 * Somebody else corrected an expense the recipient is or was involved in (R7).
	 */
	EXPENSE_CORRECTED,

	/** Somebody else removed an expense the recipient was involved in (J6). */
	EXPENSE_REMOVED,

	/** An admin made the recipient an admin. */
	MEMBER_PROMOTED,

	/** An admin removed the recipient from the group (J11, design 2026-11-28 M7). */
	MEMBER_REMOVED,

	/** An admin locked the recipient's group expenses for settlement (J12). */
	GROUP_LOCKED,

	/** An admin unlocked expenses back to OPEN. */
	GROUP_UNLOCKED,

	/** An admin closed the recipient's group period at zero balances. */
	GROUP_CLOSED,

	/** An admin reopened a closed group period back to OPEN. */
	GROUP_REOPENED,

	/**
	 * The recipient's group was moved to the Archived shelf, or archived automatically in
	 * legacy records.
	 */
	GROUP_ARCHIVED,

	/** An admin restored an archived group back to Active. */
	GROUP_UNARCHIVED,

	/** An admin deleted an empty/unused group. */
	GROUP_DELETED

}
