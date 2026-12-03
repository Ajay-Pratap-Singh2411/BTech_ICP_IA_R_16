import { model, models, Schema } from "mongoose";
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

export const Threshold = models.Threshold || model("Threshold", thresholdSchema);
