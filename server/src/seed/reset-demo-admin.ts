import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { User } from "../models/user.model";

const demoAdmin = {
  email: "admin@demo.com",
  name: "Exam Administrator",
};

async function resetDemoAdmin(): Promise<void> {
  const mongoUri = process.env.MONGO_URI;
  const password = process.env.ADMIN_PASSWORD;

  if (!mongoUri || !password) {
    throw new Error("MONGO_URI and ADMIN_PASSWORD must be configured.");
  }
  if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("ADMIN_PASSWORD must be at least 6 characters and no more than 72 UTF-8 bytes.");
  }

  await mongoose.connect(mongoUri);
  try {
    const existing = await User.findOne({ email: demoAdmin.email });
    if (existing && existing.role !== "ADMIN") {
      throw new Error(`${demoAdmin.email} exists with a non-Admin role; no changes were made.`);
    }

    const passwordHash = await bcrypt.hash(password, 12);
    if (existing) {
      await User.updateOne(
        { _id: existing._id },
        { $set: { passwordHash, isActive: true, approvalStatus: "NOT_REQUIRED" } },
      );
      console.log("Reset credentials for the existing demo Admin account.");
    } else {
      await User.create({
        ...demoAdmin,
        role: "ADMIN",
        passwordHash,
        isActive: true,
        approvalStatus: "NOT_REQUIRED",
      });
      console.log("Created the demo Admin account.");
    }
  } finally {
    await mongoose.disconnect();
  }
}

resetDemoAdmin().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Demo Admin recovery failed: ${message}`);
  process.exitCode = 1;
});
