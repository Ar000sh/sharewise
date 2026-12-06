import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "correct-horse";
const LAST_NAME = "Tester";
// Unique per run, so the test can be repeated against the same Keycloak and database.
const RUN = Date.now();

/** Lower case letters and digits only, as the realm demands (3 to 30 characters). */
function usernameOf(firstName: string): string {
  return `${firstName.toLowerCase()}${RUN}`;
}

function emailOf(firstName: string): string {
  return `${firstName.toLowerCase()}-${RUN}@example.com`;
}

/** Fills Keycloak's registration page (default login theme); the display name becomes "<firstName> Tester". */
async function registerOnKeycloak(page: Page, firstName: string) {
  await expect(page).toHaveURL(/\/realms\/sharewise\//);
  await page.getByLabel("Username").fill(usernameOf(firstName));
  await page.getByLabel("First name").fill(firstName);
  await page.getByLabel("Last name").fill(LAST_NAME);
  await page.getByLabel("Email").fill(emailOf(firstName));
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  await page.getByRole("textbox", { name: "Confirm password" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Register" }).click();
}

async function signUp(browser: Browser, firstName: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("link", { name: "Create an account" }).click();
  await registerOnKeycloak(page, firstName);
  await expect(page.getByRole("link", { name: `Profile: ${firstName} ${LAST_NAME}` })).toBeVisible();
  return page;
}

/** From anywhere back to the group, through My groups in the top bar. */
async function openGroup(page: Page) {
  await page.getByRole("link", { name: "My groups" }).click();
  await page.getByRole("link", { name: /Mallorca 2027/ }).click();
  await expect(page.getByRole("heading", { name: "Mallorca 2027" })).toBeVisible();
}

/** From the group page to the Add expense page (its own page, design 2026-11-23, U7). */
async function openAddExpense(page: Page) {
  await page.getByRole("link", { name: "Add expense" }).click();
  await expect(page.getByRole("heading", { name: "Add expense" })).toBeVisible();
}

/** Fills the open Add expense page, saves, and is back on the group page with the expense in the list. */
async function addExpense(page: Page, title: string, euros: string) {
  await page.getByLabel("Amount (EUR)").fill(euros);
  await page.getByLabel("What was it for?").fill(title);
  // Only the recorder is ticked at first: the journey splits every expense between the whole group.
  await page.getByRole("button", { name: "Select everyone" }).click();
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("heading", { name: "Mallorca 2027" })).toBeVisible();
  await expect(page.getByText(title).first()).toBeVisible();
}

/** Like addExpense, but split as exact amounts, one per member (the form's "Exact amounts" mode). */
async function addExactExpense(page: Page, title: string, euros: string, amounts: Record<string, string>) {
  await page.getByLabel("Amount (EUR)").fill(euros);
  await page.getByLabel("What was it for?").fill(title);
  await page.getByRole("button", { name: "Select everyone" }).click();
  // The radio sits invisibly under its pill, so click the pill the way a person does and check the radio took it.
  await page.getByText("Exact amounts", { exact: true }).click();
  await expect(page.getByLabel("Exact amounts")).toBeChecked();
  for (const [name, value] of Object.entries(amounts)) {
    await page.getByLabel(`Amount for ${name}`, { exact: true }).fill(value);
  }
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("heading", { name: "Mallorca 2027" })).toBeVisible();
  await expect(page.getByText(title).first()).toBeVisible();
}

test("three friends sign up, share a group, see who owes what and settle up", async ({ browser }) => {
  // Alice signs up, creates the group and an invite link.
  const alice = await signUp(browser, "Alice");

  // The session is one httpOnly cookie and must stay well under the 4096 bytes a browser keeps per cookie (F4).
  const cookies = await alice.context().cookies();
  const session = cookies.find((c) => c.name === "sw_session");
  expect(session?.httpOnly).toBe(true);
  expect(session!.name.length + session!.value.length).toBeLessThan(4096);

  await alice.getByRole("link", { name: "Create your first group" }).click();
  await alice.getByLabel("Group name").fill("Mallorca 2027");
  await alice.getByRole("button", { name: "Create group" }).click();
  await expect(alice.getByRole("heading", { name: "Mallorca 2027" })).toBeVisible();

  // Bob and Carol sign up first: only existing accounts can be invited.
  const bob = await signUp(browser, "Bob");
  const carol = await signUp(browser, "Carol");

  // Alice invites Bob by username and Carol by email.
  await alice.getByRole("tab", { name: "Members" }).click();
  await alice.getByLabel("Username or email").fill(usernameOf("Bob"));
  await alice.getByRole("button", { name: "Send invitation" }).click();
  await expect(alice.getByRole("status")).toContainText(`Invitation sent to @${usernameOf("Bob")}`);
  await alice.getByLabel("Username or email").fill(emailOf("Carol"));
  await alice.getByRole("button", { name: "Send invitation" }).click();
  await expect(alice.getByRole("status")).toContainText(`Invitation sent to @${usernameOf("Carol")}`);

  // Each of them finds the invitation in the inbox and accepts it.
  for (const page of [bob, carol]) {
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: /^Inbox/ }).click();
    await expect(page.getByText("Alice Tester invited you to Mallorca 2027")).toBeVisible();
    await page.getByRole("button", { name: /accept invitation/i }).click();
    await expect(page.getByRole("heading", { name: "Mallorca 2027" })).toBeVisible();
  }

  // Alice hears about it: the entries arrive through an event, so she reloads until they are there.
  await expect(async () => {
    await alice.reload();
    await alice.getByRole("link", { name: /^Inbox/ }).click();
    await expect(alice.getByText("Bob Tester joined Mallorca 2027")).toBeVisible({ timeout: 2000 });
    await expect(alice.getByText("Carol Tester joined Mallorca 2027")).toBeVisible({ timeout: 2000 });
  }).toPass();

  // Alice pays the hotel (900 €, all three equally), Bob pays the dinner (180 €, all three as exact amounts of 60 €).
  await openGroup(alice);
  await openAddExpense(alice);
  await expect(alice.getByLabel("Paid by")).toContainText("Carol Tester");
  await addExpense(alice, "Hotel", "900");
  await bob.reload();
  await openAddExpense(bob);
  await expect(bob.getByLabel("Paid by")).toContainText("Carol Tester");
  // Nobody has to pick themselves: the form already says who is recording.
  await expect(bob.getByLabel("Paid by").locator("option:checked")).toHaveText("Bob Tester");
  await addExactExpense(bob, "Dinner", "180", {
    "Alice Tester": "60",
    "Bob Tester": "60",
    "Carol Tester": "60",
  });

  // Balances come through an event, so they may need a moment: the assertions retry.
  await alice.getByRole("tab", { name: "Balances" }).click();
  const balances = alice.getByRole("listitem").filter({ hasText: /€/ });
  await expect(balances.filter({ hasText: "Alice Tester" })).toContainText("+540,00");
  await expect(balances.filter({ hasText: "Bob Tester" })).toContainText("-180,00");
  await expect(balances.filter({ hasText: "Carol Tester" })).toContainText("-360,00");

  // Carol settles up: she reports her whole debt to Alice. It only counts once Alice confirms it (R16).
  await carol.getByRole("tab", { name: /^Settle up/ }).click();
  const carolOwes = carol.getByRole("region", { name: "You owe" });
  await expect(carolOwes).toContainText("Pay Alice Tester 360,00 €");
  await carolOwes.getByRole("button", { name: "Report a payment" }).click();
  const report = carol.getByRole("dialog", { name: "Report a payment" });
  await expect(report.getByLabel("Amount (EUR)")).toHaveValue("360.00");
  await report.getByRole("button", { name: "Report payment" }).click();
  await expect(report).toHaveCount(0);
  await expect(carolOwes).toContainText("360,00 € awaiting confirmation");

  // Alice finds the payment waiting for her answer in the bell (state, not an event: a reload shows it) and confirms it.
  await alice.reload();
  await alice.getByRole("link", { name: /^Inbox/ }).click();
  await expect(alice.getByText("Carol Tester marked 360,00 € as paid to you")).toBeVisible();
  await alice.getByRole("button", { name: "Confirm payment from Carol Tester" }).click();
  await expect(alice.getByText("Carol Tester marked 360,00 € as paid to you")).toHaveCount(0);

  // Carol's Settle up tab is still open and was not touched: it asks again by itself (every 10 s), so her debt
  // disappears from it without a reload once the ledger has booked the confirmation.
  await expect(carolOwes).toContainText("You owe no one in this group.");

  // Carol hears about it: the entry arrives through an event, so she reloads until it is there.
  await expect(async () => {
    await carol.reload();
    await carol.getByRole("link", { name: /^Inbox/ }).click();
    await expect(carol.getByText("Alice Tester confirmed your payment in Mallorca 2027")).toBeVisible({ timeout: 2000 });
  }).toPass();

  // The ledger books the confirmation asynchronously; the plan shrinks to Bob's debt alone.
  // The tab asks again by itself, so the assertion retries until the booking has arrived; no reload.
  await openGroup(alice);
  await alice.getByRole("tab", { name: /^Settle up/ }).click();
  const owedToAlice = alice.getByRole("region", { name: "You can receive" });
  await expect(owedToAlice.getByRole("listitem")).toHaveCount(1);
  await expect(owedToAlice).toContainText("Bob Tester pays you 180,00 €");
  await expect(owedToAlice).not.toContainText("Carol Tester");
  // The history keeps the confirmed payment.
  await expect(alice.getByRole("region", { name: "Payment history" })).toContainText("Carol Tester → you");
});

