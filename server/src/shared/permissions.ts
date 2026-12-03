import { Exam } from "../models/exam.model";
import type { UserRole } from "./types";

export interface PermissionUser {
  id: string;
  role: UserRole;
}

export async function canProctorExam(user: PermissionUser, examId: string): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  if (user.role !== "PROCTOR") return false;
  if (!/^[a-f\d]{24}$/i.test(examId)) return false;

  const exam = await Exam.exists({
    _id: examId,
    proctorIds: user.id,
  });
  return Boolean(exam);
}
