import { redirect } from "next/navigation";

/** The old sign-in address. Sign-in is the back office's, so send people there. */
export default function SignInPage() {
  redirect("/admin/sign-in");
}