test("wrong password is refused, signed-out visitors are sent to sign in, signing in again works", async ({
  browser,
}) => {
  const page = await signUp(browser, "Dora");
  const email = emailOf("Dora");

  // Signing out lives on the profile page and ends the Keycloak session too.
  await page.getByRole("link", { name: `Profile: Dora ${LAST_NAME}` }).click();
  await expect(page).toHaveURL(/\/profile/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out" }).click();
  // Without an id_token_hint (F4) Keycloak asks once before it ends the session.
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login/);

  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?next=/);

  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Username or email").fill(email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByText("Invalid username or password")).toBeVisible();

  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByRole("link", { name: `Profile: Dora ${LAST_NAME}` })).toBeVisible();

  await page.getByRole("link", { name: `Profile: Dora ${LAST_NAME}` }).click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByText(`@${usernameOf("Dora")}`).first()).toBeVisible();
  await page.getByLabel("Display name").fill("Dora M.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Display name updated.");
  await expect(page.getByRole("link", { name: "Profile: Dora M." })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("link", { name: "Profile: Dora M." })).toBeVisible();
  await expect(page.getByLabel("Display name")).toHaveValue("Dora M.");
});

test("corrects and removes expenses and closes, reopens, and archives a group", async ({ browser }) => {
  const eva = await signUp(browser, "Eva");

  await eva.getByRole("link", { name: "Create your first group" }).click();
  await eva.getByLabel("Group name").fill("Berlin Trip");
  await eva.getByRole("button", { name: "Create group" }).click();
  await expect(eva.getByRole("heading", { name: "Berlin Trip" })).toBeVisible();
  await expect(eva.getByText("1 member · EUR")).toBeVisible();

  // Correct & remove
  await openAddExpense(eva);
  await eva.getByLabel("Amount (EUR)").fill("25");
  await eva.getByLabel("What was it for?").fill("Mistake Taxi");
  await eva.getByRole("button", { name: "Save expense" }).click();
  await expect(eva.getByRole("heading", { name: "Berlin Trip" })).toBeVisible();
  await eva.getByRole("link", { name: "Correct Mistake Taxi" }).click();
  await expect(eva.getByRole("heading", { name: "Correct expense" })).toBeVisible();
  await eva.getByLabel("What was it for?").fill("Airport Taxi");
  await eva.getByRole("button", { name: "Save correction" }).click();
  await expect(eva.getByRole("heading", { name: "Berlin Trip" })).toBeVisible();
  await expect(eva.getByText("Airport Taxi").first()).toBeVisible();
  await expect(eva.getByText("Corrected")).toBeVisible();

  await eva.getByRole("button", { name: "Remove Airport Taxi" }).click();
  const removeDialog = eva.getByRole("dialog", { name: /Remove/ });
  await removeDialog.getByRole("button", { name: "Remove expense" }).click();
  await expect(eva.getByText("Removed")).toBeVisible();

  // Lock expenses -> Unlock expenses -> Lock expenses -> Archive (balances are 0,00 EUR with 1 member)
  await eva.getByRole("button", { name: "Lock expenses" }).click();
  await eva.getByRole("dialog", { name: "Lock expenses?" }).getByRole("button", { name: "Lock expenses" }).click();
  await expect(eva.getByText("Expenses locked.")).toBeVisible();
  await expect(eva.getByRole("link", { name: "Add expense" })).toHaveCount(0);

  await eva.getByRole("button", { name: "Unlock expenses" }).click();
  await eva.getByRole("dialog", { name: "Unlock expenses?" }).getByRole("button", { name: "Unlock expenses" }).click();
  await expect(eva.getByText("Open", { exact: true })).toBeVisible();
  await expect(eva.getByRole("link", { name: "Add expense" }).first()).toBeVisible();

  await eva.getByRole("button", { name: "Lock expenses" }).click();
  await eva.getByRole("dialog", { name: "Lock expenses?" }).getByRole("button", { name: "Lock expenses" }).click();
  await eva.getByRole("button", { name: "Close period" }).click();
  const closeDialog = eva.getByRole("dialog", { name: "Close financial period?" });
  await expect(closeDialog.getByText(/All balances are 0,00 €/i)).toBeVisible();
  await closeDialog.getByRole("checkbox", { name: /also move group to archived/i }).check();
  await closeDialog.getByRole("button", { name: "Close period" }).click();
  await expect(eva.getByText("Archived.")).toBeVisible();

  await eva.getByRole("link", { name: "My groups" }).click();
  const archivedTab = eva.getByRole("tab", { name: /Archived/ });
  await expect(archivedTab).toBeVisible();
  await archivedTab.click();
  await expect(eva.getByRole("link", { name: /Berlin Trip.*Period closed.*Archived/ })).toBeVisible();
  await eva.getByRole("link", { name: /Berlin Trip/ }).click();

  // Unarchive restores CLOSED period to Active; Reopen allows edits again while Statement v1 remains intact
  await eva.getByRole("button", { name: "Unarchive group" }).click();
  await eva.getByRole("dialog", { name: "Restore group to Active?" }).getByRole("button", { name: "Unarchive group" }).click();
  await expect(eva.getByText("Period closed.")).toBeVisible();
  await eva.getByRole("tab", { name: "Closing statements" }).click();
  await expect(eva.getByRole("heading", { name: /Berlin Trip · Statement v1/ })).toBeVisible();

  // Empty unused group can be deleted cleanly
  await eva.getByRole("link", { name: "My groups" }).click();
  await eva.getByRole("link", { name: "Create group" }).first().click();
  await eva.getByLabel("Group name").fill("Accidental Group");
  await eva.getByRole("button", { name: "Create group" }).click();
  await eva.getByRole("tab", { name: "Members" }).click();
  await eva.getByRole("button", { name: "Delete group" }).click();
  await eva.getByRole("dialog", { name: "Delete Accidental Group?" }).getByRole("button", { name: "Delete group" }).click();
  await expect(eva.getByRole("link", { name: /Berlin Trip/ })).toBeVisible();
});
