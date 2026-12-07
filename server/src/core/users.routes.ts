import bcrypt from "bcrypt";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middlewares/auth";
import { User } from "../models/user.model";
import { Exam } from "../models/exam.model";
import { AppError } from "../shared/errors";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";

export const userRoutes = Router();

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  password: z.string().min(6).max(128),
  role: z.enum(["CANDIDATE", "PROCTOR"]),
}).strict();

userRoutes.use(requireAuth, requireRole("ADMIN"));

userRoutes.get(
  "/",
  asyncRoute(async (req, res) => {
    const page = Math.max(Number.parseInt(String(req.query.page || "1"), 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || "50"), 10) || 50, 1), 100);
    const search = String(req.query.search || "").trim();
    const role = req.query.role;
    const filter: Record<string, unknown> = {};
    if (role === "CANDIDATE" || role === "PROCTOR" || role === "ADMIN") filter.role = role;
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [{ name: new RegExp(escaped, "i") }, { email: new RegExp(escaped, "i") }];
    }

    const [users, total] = await Promise.all([
      User.find(filter).select("_id name email role isActive approvalStatus createdAt").sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter),
    ]);
    const ids = users.map((user) => user._id);
    const counts = await Exam.aggregate([
      { $match: { $or: [{ candidateIds: { $in: ids } }, { proctorIds: { $in: ids } }] } },
      { $project: { assignments: { $setUnion: ["$candidateIds", "$proctorIds"] } } },
      { $unwind: "$assignments" },
      { $group: { _id: "$assignments", count: { $sum: 1 } } },
    ]);
    const countByUser = new Map(counts.map((row) => [row._id.toString(), row.count as number]));
    ok(res, {
      items: users.map((user) => ({
        ...user,
        _id: user._id.toString(),
        examsCount: countByUser.get(user._id.toString()) || 0,
      })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  }),
);

userRoutes.post(
  "/",
  asyncRoute(async (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    }
    const email = parsed.data.email.toLowerCase();
    if (await User.exists({ email })) {
      throw new AppError(409, "EMAIL_IN_USE", "An account with this email already exists");
    }
    const user = await User.create({
      ...parsed.data,
      email,
      passwordHash: await bcrypt.hash(parsed.data.password, 12),
    });
    ok(res, {
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      approvalStatus: user.approvalStatus,
      examsCount: 0,
    }, 201);
  }),
);

userRoutes.patch(
  "/:id",
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }
    const schema = z.object({ isActive: z.boolean() }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    }
    if (req.params.id === req.user!.id && !parsed.data.isActive) {
      throw new AppError(400, "CANNOT_DEACTIVATE_SELF", "You cannot deactivate your own account");
    }
    const user = await User.findById(req.params.id);
    if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");
    if (parsed.data.isActive && user.approvalStatus === "PENDING") {
      user.approvalStatus = "APPROVED";
    }
    user.isActive = parsed.data.isActive;
    await user.save();
    ok(res, {
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      approvalStatus: user.approvalStatus,
    });
  }),
);
