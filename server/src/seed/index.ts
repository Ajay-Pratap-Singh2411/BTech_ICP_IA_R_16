import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { connectMongo } from "../config/mongo";
import { env } from "../config/env";
import { Exam } from "../models/exam.model";
import { Fingerprint } from "../models/fingerprint.model";
import { Threshold } from "../models/threshold.model";
import { User } from "../models/user.model";

async function seed(): Promise<void> {
  await connectMongo();
  const passwordHash = await bcrypt.hash(env.SEED_PASSWORD, 12);
  const accountSpecs = [
    { name: "Exam Administrator", email: "admin@demo.com", role: "ADMIN" as const },
    { name: "Exam Proctor", email: "proctor@demo.com", role: "PROCTOR" as const },
    { name: "Demo Candidate", email: "candidate@demo.com", role: "CANDIDATE" as const },
  ];

  const accounts = await Promise.all(accountSpecs.map(async (account) => {
    await User.updateOne(
      { email: account.email },
      { $setOnInsert: { ...account, passwordHash, isActive: true } },
      { upsert: true },
    );
    const user = await User.findOne({ email: account.email }).select("_id role");
    if (!user || user.role !== account.role) {
      throw new Error(`Seed account ${account.email} already exists with a different role`);
    }
    return user;
  }));
  const [admin, proctor, candidate] = accounts;
  const now = new Date();
  await Exam.updateOne(
    { title: "Role workflow demo exam" },
    {
      $setOnInsert: {
        title: "Role workflow demo exam",
        startAt: new Date(now.getTime() - 30 * 60 * 1000),
        endAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),
        sensitivity: "MEDIUM",
        candidateIds: [candidate._id],
        proctorIds: [proctor._id],
        createdBy: admin._id,
        questions: [
          {
            id: "demo-q1",
            type: "MCQ",
            prompt: "Which status code means the user is authenticated but not allowed to access a resource?",
            options: ["401", "403", "404", "500"],
          },
          {
            id: "demo-q2",
            type: "TEXT",
            prompt: "Why should exam integrity flags be reviewed by a human?",
            options: [],
          },
        ],
      },
    },
    { upsert: true },
  );

  const thresholds = [
    { sensitivity: "LOW", windowMs: 15000, flagScore: 6, debounceMs: 30000 },
    { sensitivity: "MEDIUM", windowMs: 15000, flagScore: 4, debounceMs: 30000 },
    { sensitivity: "HIGH", windowMs: 15000, flagScore: 2, debounceMs: 30000 },
  ] as const;
  await Promise.all(thresholds.map((threshold) => Threshold.updateOne(
    { sensitivity: threshold.sensitivity },
    { $setOnInsert: threshold },
    { upsert: true },
  )));

  await Fingerprint.updateOne(
    { tool: "demo-overlay" },
    {
      $setOnInsert: {
        name: "Demo overlay",
        tool: "demo-overlay",
        matcherType: "SELECTOR",
        matcher: "#proctor-demo-overlay",
        weight: 10,
        severity: "HIGH",
        isActive: true,
      },
    },
    { upsert: true },
  );

  console.log("Seeded demo roles: admin@demo.com, proctor@demo.com, candidate@demo.com");
  await mongoose.disconnect();
}

seed().catch(async (error: unknown) => {
  console.error("Seed failed", error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
