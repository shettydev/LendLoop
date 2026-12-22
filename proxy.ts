import { clerkMiddleware } from "@clerk/nextjs/server";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL!;

// Keeps the Clerk session fresh and sets a Content-Security-Policy that allows Clerk and Convex.
// It does not guard routes: every Convex function checks access itself.
export default clerkMiddleware({
  contentSecurityPolicy: {
    directives: {
      "connect-src": [convexUrl, convexUrl.replace(/^http/, "ws")],
      "img-src": ["data:"],
      "frame-ancestors": ["none"],
      "object-src": ["none"],
      "base-uri": ["self"],
    },
  },
});

export const config = {
  matcher: [
    // Everything except Next.js internals and static files.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
  ],
};
