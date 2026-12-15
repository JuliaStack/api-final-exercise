import { test as base, expect, APIRequestContext } from "@playwright/test";
import { ApiClient } from "./app/api-client";
import { AuthHelper } from "./app/helpers/auth-helper";
import { getUserToken, registerNewUser } from "./app/helpers/user-helper";
import type {
  CourseWithChapters,
  CreatedCategory,
  CreatedChapter,
  CreatedCourse,
  CreateCourseData,
  PublishableCourse,
} from "./app/types/course";
import type { CreatedPost, CreatePostData } from "./app/types/post";
import type {
  CreatedPromoCode,
  CreatePromoCodeData,
} from "./app/types/promo-code";
import type { CreatedTag, CreateTagData } from "./app/types/tag";
import type { CreatedUser } from "./app/types/user";
import type { Caller } from "./app/types/caller";
import { expiredToken } from "./app/test-data/invalid-token-data";
import {
  buildCategoryData,
  buildChapterData,
  buildCourseData,
  buildUpdateCourseData,
  purchasableCoursePrice,
} from "./app/test-data/course-data";
import { buildPostData } from "./app/test-data/post-data";
import { buildPromoCodeData } from "./app/test-data/promo-code-data";
import { buildTagData } from "./app/test-data/tag-data";
import { adminCredentials } from "./app/test-data/user-data";

