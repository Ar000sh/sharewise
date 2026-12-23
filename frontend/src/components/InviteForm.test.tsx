import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { InviteForm } from "@/components/InviteForm";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const apiMock = vi.mocked(api);
afterEach(() => vi.resetAllMocks());

const bob = { userId: "u2", displayName: "Bob Tester", username: "bob" };
const invitation = {
  invitationId: "i1",
  inviteeId: "u2",
  expiresAt: "2027-06-08T10:00:00Z",
};

describe("InviteForm", () => {
  it("looksUpTheIdentifierTrimmedAndSendsTheUserId", async () => {
    apiMock.mockImplementation(async (path) => {
      if (path === "/users/lookup?q=bob") return bob;
      if (path === "/groups/g1/invitations") return invitation;
      throw new Error(`unexpected call ${path}`);
    });

    render(<InviteForm groupId="g1" />);
    const field = screen.getByLabelText("Username or email");
    await userEvent.type(field, "  bob  ");
    await userEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Invitation sent to @bob");
    expect(apiMock).toHaveBeenCalledWith("/users/lookup?q=bob");
    expect(apiMock).toHaveBeenCalledWith("/groups/g1/invitations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "u2", role: "MEMBER" }),
    });
    expect(field).toHaveValue("");
  });

  it("sendsRoleAdminWhenTheAdminChoosesIt", async () => {
    apiMock.mockImplementation(async (path) => {
      if (path === "/users/lookup?q=bob") return bob;
      if (path === "/groups/g1/invitations") return invitation;
      throw new Error(`unexpected call ${path}`);
    });

    render(<InviteForm groupId="g1" />);
    await userEvent.type(screen.getByLabelText("Username or email"), "bob");
    await userEvent.selectOptions(screen.getByLabelText("Joins as"), "ADMIN");
    await userEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    await screen.findByRole("status");
    expect(apiMock).toHaveBeenCalledWith("/groups/g1/invitations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "u2", role: "ADMIN" }),
    });
  });

  it("showsTheMessageWhenTheLookupFindsNobodyAndSendsNoInvitation", async () => {
    // the wording of every code is tested once, in errors.test.ts; this proves the form shows it
    apiMock.mockRejectedValue(new ApiError(404, "ACCOUNT_NOT_FOUND"));

    render(<InviteForm groupId="g1" />);
    await userEvent.type(screen.getByLabelText("Username or email"), "someone");
    await userEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/no account found/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock).toHaveBeenCalledWith("/users/lookup?q=someone");
  });

  it("disablesTheButtonWhileSending", async () => {
    let finish: (value: typeof bob) => void = () => {};
    apiMock.mockImplementation(async (path) => {
      if (path === "/users/lookup?q=bob") return new Promise((resolve) => (finish = resolve));
      if (path === "/groups/g1/invitations") return invitation;
      throw new Error(`unexpected call ${path}`);
    });

    render(<InviteForm groupId="g1" />);
    await userEvent.type(screen.getByLabelText("Username or email"), "bob");
    await userEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    expect(screen.getByRole("button", { name: "Send invitation" })).toBeDisabled();
    finish(bob);
    expect(await screen.findByRole("status")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send invitation" })).toBeEnabled();
  });

  it("doesNotSendABlankIdentifier", async () => {
    render(<InviteForm groupId="g1" />);
    await userEvent.type(screen.getByLabelText("Username or email"), "   ");
    await userEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    expect(apiMock).not.toHaveBeenCalled();
  });
});
