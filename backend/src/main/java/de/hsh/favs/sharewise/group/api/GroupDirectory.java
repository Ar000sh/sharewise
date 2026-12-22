package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import java.util.Map;
import java.util.Set;

/**
 * Read access to what other contexts need to show about a group. Works without a
 * transaction.
 */
public interface GroupDirectory {

	/**
	 * The name of each of the given groups. Ids that belong to no group are left out; an
	 * empty set gives an empty map.
	 */
	Map<GroupId, String> findNames(Set<GroupId> groupIds);

	/**
	 * The name of a group that must exist, for the messages to the services.
	 * @throws IllegalStateException when there is no such group
	 */
	default String requireName(GroupId groupId) {
		String name = findNames(Set.of(groupId)).get(groupId);
		if (name == null) {
			throw new IllegalStateException("Group " + groupId.value() + " has no name");
		}
		return name;
	}

}
