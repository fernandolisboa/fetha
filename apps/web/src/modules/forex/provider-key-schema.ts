import { z } from "zod";

// Shape checks only; whether a key works is a live call the save action makes before storing.
export const twelveDataKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{16,64}$/);
export const oandaTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{20,128}$/);
