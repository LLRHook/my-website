import { SITE_DESCRIPTION } from "../lib/constants";
import { htmlResponse, page } from "../lib/html";
import { notFoundBody } from "../lib/pages";

export function GET(request: Request) {
  // Next matches header rules case-insensitively. /Projects gets the Projects
  // style hash even when routing returns a 404. Keep the page itself unlisted.
  const stylePath = new URL(request.url).pathname.toLowerCase();
  return htmlResponse(page({
    path: "", stylePath, title: "Page not found | Victor Ivanov",
    description: SITE_DESCRIPTION, body: notFoundBody(),
  }), 404);
}
