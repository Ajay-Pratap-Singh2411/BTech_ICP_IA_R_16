import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";
import type { ExamSensitivity } from "../shared/types";

const thresholdSchema = new Schema(
  {
    sensitivity: { type: String, enum: ["LOW", "MEDIUM", "HIGH"] satisfies ExamSensitivity[], unique: true, required: true },
    windowMs: { type: Number, default: 15000, required: true },
    flagScore: { type: Number, required: true },
    debounceMs: { type: Number, default: 30000, required: true },
  },
  { timestamps: true },
);

type ThresholdDocument = InferSchemaType<typeof thresholdSchema>;
export const Threshold = (models.Threshold as Model<ThresholdDocument>) || model<ThresholdDocument>("Threshold", thresholdSchema);
