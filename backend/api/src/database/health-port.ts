export interface DatabaseHealthPort {
  ping(): Promise<void>;
  close(): Promise<void>;
}
