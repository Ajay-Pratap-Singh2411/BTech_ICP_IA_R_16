import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";
import type { FingerprintMatcherType, Severity } from "../shared/types";

const fingerprintSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    tool: { type: String, required: true, trim: true },
    matcherType: { type: String, enum: ["SELECTOR", "IFRAME_SRC", "GLOBAL_VAR"] satisfies FingerprintMatcherType[], required: true },
    matcher: { type: String, required: true },
    weight: { type: Number, min: 0, required: true },
    severity: { type: String, enum: ["LOW", "MED", "HIGH"] satisfies Severity[], required: true },
    isActive: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

type FingerprintDocument = InferSchemaType<typeof fingerprintSchema>;
export const Fingerprint = (models.Fingerprint as Model<FingerprintDocument>) || model<FingerprintDocument>("Fingerprint", fingerprintSchema);
