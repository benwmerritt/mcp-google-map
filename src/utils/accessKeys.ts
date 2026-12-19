import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export type AccessKeys = readonly Buffer[];

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

export function parseAccessKeys(raw: string | undefined): AccessKeys {
  return (raw ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean)
    .map(digest);
}

export function isAllowedAccessKey(candidate: unknown, accessKeys: AccessKeys): boolean {
  if (typeof candidate !== "string" || candidate.length === 0) return false;
  const candidateDigest = digest(candidate);
  let allowed = false;
  for (const key of accessKeys) {
    allowed = timingSafeEqual(candidateDigest, key) || allowed;
  }
  return allowed;
}

export function requireAccessKey(accessKeys: AccessKeys) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (isAllowedAccessKey(req.query.key, accessKeys)) {
      next();
      return;
    }
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: missing or invalid access key" },
      id: null,
    });
  };
}
