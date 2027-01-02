import "server-only";

import { cache } from "react";

import { DEFAULT_BACK_OFFICE_VIEW, type BackOfficeView } from "@/domain/back-office-view";
import { currentUser } from "@/server/auth";
import { savedBackOfficeView } from "@/server/view-preferences";

/** The signed-in person's back office look, read once per request and shared by the frame and the page. */
export const backOfficeView = cache(async (): Promise<BackOfficeView> => {
  const user = await currentUser();
  return user === null ? DEFAULT_BACK_OFFICE_VIEW : savedBackOfficeView(user);
});
