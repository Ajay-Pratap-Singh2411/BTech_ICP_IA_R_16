import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";
import type { ExamSensitivity, QuestionType } from "../shared/types";

const questionSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: ["MCQ", "TEXT"] satisfies QuestionType[], required: true },
    prompt: { type: String, required: true },
    options: { type: [String], default: [] },
  },
  { _id: false },
);

const examSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    sensitivity: {
      type: String,
      enum: ["LOW", "MEDIUM", "HIGH"] satisfies ExamSensitivity[],
      default: "MEDIUM",
      required: true,
    },
    candidateIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    proctorIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    fingerprintSetId: { type: Schema.Types.ObjectId, ref: "FingerprintSet" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    questions: { type: [questionSchema], default: [] },
  },
  { timestamps: true },
);

type ExamDocument = InferSchemaType<typeof examSchema>;
export const Exam = (models.Exam as Model<ExamDocument>) || model<ExamDocument>("Exam", examSchema);
