import { request, FullConfig } from "@playwright/test";

// Smoke check: an unreachable BASE_URL fails the whole run at once
// instead of every test failing on its own.
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL;
  const apiRequest = await request.newContext({
    baseURL,
    failOnStatusCode: true,
  });
  try {
    const response = await apiRequest.get("api/courses", {
      params: { page: 1, limit: 5 },
    });
    console.log(`Global setup OK: ${response.status()} ${response.url()}`);
  } finally {
    await apiRequest.dispose();
  }
}
