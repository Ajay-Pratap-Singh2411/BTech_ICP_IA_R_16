import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";
import type { FlagVerdict, Severity } from "../shared/types";

const signalSchema = new Schema(
  {
    code: { type: String, required: true },
    t: { type: Number, required: true },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: false },
);

const flagSchema = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: "Session", required: true, index: true },
    examId: { type: Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    code: { type: String, required: true },
    severity: { type: String, enum: ["LOW", "MED", "HIGH"] satisfies Severity[], required: true },
    score: { type: Number, required: true },
    evidence: {
      signals: { type: [signalSchema], default: [] },
      signature: { type: String, required: true },
      summary: { type: String, required: true },
    },
    raisedAt: { type: Date, required: true, default: Date.now },
    reviewed: { type: Boolean, default: false, required: true },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: String,
    verdict: { type: String, enum: ["PENDING", "SUSPICIOUS", "CLEARED"] satisfies FlagVerdict[], default: "PENDING", required: true },
  },
  { timestamps: true },
);

type FlagDocument = InferSchemaType<typeof flagSchema>;
export const Flag = (models.Flag as Model<FlagDocument>) || model<FlagDocument>("Flag", flagSchema);
