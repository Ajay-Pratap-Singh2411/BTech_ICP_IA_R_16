import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { User } from "../models/user.model";

let server: Server;
let baseUrl: string;

before(async () => {
  process.env.PORT = "5001";
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = "mongodb://127.0.0.1:27017/exam_proctoring_authorization_test";
  process.env.REDIS_URL = "redis://127.0.0.1:6379";
  process.env.JWT_SECRET = "test-secret-with-at-least-thirty-two-characters";
  process.env.JWT_EXPIRES_IN = "1h";
  process.env.CLIENT_ORIGIN = "http://localhost:5173";
  process.env.SEED_PASSWORD = "test-password";
  await mongoose.connect(process.env.MONGO_URI);
  await mongoose.connection.dropDatabase();
  const { app } = await import("../app");
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await mongoose.disconnect();
});

describe("role-based workflows", () => {
  it("verifies the selected login role and enforces the full assigned exam workflow", async () => {
    const suffix = randomUUID();
    const password = "password-for-test";
    const passwordHash = await bcrypt.hash(password, 4);
    const [admin, proctor, unassignedProctor] = await User.create([
      { name: "Test Admin", email: `admin-${suffix}@example.test`, passwordHash, role: "ADMIN" },
      { name: "Test Proctor", email: `proctor-${suffix}@example.test`, passwordHash, role: "PROCTOR" },
      { name: "Other Proctor", email: `other-${suffix}@example.test`, passwordHash, role: "PROCTOR" },
    ]);

    const invalidRoleRegistration = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Registered Candidate",
        email: `invalid-role-${suffix}@example.test`,
        password,
        role: "SUPERUSER",
      }),
    });
    assert.equal(invalidRoleRegistration.status, 400, "registration only accepts supported roles");

    const candidateEmail = `candidate-${suffix}@example.test`;
    const candidateRegistration = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Registered Candidate", email: candidateEmail, password, role: "CANDIDATE" }),
    });
    assert.equal(candidateRegistration.status, 201);
    const candidateAuth = await candidateRegistration.json() as {
      data: { user: { role: string; isActive: boolean; approvalStatus: string }; accessToken: string; approvalRequired: boolean };
    };
    assert.equal(candidateAuth.data.user.role, "CANDIDATE");
    assert.equal(candidateAuth.data.user.isActive, true);
    assert.equal(candidateAuth.data.user.approvalStatus, "NOT_REQUIRED");
    assert.equal(candidateAuth.data.approvalRequired, false);
    const candidateToken = candidateAuth.data.accessToken;

    const wrongRoleLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: admin.email, password, role: "PROCTOR" }),
    });
    assert.equal(wrongRoleLogin.status, 401);

    const loginAs = async (email: string, role: "ADMIN" | "PROCTOR") => {
      const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, role }),
      });
      assert.equal(response.status, 200);
      return (await response.json() as { data: { accessToken: string } }).data.accessToken;
    };
    const adminToken = await loginAs(admin.email, "ADMIN");
    const proctorToken = await loginAs(proctor.email, "PROCTOR");
    const otherProctorToken = await loginAs(unassignedProctor.email, "PROCTOR");

    const call = async (path: string, token: string, method = "GET", body?: unknown) => {
      const response = await fetch(`${baseUrl}/api/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { response, body: await response.json() as { data: any } };
    };

    const pendingAccounts: Array<{ email: string; role: "PROCTOR" | "ADMIN"; id: string }> = [];
    for (const role of ["PROCTOR", "ADMIN"] as const) {
      const email = `${role.toLowerCase()}-request-${suffix}@example.test`;
      const registration = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: `Requested ${role}`, email, password, role }),
      });
      assert.equal(registration.status, 201);
      assert.equal(registration.headers.get("set-cookie"), null, "pending accounts must not receive an auth cookie");
      const registrationBody = await registration.json() as {
        data: {
          user: { _id: string; role: string; isActive: boolean; approvalStatus: string };
          accessToken?: string;
          approvalRequired: boolean;
        };
      };
      assert.equal(registrationBody.data.user.role, role);
      assert.equal(registrationBody.data.user.isActive, false);
      assert.equal(registrationBody.data.user.approvalStatus, "PENDING");
      assert.equal(registrationBody.data.approvalRequired, true);
      assert.equal(registrationBody.data.accessToken, undefined);
      pendingAccounts.push({ email, role, id: registrationBody.data.user._id });

      const pendingLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, role }),
      });
      assert.equal(pendingLogin.status, 401, "unapproved elevated accounts cannot log in");
    }

    const duplicateEmailRegistration = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Duplicate Email", email: candidateEmail, password, role: "ADMIN" }),
    });
    assert.equal(duplicateEmailRegistration.status, 409, "an email cannot register for multiple roles");

    for (const pendingAccount of pendingAccounts) {
      const approval = await call(`/users/${pendingAccount.id}`, adminToken, "PATCH", { isActive: true });
      assert.equal(approval.response.status, 200);
      assert.equal(approval.body.data.approvalStatus, "APPROVED");
      assert.equal(approval.body.data.isActive, true);

      const approvedLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: pendingAccount.email, password, role: pendingAccount.role }),
      });
      assert.equal(approvedLogin.status, 200, "approved elevated accounts can log in");
    }

    assert.equal((await call("/users", candidateToken)).response.status, 403);
    const createdProctor = await call("/users", adminToken, "POST", {
      name: "Managed Proctor",
      email: `managed-${suffix}@example.test`,
      password,
      role: "PROCTOR",
    });
    assert.equal(createdProctor.response.status, 201);
    assert.equal(createdProctor.body.data.role, "PROCTOR");

    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const examResult = await call("/exams", adminToken, "POST", {
      title: "Authorization flow exam",
      startAt: startsAt,
      endAt: endsAt,
      sensitivity: "MEDIUM",
      candidateIds: [candidateAuth.data.user ? (await User.findOne({ email: candidateEmail }))!.id : ""],
      proctorIds: [proctor.id],
      questions: [{ id: "q1", type: "MCQ", prompt: "Question?", options: ["A", "B"] }],
    });
    assert.equal(examResult.response.status, 201);
    const examId = examResult.body.data._id as string;

    const candidateExams = await call("/exams?limit=10", candidateToken);
    assert.equal(candidateExams.response.status, 200);
    assert.equal(candidateExams.body.data.items[0].questions, undefined);
    assert.equal(candidateExams.body.data.items[0].questionCount, 1);
    assert.equal((await call(`/exams/${examId}`, otherProctorToken)).response.status, 403);
    const candidateExam = await call(`/exams/${examId}`, candidateToken);
    assert.equal(candidateExam.response.status, 200);
    assert.equal(candidateExam.body.data.questions.length, 1);
    assert.equal((await call("/admin/fingerprints", candidateToken)).response.status, 403);

    const startSession = await call(`/exams/${examId}/sessions`, candidateToken, "POST", {});
    assert.equal(startSession.response.status, 201);
    const sessionId = startSession.body.data.sessionId as string;
    assert.ok(startSession.body.data.wsToken);

    const candidateSessions = await call(`/exams/${examId}/sessions`, candidateToken);
    assert.equal(candidateSessions.response.status, 403);
    const visibleSessions = await call(`/exams/${examId}/sessions`, proctorToken);
    assert.equal(visibleSessions.response.status, 200);
    assert.equal(visibleSessions.body.data.items.length, 1);
    assert.equal(visibleSessions.body.data.items[0].candidateId.email, candidateEmail);
    assert.equal((await call(`/sessions/${sessionId}`, otherProctorToken)).response.status, 403);

    const endSession = await call(`/sessions/${sessionId}/end`, candidateToken, "POST", {
      answers: [{ questionId: "q1", value: "B" }],
    });
    assert.equal(endSession.response.status, 200);
    assert.equal(endSession.body.data.status, "ENDED");

    const report = await call(`/exams/${examId}/report`, proctorToken);
    assert.equal(report.response.status, 200);
    assert.equal(report.body.data.candidates[0].name, "Registered Candidate");
    assert.equal((await call(`/exams/${examId}/report`, otherProctorToken)).response.status, 403);
    const csv = await fetch(`${baseUrl}/api/v1/exams/${examId}/report?format=csv`, {
      headers: { authorization: `Bearer ${proctorToken}` },
    });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") || "", /text\/csv/);
  });
});
