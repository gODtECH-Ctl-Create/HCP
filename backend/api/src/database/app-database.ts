import type { Pool } from "pg";
import type { DatabaseHealthPort } from "./health-port.js";

export type AppDatabase = Pick<Pool, "query" | "connect"> & DatabaseHealthPort;
