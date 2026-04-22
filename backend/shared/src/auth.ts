// ============================================================
// AUTH.TS — Firebase Authentication middleware
// ============================================================
// This file protects your API endpoints.
// When the Flutter app sends a request, it includes a "token"
// (like a digital ID card). This middleware checks if that
// token is real and valid before allowing the request through.
//
// Without this, anyone could call your API and mess with data!

import { Request, Response, NextFunction } from "express";
import * as admin from "firebase-admin";

// This gets added to the Express Request object after auth
export interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;         // Unique user ID from Firebase Auth
    email?: string;
    role?: string;       // "admin", "volunteer", "field_worker"
  };
}

/**
 * Middleware that checks the Firebase Auth token.
 *
 * HOW IT WORKS:
 * 1. Flutter app logs in user → gets a JWT token from Firebase Auth
 * 2. Flutter sends this token in the request header: "Authorization: Bearer <token>"
 * 3. This middleware extracts the token and verifies it with Firebase
 * 4. If valid → adds user info to request and lets it through
 * 5. If invalid → sends 401 Unauthorized response
 *
 * USAGE in your routes:
 *   app.get("/volunteers", authenticateUser, (req, res) => {
 *     const userId = req.user.uid; // guaranteed to exist here
 *   });
 */
export function authenticateUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;

  // Check if the Authorization header exists and starts with "Bearer "
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      error: "Missing or invalid Authorization header. Expected: Bearer <token>",
    });
    return;
  }

  // Extract the token (everything after "Bearer ")
  const token = authHeader.split("Bearer ")[1];

  // Verify the token with Firebase
  admin
    .auth()
    .verifyIdToken(token)
    .then((decodedToken) => {
      // Token is valid! Attach user info to the request
      req.user = {
        uid: decodedToken.uid,
        email: decodedToken.email,
        role: (decodedToken.role as string) || "volunteer", // custom claim
      };
      next(); // Continue to the actual route handler
    })
    .catch((error) => {
      console.error("Auth error:", error.message);
      res.status(401).json({
        success: false,
        error: "Invalid or expired authentication token",
      });
    });
}

/**
 * Middleware that requires a specific role.
 * Use AFTER authenticateUser.
 *
 * Example:
 *   app.post("/needs", authenticateUser, requireRole("admin"), createNeed);
 */
export function requireRole(...allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, error: "Not authenticated" });
      return;
    }

    if (!req.user.role || !allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        error: `Access denied. Required role: ${allowedRoles.join(" or ")}. Your role: ${req.user.role}`,
      });
      return;
    }

    next();
  };
}
