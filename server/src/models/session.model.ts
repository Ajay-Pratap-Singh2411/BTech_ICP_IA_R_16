import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";
import type { MaxSeverity, SessionStatus } from "../shared/types";

const answerSchema = new Schema(
  {
    questionId: { type: String, required: true },
    value: { type: String, required: true },
  },
  { _id: false },
);

const sessionSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    candidateId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["ONLINE", "OFFLINE", "ENDED"] satisfies SessionStatus[], default: "ONLINE", required: true },
    focused: { type: Boolean, default: true, required: true },
    startedAt: { type: Date, required: true },
    endedAt: Date,
    lastHeartbeat: Date,
    flagCount: { type: Number, default: 0, required: true },
    maxSeverity: { type: String, enum: ["NONE", "LOW", "MED", "HIGH"] satisfies MaxSeverity[], default: "NONE", required: true },
    userAgent: String,
    screen: {
      width: { type: Number, min: 0 },
      height: { type: Number, min: 0 },
    },
    answers: { type: [answerSchema], default: [] },
  },
  { timestamps: true },
);

sessionSchema.index({ examId: 1, candidateId: 1 }, { unique: true });

type SessionDocument = InferSchemaType<typeof sessionSchema>;
export const Session = (models.Session as Model<SessionDocument>) || model<SessionDocument>("Session", sessionSchema);
