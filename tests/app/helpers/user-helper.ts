import { test } from "@playwright/test";
import type { UserController } from "../controllers/user-controller";
import { buildTokenRequestData, buildUserData } from "../test-data/user-data";
import type { CreatedUser, RegisterUserData } from "../types/user";

// Registers a new user with random data.
export async function registerNewUser(
  users: UserController,
): Promise<CreatedUser> {
  const user = buildUserData();
  const response = await test.step("precondition: register a new user", () =>
    users.registerUser(user));
  const { id } = await response.json();
  return { ...user, id };
}

// Requests an access token for this user. It is not cached (unlike the admin
// token in AuthHelper), because every test works with its own new user.
export async function getUserToken(
  users: UserController,
  user: Pick<RegisterUserData, "email" | "password">,
): Promise<string> {
  const response = await test.step("precondition: get user access token", () =>
    users.getToken(buildTokenRequestData(user)));
  const { access_token } = await response.json();
  return access_token;
}