// Teardown: runs every deletion one by one, even when one of them fails,
// then fails the test if any deletion failed so leftovers are not hidden.
async function runAll(deletions: (() => Promise<unknown>)[]) {
  const errors: unknown[] = [];
  for (const remove of deletions) {
    try {
      await remove();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) {
    throw new AggregateError(
      errors,
      `teardown: ${errors.length} of ${deletions.length} deletions failed`,
    );
  }
}

type IdsToDelete = Record<
  "posts" | "videos" | "courses" | "tags" | "categories",
  string[]
>;

export type Fixtures = {
  // Request context that throws on any non-2xx/3xx response; `apiClient` runs on it.
  // baseURL and extraHTTPHeaders come from the current project's `use` config.
  api: APIRequestContext;
  // All controllers on `api`: throws on non-2xx. Use it for Arrange steps and happy paths.
  apiClient: ApiClient;
  // All controllers on the default `request`: never throws.
  // Use it for the request under test in negative scenarios.
  rawApiClient: ApiClient;
  registeredUser: CreatedUser;
  userToken: string;
  // Returns the Authorization token for a caller (undefined = no header).
  // A user is registered only for "regularUser", so the other cases stay cheap.
  tokenFor: (caller: Caller) => Promise<string | undefined>;
  adminToken: string;
  // Ids pushed here are deleted as admin in teardown, even if the test fails.
  // Learning paths cannot be deleted through the API; promo codes go away with their course.
  idsToDelete: IdsToDelete;
  // Creates a draft course as admin; every created course is deleted in teardown.
  createDraftCourse: (
    overrides?: Partial<CreateCourseData>,
  ) => Promise<CreatedCourse>;
  draftCourse: CreatedCourse;
  // A draft course with one published and one draft chapter.
  courseWithChapters: CourseWithChapters;
  // A draft course ready to be published: all content fields are filled in, the price is
  // known (`purchasableCoursePrice`) and one chapter is published.
  publishableCourse: PublishableCourse;
  // `publishableCourse` after publishing, ready to be bought. It is the same course,
  // so don't request both in one test.
  publishedCourse: PublishableCourse;
  // Creates a category as admin; every created category is deleted in teardown.
  createCategory: () => Promise<CreatedCategory>;
  createdCategory: CreatedCategory;
  // Creates a tag as admin; every created tag is deleted in teardown.
  createTag: (overrides?: Partial<CreateTagData>) => Promise<CreatedTag>;
  createdTag: CreatedTag;
  // Creates a post as admin; every created post is deleted in teardown.
  createPost: (overrides?: Partial<CreatePostData>) => Promise<CreatedPost>;
  // Creates a promo code as admin; it goes away with its course (cascade), so there is no teardown.
  createPromoCode: (
    courseId: string,
    overrides?: Partial<CreatePromoCodeData>,
  ) => Promise<CreatedPromoCode>;
};

export const test = base.extend<Fixtures>({
  api: async ({ playwright, baseURL }, use) => {
    const api = await playwright.request.newContext({
      baseURL,
      failOnStatusCode: true,
    });
    await use(api);
    await api.dispose();
  },

  apiClient: async ({ api }, use) => {
    await use(new ApiClient(api));
  },

  rawApiClient: async ({ request }, use) => {
    await use(new ApiClient(request));
  },

  registeredUser: async ({ apiClient }, use) => {
    await use(await registerNewUser(apiClient.users));
  },

  userToken: async ({ apiClient, registeredUser }, use) => {
    await use(await getUserToken(apiClient.users, registeredUser));
  },

  tokenFor: async ({ apiClient }, use) => {
    await use(async (caller) => {
      if (caller === "anonymous") return undefined;
      if (caller === "expiredToken") return expiredToken;

      const user = await registerNewUser(apiClient.users);
      return getUserToken(apiClient.users, user);
    });
  },

  // One admin token for all tests: AuthHelper caches it in a file and requests
  // a new one only when there is none for this baseURL or it has expired.
  adminToken: async ({ apiClient, baseURL }, use) => {
    const auth = new AuthHelper(apiClient.users, adminCredentials, baseURL);
    const adminToken = await base.step(
      "precondition: get admin access token",
      () => auth.getToken(),
    );
    await use(adminToken);
  },

  idsToDelete: async ({ apiClient, adminToken }, use) => {
    const ids: IdsToDelete = {
      posts: [],
      videos: [],
      courses: [],
      tags: [],
      categories: [],
    };
    await use(ids);

    const { posts, youtubeVideos, courses, tags, categories } = apiClient;
    await runAll([
      ...ids.posts.map((id) => () => posts.deletePost(id, adminToken)),
      ...ids.videos.map((id) => () => youtubeVideos.deleteVideo(id, adminToken)),
      ...ids.courses.map((id) => () => courses.deleteCourse(id, adminToken)),
      ...ids.tags.map((id) => () => tags.deleteTag(id, adminToken)),
      ...ids.categories.map(
        (id) => () => categories.deleteCategory(id, adminToken),
      ),
    ]);
  },

  createDraftCourse: async (
    { apiClient, adminToken, idsToDelete },
    use,
  ) => {
    await use(async (overrides) => {
      const data = buildCourseData(overrides);
      const response = await base.step(
        "precondition: admin creates a draft course",
        () => apiClient.courses.createCourse(adminToken, data),
      );
      const { id, slug } = await response.json();
      idsToDelete.courses.push(id);
      return { id, title: data.title, slug };
    });
  },

  draftCourse: async ({ createDraftCourse }, use) => {
    await use(await createDraftCourse());
  },

  courseWithChapters: async (
    { apiClient, adminToken, draftCourse },
    use,
  ) => {
    const addChapter = async (): Promise<CreatedChapter> => {
      const data = buildChapterData();
      const response = await base.step(
        "precondition: admin adds a chapter to the course",
        () => apiClient.courses.createChapter(draftCourse.id, adminToken, data),
      );
      const { id } = await response.json();
      return { id, title: data.title };
    };

    const publishedChapter = await addChapter();
    const draftChapter = await addChapter();
    await base.step("precondition: admin publishes the first chapter", () =>
      apiClient.courses.updateChapter(
        draftCourse.id,
        publishedChapter.id,
        adminToken,
        { isPublished: true },
      ),
    );

    await use({ course: draftCourse, publishedChapter, draftChapter });
  },

  publishableCourse: async (
    { apiClient, adminToken, courseWithChapters },
    use,
  ) => {
    const { course } = courseWithChapters;
    const response = await base.step(
      "precondition: admin fills in all content fields of the course",
      () =>
        apiClient.courses.updateCourse(
          course.id,
          adminToken,
          buildUpdateCourseData({ price: purchasableCoursePrice }),
        ),
    );
    const { id, title, slug, imageUrl } = await response.json();

    await use({ id, title, slug, imageUrl, price: purchasableCoursePrice });
  },

  publishedCourse: async (
    { apiClient, adminToken, publishableCourse },
    use,
  ) => {
    await base.step("precondition: admin publishes the course", () =>
      apiClient.courses.publishCourse(publishableCourse.id, adminToken),
    );

    await use(publishableCourse);
  },

  createCategory: async ({ apiClient, adminToken, idsToDelete }, use) => {
    await use(async () => {
      const response = await base.step(
        "precondition: admin creates a category",
        () =>
          apiClient.categories.createCategory(adminToken, buildCategoryData()),
      );
      const { id, slug } = await response.json();
      idsToDelete.categories.push(id);
      return { id, slug };
    });
  },

  createdCategory: async ({ createCategory }, use) => {
    await use(await createCategory());
  },

  createTag: async ({ apiClient, adminToken, idsToDelete }, use) => {
    await use(async (overrides) => {
      const response = await base.step(
        "precondition: admin creates a tag",
        () => apiClient.tags.createTag(adminToken, buildTagData(overrides)),
      );
      const tag: CreatedTag = await response.json();
      idsToDelete.tags.push(tag.id);
      return tag;
    });
  },

  createdTag: async ({ createTag }, use) => {
    await use(await createTag());
  },

  createPost: async ({ apiClient, adminToken, idsToDelete }, use) => {
    await use(async (overrides) => {
      const data = buildPostData(overrides);
      const response = await base.step(
        "precondition: admin creates a post",
        () => apiClient.posts.createPost(adminToken, data),
      );
      const { id, slug } = await response.json();
      idsToDelete.posts.push(id);
      return { id, title: data.title, slug };
    });
  },

  createPromoCode: async ({ apiClient, adminToken }, use) => {
    await use(async (courseId, overrides) => {
      const response = await base.step(
        "precondition: admin creates a promo code",
        () =>
          apiClient.promoCodes.createPromoCode(
            courseId,
            adminToken,
            buildPromoCodeData(overrides),
          ),
      );
      const { id, code } = await response.json();
      return { id, code };
    });
  },
});

export { expect };
