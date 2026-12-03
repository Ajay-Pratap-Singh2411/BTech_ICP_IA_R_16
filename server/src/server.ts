import { createServer } from "node:http";
import mongoose from "mongoose";
import { app } from "./app";
import { connectMongo } from "./config/mongo";
import { redis } from "./config/redis";
import { env } from "./config/env";
import { initRealtime } from "./realtime";

async function start(): Promise<void> {
  await connectMongo();
  await redis.connect();

  const httpServer = createServer(app);
  await initRealtime(httpServer);

  httpServer.listen(env.PORT, () => {
    console.log(`API listening on port ${env.PORT}`);
  });
}

start().catch((error: unknown) => {
  console.error("Server startup failed", error);
  redis.disconnect();
  void mongoose.disconnect().then(
    () => {
      process.exitCode = 1;
    },
    (cleanupError: unknown) => {
      console.error("MongoDB cleanup failed", cleanupError);
      process.exitCode = 1;
    },
  );
});
